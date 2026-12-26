import type { Server, Socket } from 'socket.io';
import {
  applyGwfReroll12ToRoll5e,
  applyHalflingLuckyToRoll5e,
  buildAttackFlavorNarrative,
  INCAPACITATING_CONDITIONS,
  isAttackMagicalOrSilvered5e,
  parseSlashRollCommand,
  rollDiceExpression,
  type AbilityKey,
  type AdvantageMode,
  type ConditionTag,
  type LogEntry,
  type ReactionSpellWindow,
} from '@dnd-vtt/shared';
import {
  appendLog,
  broadcastCombat,
  clearConcentrationLinks,
  dmChannel,
  getAuthorizedRoom,
  requireDm,
  syncMemberFromCombatant,
} from './helpers.js';
import {
  applyConditionRespectingImmunity,
  applyDamageToSaveBatch,
  applyHpDeltaToCombatant,
  getEffectiveAc,
  initiateSaveBatch,
  pushCombatantTokenAway,
  recordPcSaveResultInBatch,
  releaseGrapplesHeldBy,
  resolveTargetSavingThrow,
  undoCombatEffect,
  useLegendaryResistanceOnSave,
} from '../utils/combatResolution.js';

export function registerDiceHandlers(io: Server, socket: Socket): void {
  socket.on(
    'dice:roll',
    (
      payload: {
        expression: string;
        label?: string;
        advantage?: AdvantageMode;
        isSecret?: boolean;
        senderOverride?: string;
        meta?: LogEntry['meta'];
      },
      ack?: (res: { ok: boolean; entry?: LogEntry; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '未加入房间' });
        return;
      }
      const { room, session } = ctx;

      try {
        const result = rollDiceExpression(payload.expression, payload.advantage ?? 'normal');
        const isSecret = Boolean(payload.isSecret && session.role === 'DM');

        const meta = payload.meta ? { ...payload.meta } : undefined;
        let halflingLuckyNote: string | null = null;
        let gwfNote: string | null = null;

        // 5e Racial Passive: Halfling Lucky — automatically reroll Natural 1 on ANY d20 roll (Normal, Advantage & Disadvantage)!
        if (session.role === 'PL') {
          const member = room.members[session.clientId];
          const race = member?.characterSheet?.race || member?.characterSummary?.race;
          const lucky = applyHalflingLuckyToRoll5e(
            result,
            race,
            payload.senderOverride || member?.characterSummary?.name || session.nickname
          );
          if (lucky.rerolled && lucky.note) {
            halflingLuckyNote = lucky.note;
          }
        }

        // 5e Fighting Style: Great Weapon Fighting — reroll 1 or 2 once on two-handed melee weapon damage dice!
        if (meta?.gwfReroll12) {
          const gwf = applyGwfReroll12ToRoll5e(
            result,
            payload.senderOverride || session.nickname
          );
          if (gwf.rerolledCount > 0 && gwf.note) {
            gwfNote = gwf.note;
          }
        }

        // Champion Fighter Improved/Superior Critical (19-20 or 18-20)
        if (meta?.isAttack && meta.critThreshold && meta.critThreshold < 20) {
          const d20Term = result.terms.find((t) => t.sides === 20 && t.kept.length === 1);
          if (d20Term && d20Term.kept[0] >= meta.critThreshold) {
            result.isCritSuccess = true;
          }
        }

        // Rogue Lv.11+ Reliable Talent (d20 <= 9 becomes 10 on proficient skill checks)
        if (meta?.reliableMinRoll && meta.reliableMinRoll > 1) {
          const d20Term = result.terms.find((t) => t.sides === 20 && t.kept.length === 1);
          if (d20Term && d20Term.kept[0] < meta.reliableMinRoll) {
            const diff = meta.reliableMinRoll - d20Term.kept[0];
            d20Term.kept[0] = meta.reliableMinRoll;
            result.total += diff;
            result.isCritFail = false;
          }
        }

        if (meta?.dcTarget !== undefined) {
          meta.dcSuccess = result.total >= meta.dcTarget;
        }

        // Authoritative Target Attack Hit vs Effective AC Check (strictly hides monster AC from PL!)
        const targetCombatant = meta?.targetCombatantId
          ? room.combat.combatants.find((c) => c.id === meta.targetCombatantId)
          : undefined;
        if (meta && targetCombatant) {
          meta.targetName = targetCombatant.name;
          if (meta.isAttack && targetCombatant.ac !== undefined) {
            const effectiveAc = getEffectiveAc(targetCombatant);
            meta.attackRollTotal = result.total;
            meta.attackHit = result.isCritSuccess
              ? true
              : result.isCritFail
                ? false
                : result.total >= effectiveAc;
          }
        }

        // Consume one-shot Help distraction on target & break attacker's Hide upon making an attack roll!
        if (meta?.isAttack && !isSecret) {
          let combatFlagsChanged = false;
          const attackerSide: 'party' | 'monster' =
            session.role === 'PL'
              ? 'party'
              : room.combat.combatants.find((c) => c.name === (payload.senderOverride || session.nickname))?.type === 'monster'
                ? 'monster'
                : 'party';
          if (targetCombatant?.helpedBy && targetCombatant.helpedBy.bySide === attackerSide) {
            targetCombatant.helpedBy = undefined;
            combatFlagsChanged = true;
          }
          // Consume one-shot Guiding Bolt (曳光) advantage on target once attacked!
          if (targetCombatant?.conditions.includes('曳光')) {
            targetCombatant.conditions = targetCombatant.conditions.filter((c) => c !== '曳光');
            syncMemberFromCombatant(io, room, targetCombatant);
            combatFlagsChanged = true;
          }
          // Apply Guiding Bolt (曳光) mark automatically when Guiding Bolt hits!
          if (meta.attackHit && targetCombatant && /曳光弹|guiding\s*bolt/i.test(payload.label || '')) {
            if (!targetCombatant.conditions.includes('曳光')) {
              targetCombatant.conditions = [...targetCombatant.conditions, '曳光'];
              syncMemberFromCombatant(io, room, targetCombatant);
              combatFlagsChanged = true;
              appendLog(io, room, {
                id: `gb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: targetCombatant.isHidden ? 'dm' : 'public',
                senderName: '法术造优',
                senderRole: session.role,
                content: `✨【${targetCombatant.name}】被曳光弹辉光笼罩（挂载【曳光】），下一次针对它的攻击检定自动获得优势！`,
              });
            }
          }
          const attackerCmb = room.combat.combatants.find(
            (c) =>
              (session.role === 'PL' && c.ownerClientId === session.clientId) ||
              c.name === (payload.senderOverride || session.nickname)
          );
          if (attackerCmb?.hiddenStealth !== undefined) {
            attackerCmb.hiddenStealth = undefined;
            combatFlagsChanged = true;
          }
          if (combatFlagsChanged) {
            broadcastCombat(io, room);
          }
        }

        const entry: LogEntry = {
          id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: isSecret ? 'dm' : 'public',
          senderName: payload.senderOverride || session.nickname,
          senderRole: session.role,
          title: payload.label?.trim() || undefined,
          roll: result,
          meta,
        };

        appendLog(io, room, entry);

        if (halflingLuckyNote) {
          appendLog(io, room, {
            id: `lucky-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: isSecret ? 'dm' : 'public',
            senderName: '种族被动',
            senderRole: session.role,
            content: halflingLuckyNote,
          });
        }

        if (gwfNote) {
          appendLog(io, room, {
            id: `gwf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: isSecret ? 'dm' : 'public',
            senderName: '战斗风格',
            senderRole: session.role,
            content: gwfNote,
          });
        }

        // 5e Reaction Spell Window: Enemy attack HIT a living PC -> offer Shield (+5 AC) to deflect!
        if (
          !isSecret &&
          meta?.isAttack &&
          meta.attackHit &&
          targetCombatant &&
          targetCombatant.type === 'pc' &&
          targetCombatant.ownerClientId &&
          (targetCombatant.hp ?? 0) > 0 &&
          !targetCombatant.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) &&
          (targetCombatant.turnEconomy?.reactions ?? 1) > 0
        ) {
          const pcMember = room.members[targetCombatant.ownerClientId];
          if (pcMember?.socketId) {
            const attackerCmb = room.combat.combatants.find(
              (c) => c.name === entry.senderName
            );
            const targetAcBefore = getEffectiveAc(targetCombatant);
            const rWin: ReactionSpellWindow = {
              id: `rx-hit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              triggerKind: 'attack_hit',
              targetRole: 'PL',
              targetClientId: targetCombatant.ownerClientId,
              targetCombatantId: targetCombatant.id,
              targetName: targetCombatant.name,
              attackerCombatantId: attackerCmb?.id,
              attackerName: entry.senderName,
              attackRollTotal: result.total,
              targetAcBefore,
              isCritHit: Boolean(result.isCritSuccess),
              eligibleSpells: ['shield'],
              createdAt: Date.now(),
            };
            io.to(pcMember.socketId).emit('combat:reaction-window', { window: rWin });

            // V21: Notify DM when target PC has Shield known (or a Shield scroll) so DM knows they may react!
            const sheet = pcMember.characterSheet;
            const hasShieldKnown =
              sheet?.knownSpells?.some((s) => s.id === 'sp-shield' || s.name.includes('护盾术')) ||
              sheet?.inventory?.some(
                (i) => i.quantity > 0 && (i.spellScroll?.spellId === 'sp-shield' || i.spellScroll?.spellName?.includes('护盾术'))
              );
            const hasAnySlot =
              Boolean(sheet?.pactSlots && sheet.pactSlots.max > sheet.pactSlots.used) ||
              Object.values(sheet?.spellSlots || {}).some((sl) => sl && sl.max > sl.used) ||
              Boolean(
                sheet?.inventory?.some(
                  (i) => i.quantity > 0 && (i.spellScroll?.spellId === 'sp-shield' || i.spellScroll?.spellName?.includes('护盾术'))
                )
              );
            if (hasShieldKnown && hasAnySlot && !result.isCritSuccess) {
              io.to(dmChannel(room.roomCode)).emit('combat:target-may-shield', {
                targetCombatantId: targetCombatant.id,
                targetName: targetCombatant.name,
                attackRollTotal: result.total,
                targetAcBefore,
                willDeflect: result.total < targetAcBefore + 5,
                createdAt: Date.now(),
              });
            }
          }
        }

        // V21: Monster/NPC Reaction Shield (e.g. Mage / Lich) when hit by a PL attack!
        if (
          !isSecret &&
          meta?.isAttack &&
          meta.attackHit &&
          !result.isCritSuccess &&
          targetCombatant &&
          (targetCombatant.type === 'monster' || targetCombatant.type === 'npc') &&
          (targetCombatant.hp ?? 0) > 0 &&
          !targetCombatant.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) &&
          (targetCombatant.turnEconomy?.reactions ?? 1) > 0
        ) {
          const monHasShield = Boolean(
            targetCombatant.statBlock?.actions?.some(
              (a) => a.actionCost === 'reaction' && /护盾术|shield/i.test(a.name)
            )
          );
          const monSlots = targetCombatant.monsterSpellSlots || {};
          const monHasSlot = Object.values(monSlots).some((sl) => sl && sl.max > sl.used);
          if (monHasShield && (Object.keys(monSlots).length === 0 || monHasSlot)) {
            const attackerCmb = room.combat.combatants.find((c) => c.name === entry.senderName);
            const targetAcBefore = getEffectiveAc(targetCombatant);
            const dmWin: ReactionSpellWindow = {
              id: `rx-mon-shield-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              triggerKind: 'attack_hit',
              targetRole: 'DM',
              targetCombatantId: targetCombatant.id,
              targetName: targetCombatant.name,
              attackerCombatantId: attackerCmb?.id,
              attackerName: entry.senderName,
              attackRollTotal: result.total,
              targetAcBefore,
              eligibleSpells: ['shield'],
              createdAt: Date.now(),
            };
            io.to(dmChannel(room.roomCode)).emit('combat:reaction-window', { window: dmWin });
          }
        }

        // 5e Reaction Trigger: Enemy MELEE attack MISSED a living PC -> offer Battle Master Riposte!
        if (
          !isSecret &&
          meta?.isAttack &&
          meta.attackHit === false &&
          !meta.attackIsRanged &&
          targetCombatant &&
          targetCombatant.type === 'pc' &&
          targetCombatant.ownerClientId &&
          (targetCombatant.hp ?? 0) > 0 &&
          !targetCombatant.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) &&
          (targetCombatant.turnEconomy?.reactions ?? 1) > 0
        ) {
          const pcMember = room.members[targetCombatant.ownerClientId];
          if (pcMember?.socketId) {
            const attackerCmb = room.combat.combatants.find((c) => c.name === entry.senderName);
            const rWin: ReactionSpellWindow = {
              id: `rx-miss-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              triggerKind: 'attack_miss',
              targetClientId: targetCombatant.ownerClientId,
              targetCombatantId: targetCombatant.id,
              attackerCombatantId: attackerCmb?.id,
              attackerName: entry.senderName,
              attackRollTotal: result.total,
              attackIsMelee: true,
              eligibleSpells: ['bm_riposte'],
              createdAt: Date.now(),
            };
            io.to(pcMember.socketId).emit('combat:reaction-window', { window: rWin });
          }
        }

        // Vivid attack flavor narrative for Critical Hits, Critical Misses & Normal Misses
        if (
          room.houseRules?.narrativeLogEnabled !== false &&
          !isSecret &&
          meta?.isAttack &&
          targetCombatant
        ) {
          const flavor = buildAttackFlavorNarrative({
            attackerName: entry.senderName,
            targetName: targetCombatant.name,
            isCritSuccess: result.isCritSuccess,
            isCritFail: result.isCritFail,
            attackHit: meta.attackHit,
          });
          if (flavor) {
            appendLog(io, room, {
              id: `nar-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: targetCombatant.isHidden ? 'dm' : 'public',
              senderName: '战况描写',
              senderRole: 'DM',
              content: flavor,
            });
          }
        }

        // Automated Target Damage / Healing / SaveBatch Resolution!
        if (meta && !isSecret) {
          if (meta.saveBatchId && meta.applyEffect === 'damage' && result.total > 0) {
            applyDamageToSaveBatch(io, room, meta.saveBatchId, result.total, meta.damageType);
          } else if (meta.targetCombatantIds && meta.targetCombatantIds.length > 0 && meta.applyEffect === 'damage' && result.total > 0) {
            const dmgAttacker =
              (meta.attackerCombatantId
                ? room.combat.combatants.find((c) => c.id === meta.attackerCombatantId)
                : undefined) ||
              room.combat.combatants.find((c) => c.name === entry.senderName);
            for (const tid of meta.targetCombatantIds) {
              const t = room.combat.combatants.find((c) => c.id === tid);
              if (t) {
                applyHpDeltaToCombatant(io, room, t, -result.total, `${meta.damageType || ''}伤害`, {
                  damageType: meta.damageType,
                  isCrit: meta.isCritDamage,
                  attackerCombatantId: dmgAttacker?.id,
                  attackerName: dmgAttacker?.name || entry.senderName,
                });
              }
            }
          } else if (targetCombatant) {
            if (meta.applyEffect === 'damage' && result.total > 0) {
              const dmgAttacker =
                (meta.attackerCombatantId
                  ? room.combat.combatants.find((c) => c.id === meta.attackerCombatantId)
                  : undefined) ||
                room.combat.combatants.find(
                  (c) => c.id !== targetCombatant.id && c.name === entry.senderName
                );
              applyHpDeltaToCombatant(
                io,
                room,
                targetCombatant,
                -result.total,
                `${meta.damageType || ''}伤害`,
                {
                  damageType: meta.damageType,
                  isCrit: meta.isCritDamage,
                  lifestealActorId: meta.lifestealActorId,
                  reduceMaxHp: meta.reduceMaxHp,
                  isMagicalOrSilvered:
                    meta.isMagicalOrSilvered ??
                    isAttackMagicalOrSilvered5e(payload.label || '', meta.damageType),
                  attackIsRanged: meta.attackIsRanged,
                  attackerCombatantId: dmgAttacker?.id,
                  attackerName: dmgAttacker?.name || entry.senderName,
                }
              );
              // Optional forced push (>0) or pull (<0)
              if (meta.pushDistanceFt && meta.pushDistanceFt !== 0) {
                pushCombatantTokenAway(
                  io,
                  room,
                  entry.senderName,
                  targetCombatant,
                  meta.pushDistanceFt,
                  payload.label?.trim() || '强制位移'
                );
              }
              // If damage roll ALSO carries a rider saving throw (e.g. Battle Master Trip/Pushing Attack / Wolf Bite)
              if (meta.saveAbility && meta.saveDc) {
                resolveTargetSavingThrow(io, room, targetCombatant, {
                  sourceName: entry.senderName,
                  effectName: payload.label?.trim() || '特殊攻击',
                  saveAbility: meta.saveAbility as AbilityKey,
                  saveDc: meta.saveDc,
                  applyConditionOnFail: meta.applyConditionOnFail as ConditionTag | undefined,
                });
              }
            } else if (meta.applyEffect === 'heal' && result.total > 0) {
              applyHpDeltaToCombatant(
                io,
                room,
                targetCombatant,
                result.total,
                payload.label?.trim() || '治疗'
              );
            } else if (meta.applyEffect === 'save_damage' && meta.saveAbility && meta.saveDc) {
              resolveTargetSavingThrow(io, room, targetCombatant, {
                sourceName: entry.senderName,
                effectName: payload.label?.trim() || '法术',
                saveAbility: meta.saveAbility as AbilityKey,
                saveDc: meta.saveDc,
                pendingDamage: result.total,
                damageType: meta.damageType,
                saveHalfOnSuccess: meta.saveHalfOnSuccess,
                applyConditionOnFail: meta.applyConditionOnFail as ConditionTag | undefined,
              });
            }
          }
        }

        // Automatic SaveBatch + Pending Damage + Condition lifecycle resolution when PL answers a Check Prompt
        if (meta && meta.dcTarget !== undefined && meta.dcSuccess !== undefined) {
          const targetClientId = meta.targetClientId || session.clientId;
          const matchingCombatants = room.combat.combatants.filter(
            (c) => c.ownerClientId === targetClientId && c.type === 'pc'
          );

          // Notify Save-First Batch if this roll answers a pending AoE / Save-First request
          if (meta.saveBatchId) {
            recordPcSaveResultInBatch(
              io,
              room,
              meta.saveBatchId,
              meta.targetCombatantId,
              targetClientId,
              meta.dcSuccess,
              result.total
            );
          }

          // If a CheckRequest carried pendingDamage (e.g. instant save-damage), apply full / half / Evasion damage to the PC!
          if (meta.pendingDamage && meta.pendingDamage > 0 && matchingCombatants.length > 0) {
            const pcTarget = matchingCombatants[0];
            const evasionApplies =
              Boolean(pcTarget.hasEvasion) &&
              meta.saveAbility === 'dex' &&
              Boolean(meta.saveHalfOnSuccess);

            if (meta.dcSuccess && evasionApplies) {
              appendLog(io, room, {
                id: `evasion-pc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: 'public',
                senderName: '反射闪避',
                senderRole: 'DM',
                content: `💨【${pcTarget.name}】敏捷豁免成功并触发【反射闪避】，完全避开伤害（0 伤）！`,
              });
            } else {
              const finalDmg = meta.dcSuccess
                ? meta.saveHalfOnSuccess
                  ? Math.floor(meta.pendingDamage / 2)
                  : 0
                : evasionApplies
                  ? Math.floor(meta.pendingDamage / 2)
                  : meta.pendingDamage;
              if (finalDmg > 0) {
                applyHpDeltaToCombatant(
                  io,
                  room,
                  pcTarget,
                  -finalDmg,
                  `${meta.damageType || ''}伤害${
                    meta.dcSuccess
                      ? '（豁免减半）'
                      : evasionApplies
                        ? '（反射闪避减半）'
                        : ''
                  }`,
                  { damageType: meta.damageType }
                );
              }
            }
          }

          const toRemove = new Set<ConditionTag>();
          const toAdd = new Set<ConditionTag>();

          if (meta.isConcentrationSave && meta.dcSuccess === false) {
            toRemove.add('专注');
          }
          if (meta.onSuccessRemoveCondition && meta.dcSuccess === true) {
            toRemove.add(meta.onSuccessRemoveCondition as ConditionTag);
          }
          if (meta.onFailCondition && meta.dcSuccess === false) {
            const cond = meta.onFailCondition as ConditionTag;
            toAdd.add(cond);
            if (INCAPACITATING_CONDITIONS.includes(cond)) {
              toRemove.add('专注');
            }
          }

          if (toRemove.size > 0 || toAdd.size > 0) {
            let latestConditions: ConditionTag[] | null = null;
            for (const c of matchingCombatants) {
              const set = new Set<ConditionTag>(c.conditions);
              toAdd.forEach((t) => set.add(t));
              toRemove.forEach((t) => set.delete(t));
              c.conditions = Array.from(set);
              latestConditions = c.conditions;
              if (Array.from(toAdd).some((t) => INCAPACITATING_CONDITIONS.includes(t))) {
                releaseGrapplesHeldBy(io, room, c);
              }
              if (toRemove.has('专注')) {
                clearConcentrationLinks(io, room, c, '专注豁免失败');
              }
              syncMemberFromCombatant(io, room, c);
            }
            if (matchingCombatants.length > 0) {
              broadcastCombat(io, room);
            }

            // Notify owning client socket so Character Sheet updates even if not in combat tracker
            const member = room.members[targetClientId];
            const targetSocketId = member?.socketId || socket.id;
            io.to(targetSocketId).emit('character:condition-delta', {
              add: Array.from(toAdd),
              remove: Array.from(toRemove),
              conditions: latestConditions,
            });

            const notices: string[] = [];
            if (toRemove.has('专注')) notices.push('专注中断，已自动取消【专注】状态');
            toRemove.forEach((t) => {
              if (t !== '专注') notices.push(`检定成功，已自动解除【${t}】状态`);
            });
            toAdd.forEach((t) => notices.push(`检定失败，自动陷入【${t}】状态`));

            if (notices.length > 0) {
              appendLog(io, room, {
                id: `cond-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: 'public',
                senderName: '5e 状态结算',
                senderRole: 'DM',
                content: `${entry.senderName}：${notices.join('；')}`,
              });
            }
          }
        }

        ack?.({ ok: true, entry });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '掷骰公式解析失败';
        socket.emit('error:toast', { message: msg });
        ack?.({ ok: false, error: msg });
      }
    }
  );

  socket.on('chat:send', (payload: { text: string; defaultAdvantage?: AdvantageMode }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const text = (payload?.text || '').trim();
    if (!text) return;

    const parsed = parseSlashRollCommand(text);
    if (parsed) {
      if (parsed.isSecret && session.role !== 'DM') {
        socket.emit('error:toast', { message: '只有 DM 可以使用 /gm 暗骰指令' });
        return;
      }
      try {
        const adv = parsed.advantage !== 'normal' ? parsed.advantage : payload.defaultAdvantage ?? 'normal';
        const result = rollDiceExpression(parsed.expression, adv);
        appendLog(io, room, {
          id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: parsed.isSecret ? 'dm' : 'public',
          senderName: session.nickname,
          senderRole: session.role,
          title: parsed.label || undefined,
          roll: result,
        });
      } catch (err) {
        socket.emit('error:toast', {
          message: err instanceof Error ? err.message : '无效的掷骰指令',
        });
      }
      return;
    }

    appendLog(io, room, {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      kind: 'chat',
      visibility: 'public',
      senderName: session.nickname,
      senderRole: session.role,
      content: text,
    });
  });

  socket.on('log:system-note', (payload: { title?: string; content: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.content) return;
    const { room, session } = ctx;
    appendLog(io, room, {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: session.nickname,
      senderRole: session.role,
      title: payload.title,
      content: payload.content,
    });
  });

  // Direct non-roll target effects (e.g. Lay on Hands fixed heal, Hold Person save-only, Turn Undead, Stunning Strike)
  socket.on(
    'combat:apply-target-effect',
    (payload: {
      targetCombatantId: string;
      kind: 'heal' | 'damage' | 'save_only' | 'condition' | 'temp_hp' | 'remove_condition';
      amount?: number;
      effectName: string;
      sourceName?: string;
      saveAbility?: AbilityKey;
      saveDc?: number;
      condition?: ConditionTag;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) return;
      const { room, session } = ctx;
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target) return;

      const sourceName = payload.sourceName || session.nickname;
      if (payload.kind === 'heal' && payload.amount && payload.amount > 0) {
        applyHpDeltaToCombatant(io, room, target, payload.amount, payload.effectName);
      } else if (payload.kind === 'damage' && payload.amount && payload.amount > 0) {
        applyHpDeltaToCombatant(io, room, target, -payload.amount, payload.effectName);
      } else if (payload.kind === 'temp_hp' && payload.amount && payload.amount > 0) {
        // 5e Temp HP does not stack; take the higher value
        const nextTemp = Math.max(target.tempHp || 0, payload.amount);
        target.tempHp = nextTemp;
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const member = room.members[target.ownerClientId];
          if (member?.characterSummary) member.characterSummary.tempHp = nextTemp;
          if (member?.socketId) {
            io.to(member.socketId).emit('character:hp-synced', {
              hp: target.hp ?? 0,
              tempHp: nextTemp,
              conditions: target.conditions,
              delta: 0,
              reason: `${payload.effectName} 赋予 ${payload.amount} 点临时生命值`,
            });
          }
        }
        appendLog(io, room, {
          id: `temphp-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '临时生命值',
          senderRole: session.role,
          content: `🛡️ ${sourceName} 发动【${payload.effectName}】，【${target.name}】获得 ${payload.amount} 点临时生命值（当前临时 HP：${nextTemp}）！`,
        });
      } else if (payload.kind === 'remove_condition' && payload.condition) {
        target.conditions = target.conditions.filter((t) => t !== payload.condition);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const member = room.members[target.ownerClientId];
          if (member?.characterSummary) member.characterSummary.conditions = target.conditions;
          if (member?.socketId) {
            io.to(member.socketId).emit('character:condition-delta', {
              add: [],
              remove: [payload.condition],
              conditions: target.conditions,
            });
          }
        }
        appendLog(io, room, {
          id: `cond-rem-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '状态解除',
          senderRole: session.role,
          content: `✨ ${sourceName} 使用【${payload.effectName}】，解除了【${target.name}】的【${payload.condition}】状态！`,
        });
      } else if (payload.kind === 'save_only' && payload.saveAbility && payload.saveDc) {
        resolveTargetSavingThrow(io, room, target, {
          sourceName,
          effectName: payload.effectName,
          saveAbility: payload.saveAbility,
          saveDc: payload.saveDc,
          applyConditionOnFail: payload.condition,
        });
      } else if (payload.kind === 'condition' && payload.condition) {
        const applied = applyConditionRespectingImmunity(
          io,
          room,
          target,
          payload.condition,
          payload.effectName
        );
        if (applied) {
          appendLog(io, room, {
            id: `cond-add-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: target.isHidden ? 'dm' : 'public',
            senderName: '状态结算',
            senderRole: session.role,
            content: `✨ ${sourceName} 对【${target.name}】施加了【${payload.condition}】（${payload.effectName}）！`,
          });
        }
      }
    }
  );

  // Save-First & Multi-Target (AoE) / Contested Grapple & Shove Initiation
  socket.on(
    'combat:initiate-save',
    (
      payload: {
        sourceName?: string;
        effectName: string;
        targetCombatantIds: string[];
        saveAbility: AbilityKey;
        saveDc: number;
        damageExpr?: string;
        damageType?: string;
        saveHalfOnSuccess?: boolean;
        applyConditionOnFail?: ConditionTag;
        forcedMoveFt?: number;
        reduceMaxHpOnFail?: boolean;
        reduceMaxHpAmount?: number;
        contestedKind?: 'grapple' | 'shove';
      },
      ack?: (res: { ok: boolean; batchId?: string; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantIds?.length) {
        ack?.({ ok: false, error: '请先锁定至少一个目标' });
        return;
      }
      const { room, session } = ctx;
      const batch = initiateSaveBatch(io, room, socket.id, {
        sourceName: payload.sourceName || session.nickname,
        effectName: payload.effectName,
        targetCombatantIds: payload.targetCombatantIds,
        saveAbility: payload.saveAbility,
        saveDc: payload.saveDc,
        damageExpr: payload.damageExpr,
        damageType: payload.damageType,
        saveHalfOnSuccess: payload.saveHalfOnSuccess,
        applyConditionOnFail: payload.applyConditionOnFail,
        forcedMoveFt: payload.forcedMoveFt,
        reduceMaxHpOnFail: payload.reduceMaxHpOnFail,
        reduceMaxHpAmount: payload.reduceMaxHpAmount,
        contestedKind: payload.contestedKind,
      });
      if (!batch) {
        ack?.({ ok: false, error: '未找到有效目标' });
        return;
      }
      ack?.({ ok: true, batchId: batch.id });
    }
  );

  // Retroactive Hit-vs-AC recheck (e.g. Battle Master Precision Attack adding 1d8 to a near-miss)
  socket.on(
    'combat:recheck-attack-hit',
    (
      payload: { targetCombatantId: string; newTotal: number },
      ack?: (res: { ok: boolean; hit?: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false });
        return;
      }
      const target = ctx.room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target || target.ac === undefined) {
        ack?.({ ok: false });
        return;
      }
      const hit = payload.newTotal >= getEffectiveAc(target);
      ack?.({ ok: true, hit });
    }
  );

  // DM-only 1-click Undo for automated HP/Condition log settlements
  socket.on(
    'combat:undo-effect',
    (payload: { undoToken: string }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.undoToken) {
        ack?.({ ok: false, error: '仅 DM 可撤销结算' });
        return;
      }
      const res = undoCombatEffect(io, ctx.room, payload.undoToken);
      ack?.(res);
    }
  );

  // DM-only 5e Boss Legendary Resistance: flip a failed save in a SaveBatch to PASSED!
  socket.on(
    'combat:use-legendary-resistance',
    (
      payload: { batchId: string; combatantId: string },
      ack?: (res: { ok: boolean; error?: string; remaining?: number }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.batchId || !payload?.combatantId) {
        ack?.({ ok: false, error: '仅 DM 可触发传奇抗性' });
        return;
      }
      const res = useLegendaryResistanceOnSave(io, ctx.room, payload.batchId, payload.combatantId);
      ack?.(res);
    }
  );
}
