import type { Server, Socket } from 'socket.io';
import {
  applyGwfReroll12ToRoll5e,
  applyHalflingLuckyToRoll5e,
  buildAttackFlavorNarrative,
  calcTokenDistanceFt,
  evaluateGroupCheck5e,
  findTokenForCombatant,
  getEffectiveFaction,
  INCAPACITATING_CONDITIONS,
  isCombatantHostileToParty,
  isAttackMagicalOrSilvered5e,
  parseSlashRollCommand,
  rollDiceExpression,
  tryRollDiceExpression,
  type AbilityKey,
  type AdvantageMode,
  type AoeTemplateGeometry,
  type Combatant,
  type ConditionTag,
  type LogEntry,
  type ReactionSpellKind,
  type ReactionSpellWindow,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
  canSessionControlCombatant,
  clearConcentrationLinks,
  dmChannel,
  emitNeutralProvocation,
  getAuthorizedRoom,
  plChannel,
  recordSessionStat,
  requireDm,
  syncMemberFromCombatant,
} from './helpers.js';
import { sanitizeGroupCheckForRole, sanitizeLogEntryForRole } from '../utils/sanitizer.js';
import {
  applyConditionRespectingImmunity,
  applyDamageToSaveBatch,
  applyHpDeltaToCombatant,
  collectAoeCombatantIds,
  getEffectiveAc,
  initiateSaveBatch,
  pushCombatantTokenAway,
  recordPcSaveResultInBatch,
  releaseGrapplesHeldBy,
  resolveTargetSavingThrow,
  undoCombatEffect,
  useLegendaryResistanceOnSave,
} from '../utils/combatResolution.js';

// Tracks recent legitimate attacks per (room:client:target) to prevent AC binary-search probing via combat:recheck-attack-hit
const recentAttacksByClientTarget = new Map<string, { at: number; rechecks: number }>();

export function registerDiceHandlers(io: Server, socket: Socket): void {
  socket.on(
    'dice:roll',
    (
      payload: {
        expression: string;
        label?: string;
        advantage?: AdvantageMode;
        isSecret?: boolean;
        isPrivate?: boolean;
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
        const safeExpr = typeof payload?.expression === 'string' ? payload.expression.trim() : '';
        const safeLabel =
          typeof payload?.label === 'string' ? payload.label.trim().slice(0, 120) : '';
        const result = rollDiceExpression(safeExpr, payload.advantage ?? 'normal');
        const isSecret = Boolean(payload.isSecret && session.role === 'DM');

        const meta = payload.meta ? { ...payload.meta } : undefined;
        const isBlindRoll = Boolean(meta?.isBlindRoll);
        const isPrivate = Boolean(
          !isSecret && !isBlindRoll && (payload.isPrivate || meta?.isPrivateRoll)
        );
        if (isPrivate && meta) {
          meta.isPrivateRoll = true;
        }
        const entryVisibility: LogEntry['visibility'] =
          isSecret || isBlindRoll ? 'dm' : isPrivate ? 'private' : 'public';
        const visibleToClientIds = isPrivate ? [session.clientId] : undefined;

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

        // V27: Track Nat 20 / Nat 1 milestones in Session Recap stats (STRICTLY skip secret, blind, & private rolls to prevent leaks!)
        if (!isSecret && !isBlindRoll && !isPrivate && (result.isCritSuccess || result.isCritFail)) {
          const rollerName = payload.senderOverride || session.nickname;
          recordSessionStat(io, room, {
            actorName: rollerName,
            isPc: session.role === 'PL',
            nat20s: result.isCritSuccess ? 1 : 0,
            nat1s: result.isCritFail ? 1 : 0,
            highlight: result.isCritSuccess
              ? `🌟【${rollerName}】在「${safeLabel || '检定'}」掷出大成功 NAT 20（总计 ${result.total}）！`
              : `💀【${rollerName}】在「${safeLabel || '检定'}」掷出大失败 NAT 1！`,
          });
        }

        // Authoritative Target Attack Hit vs Effective AC Check (strictly hides hostile AC from PL!)
        const targetCombatant = meta?.targetCombatantId
          ? room.combat.combatants.find((c) => c.id === meta.targetCombatantId)
          : undefined;
        if (meta && targetCombatant) {
          meta.targetName = targetCombatant.name;
          if (meta.isAttack && targetCombatant.ac !== undefined) {
            const effectiveAc = getEffectiveAc(targetCombatant, {
              ignoreCover: Boolean(meta.ignoreCover),
            });
            meta.attackRollTotal = result.total;
            meta.attackHit = result.isCritSuccess
              ? true
              : result.isCritFail
                ? false
                : result.total >= effectiveAc;
            const atkKey = `${room.roomCode}:${session.clientId}:${targetCombatant.id}`;
            recentAttacksByClientTarget.set(atkKey, { at: Date.now(), rechecks: 0 });
            if (recentAttacksByClientTarget.size > 200) {
              const firstKey = recentAttacksByClientTarget.keys().next().value;
              if (firstKey) recentAttacksByClientTarget.delete(firstKey);
            }
          }
          // V27: Provoking a Neutral NPC by attacking (even on a miss!) alerts DM immediately!
          if (
            meta.isAttack &&
            session.role === 'PL' &&
            getEffectiveFaction(targetCombatant) === 'neutral'
          ) {
            const linkedTok = findTokenForCombatant(targetCombatant, room.battleMap.tokens);
            emitNeutralProvocation(io, room, {
              attackerName: payload.senderOverride || session.nickname,
              attackerClientId: session.clientId,
              targetCombatantId: targetCombatant.id,
              targetTokenId: linkedTok?.id,
              targetName: targetCombatant.name,
              factionGroup: targetCombatant.factionGroup || linkedTok?.factionGroup,
              actionName: payload.label || '攻击',
            });
          }
        }

        // Consume one-shot Help distraction / Vicious Mockery / break Hide & regular Invisibility!
        if ((meta?.isAttack || meta?.isSpellCast) && !isSecret) {
          let combatFlagsChanged = false;
          const attackerCmb = room.combat.combatants.find(
            (c) =>
              (meta.attackerCombatantId && c.id === meta.attackerCombatantId) ||
              (session.role === 'PL' && c.ownerClientId === session.clientId) ||
              c.name === (payload.senderOverride || session.nickname)
          );

          // V24: 5e Regular Invisibility breaks immediately upon attacking or casting a spell (Greater Invisibility persists!)
          if (
            attackerCmb &&
            attackerCmb.conditions.includes('隐形') &&
            attackerCmb.invisibilityKind !== 'greater'
          ) {
            attackerCmb.conditions = attackerCmb.conditions.filter((c) => c !== '隐形');
            attackerCmb.invisibilityKind = undefined;
            syncMemberFromCombatant(io, room, attackerCmb);
            if (attackerCmb.type === 'pc' && attackerCmb.ownerClientId) {
              const m = room.members[attackerCmb.ownerClientId];
              if (m?.socketId) {
                io.to(m.socketId).emit('character:condition-delta', {
                  add: [],
                  remove: ['隐形'],
                  conditions: attackerCmb.conditions,
                });
              }
            }
            combatFlagsChanged = true;
            appendLog(io, room, {
              id: `invis-brk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: attackerCmb.isHidden ? 'dm' : 'public',
              senderName: '隐形术结束',
              senderRole: session.role,
              content: `👁️【${attackerCmb.name}】发动${meta.isAttack ? '攻击' : '施法'}，【隐形术】自动失效并现出身形！`,
            });
          }

          if (meta.isAttack) {
            if (attackerCmb?.nextAttackDisadvantage) {
              attackerCmb.nextAttackDisadvantage = false;
              combatFlagsChanged = true;
            }
            const attackerSide: 'party' | 'monster' =
              session.role === 'PL'
                ? 'party'
                : attackerCmb?.type === 'monster'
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
              if (targetCombatant.type === 'pc' && targetCombatant.ownerClientId) {
                const m = room.members[targetCombatant.ownerClientId];
                if (m?.socketId) {
                  io.to(m.socketId).emit('character:condition-delta', {
                    add: [],
                    remove: ['曳光'],
                    conditions: targetCombatant.conditions,
                  });
                }
              }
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
            // V24: Ray of Frost (-10ft speed) & Chill Touch (no healing) cantrip riders on hit!
            if (meta.attackHit && targetCombatant && /冷冻射线|ray\s*of\s*frost/i.test(payload.label || '')) {
              if (targetCombatant.turnEconomy) {
                targetCombatant.turnEconomy.movementRemaining = Math.max(
                  0,
                  targetCombatant.turnEconomy.movementRemaining - 10
                );
              }
              combatFlagsChanged = true;
              appendLog(io, room, {
                id: `rof-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: targetCombatant.isHidden ? 'dm' : 'public',
                senderName: '戏法特效',
                senderRole: session.role,
                content: `❄️【${targetCombatant.name}】被【冷冻射线】寒霜减速，移速降低 10 尺！`,
              });
            }
            if (meta.attackHit && targetCombatant && /颤栗之触|chill\s*touch/i.test(payload.label || '')) {
              targetCombatant.noHealUntilNextTurn = true;
              combatFlagsChanged = true;
              appendLog(io, room, {
                id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: targetCombatant.isHidden ? 'dm' : 'public',
                senderName: '戏法特效',
                senderRole: session.role,
                content: `💀【${targetCombatant.name}】被【颤栗之触】幽灵之手缠绕，下回合前无法恢复生命值！`,
              });
            }
            // V24: Warlock Repelling Blast invocation — push target 10ft away on Eldritch Blast hit!
            if (meta.attackHit && targetCombatant && meta.repellingPushFt && meta.repellingPushFt > 0) {
              pushCombatantTokenAway(
                io,
                room,
                attackerCmb?.name || payload.senderOverride || session.nickname,
                targetCombatant,
                meta.repellingPushFt,
                '斥力魔爆'
              );
            }
            // V25: Sentinel feat — Opportunity Attack hit reduces target movement to 0!
            if (meta.attackHit && targetCombatant && meta.isOpportunityAttack && meta.sentinelStopMove) {
              if (targetCombatant.turnEconomy) {
                targetCombatant.turnEconomy.movementRemaining = 0;
              }
              combatFlagsChanged = true;
              appendLog(io, room, {
                id: `sent-stop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'system',
                visibility: targetCombatant.isHidden ? 'dm' : 'public',
                senderName: '专长 · 哨兵',
                senderRole: session.role,
                content: `🛡️【哨兵】专长生效：【${targetCombatant.name}】遭借机攻击命中，本回合剩余移动力归 0！`,
              });
            }
            // V25: Protection Fighting Style & Sentinel ally-attacked Reaction triggers!
            if (targetCombatant && attackerCmb && targetCombatant.id !== attackerCmb.id) {
              const aTok = findTokenForCombatant(attackerCmb, room.battleMap.tokens);
              const tTok = findTokenForCombatant(targetCombatant, room.battleMap.tokens);
              if (aTok && tTok) {
                const targetIsParty = targetCombatant.type !== 'monster';
                for (const ally of room.combat.combatants) {
                  if (ally.type !== 'pc' || !ally.ownerClientId) continue;
                  if (ally.id === targetCombatant.id || ally.id === attackerCmb.id) continue;
                  if (targetIsParty !== true) continue; // Only trigger for party PCs defending allies
                  if ((ally.hp ?? 0) <= 0 || ally.surprised || ally.conditions.includes('受惊') || ally.banished || ally.slowedActive) continue;
                  if (ally.conditions.some((cond) => INCAPACITATING_CONDITIONS.includes(cond))) continue;
                  if ((ally.turnEconomy?.reactions ?? 1) <= 0) continue;
                  const allyTok = findTokenForCombatant(ally, room.battleMap.tokens);
                  if (!allyTok) continue;
                  const elig: ReactionSpellKind[] = [];
                  if (
                    ally.hasProtectionStyle &&
                    calcTokenDistanceFt(allyTok, tTok, room.battleMap.gridSize) <= 5
                  ) {
                    elig.push('protection');
                  }
                  if (
                    ally.hasSentinelFeat &&
                    !targetCombatant.hasSentinelFeat &&
                    calcTokenDistanceFt(allyTok, aTok, room.battleMap.gridSize) <= (ally.meleeReachFt || 5)
                  ) {
                    elig.push('sentinel_strike');
                  }
                  if (elig.length > 0) {
                    const allyMember = room.members[ally.ownerClientId];
                    if (allyMember?.socketId) {
                      io.to(allyMember.socketId).emit('combat:reaction-window', {
                        window: {
                          id: `rx-ally-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          triggerKind: 'ally_attacked',
                          targetClientId: ally.ownerClientId,
                          targetCombatantId: targetCombatant.id,
                          targetName: targetCombatant.name,
                          attackerCombatantId: attackerCmb.id,
                          attackerName: attackerCmb.name,
                          attackRollTotal: result.total,
                          targetAcBefore: getEffectiveAc(targetCombatant, { ignoreCover: Boolean(meta.ignoreCover) }),
                          eligibleSpells: elig,
                          createdAt: Date.now(),
                        },
                      });
                    }
                  }
                }
              }
            }
            if (attackerCmb?.hiddenStealth !== undefined) {
              attackerCmb.hiddenStealth = undefined;
              combatFlagsChanged = true;
            }
          }
          if (combatFlagsChanged) {
            broadcastCombat(io, room);
          }
        }

        const entry: LogEntry = {
          id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: entryVisibility,
          ...(visibleToClientIds ? { visibleToClientIds } : {}),
          senderName: payload.senderOverride || session.nickname,
          senderRole: session.role,
          title: safeLabel
            ? isBlindRoll
              ? `🙈 盲骰 · ${safeLabel}`
              : safeLabel
            : isBlindRoll
              ? '🙈 玩家盲骰检定'
              : undefined,
          roll: result,
          meta,
        };

        appendLog(io, room, entry);

        // V26 Tier-3: Persisted private blind-roll receipt for the roller (survives refresh, never leaks total or shows to other PLs)
        if (isBlindRoll && session.role === 'PL') {
          appendLog(io, room, {
            id: `blind-ack-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'private',
            visibleToClientIds: [session.clientId],
            senderName: '暗骰提交',
            senderRole: 'PL',
            content: `🙈【${entry.senderName}】完成了暗骰【${safeLabel || '秘密检定'}】，结果已秘密发送给 DM。`,
            meta: { isBlindReceipt: true },
          });
        }

        // V26 Tier-3: Group Check auto-tally (PHB p.175 >=50% pass!)
        if (meta?.groupCheckId && room.activeGroupCheck?.id === meta.groupCheckId) {
          const gc = room.activeGroupCheck;
          const passed = result.total >= gc.dc;
          gc.results[session.clientId] = {
            clientId: session.clientId,
            name: entry.senderName,
            total: result.total,
            passed,
          };
          const tally = evaluateGroupCheck5e(
            Object.values(gc.results),
            Math.max(1, gc.targetClientIds.length)
          );
          if (tally.allSubmitted && !gc.resolved) {
            gc.resolved = true;
            gc.groupPassed = tally.groupPassed;
            appendLog(io, room, {
              id: `gc-done-${Date.now()}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: 'public',
              senderName: '群体检定结算',
              senderRole: 'DM',
              content: tally.groupPassed
                ? `🎉 全队群体检定【${gc.title}】通过！（${tally.passedCount}/${gc.targetClientIds.length} 人达标，满足 ≥${tally.requiredPasses} 要求）`
                : `💥 全队群体检定【${gc.title}】失败！（仅 ${tally.passedCount}/${gc.targetClientIds.length} 人达标，未达到 ≥${tally.requiredPasses} 要求）`,
            });
          }
          io.to(dmChannel(room.roomCode)).emit('room:group-check-updated', { groupCheck: gc });
          io.to(plChannel(room.roomCode)).emit('room:group-check-updated', {
            groupCheck: sanitizeGroupCheckForRole(gc, 'PL'),
          });
        }

        if (halflingLuckyNote) {
          appendLog(io, room, {
            id: `lucky-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: entryVisibility,
            ...(visibleToClientIds ? { visibleToClientIds } : {}),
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
            visibility: entryVisibility,
            ...(visibleToClientIds ? { visibleToClientIds } : {}),
            senderName: '战斗风格',
            senderRole: session.role,
            content: gwfNote,
          });
        }

        // V28: Mobile Feat (PHB p.168) — making a melee attack against a creature prevents OA from that creature for the rest of the turn!
        if (!isSecret && meta?.isAttack && !meta.attackIsRanged && targetCombatant) {
          const mobileAttacker = room.combat.combatants.find(
            (c) =>
              (session.role === 'PL' && c.ownerClientId === session.clientId) ||
              c.name === entry.senderName
          );
          if (mobileAttacker?.hasMobileFeat) {
            const set = new Set(mobileAttacker.mobileAttackedTargetIds || []);
            if (!set.has(targetCombatant.id)) {
              set.add(targetCombatant.id);
              mobileAttacker.mobileAttackedTargetIds = Array.from(set);
              broadcastCombat(io, room);
            }
          }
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
          !targetCombatant.surprised &&
          !targetCombatant.conditions.includes('受惊') &&
          !targetCombatant.slowedActive &&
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
          !targetCombatant.surprised &&
          !targetCombatant.conditions.includes('受惊') &&
          !targetCombatant.slowedActive &&
          !targetCombatant.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) &&
          (targetCombatant.turnEconomy?.reactions ?? 1) > 0
        ) {
          const monHasShield = Boolean(
            targetCombatant.statBlock?.actions?.some(
              (a) => a.actionCost === 'reaction' && /护盾术|shield/i.test(a.name)
            )
          );
          const monHasParry = Boolean(
            !meta.attackIsRanged &&
              targetCombatant.statBlock?.actions?.some(
                (a) => a.actionCost === 'reaction' && /格挡|招架|parry/i.test(a.name)
              )
          );
          const monSlots = targetCombatant.monsterSpellSlots || {};
          const monHasSlot = Object.values(monSlots).some((sl) => sl && sl.max > sl.used);
          const dmEligible: ReactionSpellKind[] = [];
          if (monHasShield && (Object.keys(monSlots).length === 0 || monHasSlot)) {
            dmEligible.push('shield');
          }
          if (monHasParry) {
            dmEligible.push('monster_parry');
          }
          if (dmEligible.length > 0) {
            const attackerCmb = room.combat.combatants.find((c) => c.name === entry.senderName);
            const targetAcBefore = getEffectiveAc(targetCombatant);
            const dmWin: ReactionSpellWindow = {
              id: `rx-mon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              triggerKind: 'attack_hit',
              targetRole: 'DM',
              targetCombatantId: targetCombatant.id,
              targetName: targetCombatant.name,
              attackerCombatantId: attackerCmb?.id,
              attackerName: entry.senderName,
              attackRollTotal: result.total,
              targetAcBefore,
              eligibleSpells: dmEligible,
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
          !targetCombatant.surprised &&
          !targetCombatant.conditions.includes('受惊') &&
          !targetCombatant.slowedActive &&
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
            applyDamageToSaveBatch(
              io,
              room,
              meta.saveBatchId,
              result.total,
              meta.damageType,
              result.breakdownByType
            );
          } else if (meta.targetCombatantIds && meta.targetCombatantIds.length > 0 && meta.applyEffect === 'damage' && result.total > 0) {
            const dmgAttacker =
              (meta.attackerCombatantId
                ? room.combat.combatants.find((c) => c.id === meta.attackerCombatantId)
                : undefined) ||
              room.combat.combatants.find((c) => c.name === entry.senderName);
            const multiDmgEntries: Array<[string | undefined, number]> =
              result.breakdownByType && Object.keys(result.breakdownByType).length > 0
                ? Object.entries(result.breakdownByType).filter(([, amt]) => amt > 0)
                : [[meta.damageType, result.total]];
            for (const tid of meta.targetCombatantIds) {
              const t = room.combat.combatants.find((c) => c.id === tid);
              if (t) {
                for (const [dtype, amt] of multiDmgEntries) {
                  applyHpDeltaToCombatant(io, room, t, -amt, `${dtype || ''}伤害`, {
                    damageType: dtype,
                    isCrit: meta.isCritDamage,
                    isMagicalOrSilvered:
                      meta.isMagicalOrSilvered ??
                      isAttackMagicalOrSilvered5e(safeLabel, dtype),
                    attackerCombatantId: dmgAttacker?.id,
                    attackerName: dmgAttacker?.name || entry.senderName,
                  });
                }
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
              const dmgEntries: Array<[string | undefined, number]> =
                result.breakdownByType && Object.keys(result.breakdownByType).length > 0
                  ? Object.entries(result.breakdownByType).filter(([, amt]) => amt > 0)
                  : [[meta.damageType, result.total]];
              for (const [dtype, amt] of dmgEntries) {
                applyHpDeltaToCombatant(
                  io,
                  room,
                  targetCombatant,
                  -amt,
                  `${dtype || ''}伤害`,
                  {
                    damageType: dtype,
                    isCrit: meta.isCritDamage,
                    lifestealActorId: meta.lifestealActorId,
                    reduceMaxHp: meta.reduceMaxHp,
                    isMagicalOrSilvered:
                      meta.isMagicalOrSilvered ??
                      isAttackMagicalOrSilvered5e(safeLabel, dtype),
                    attackIsRanged: meta.attackIsRanged,
                    attackIsMelee: meta.attackIsMelee,
                    attackerCombatantId: dmgAttacker?.id,
                    attackerName: dmgAttacker?.name || entry.senderName,
                    nonLethal: meta.nonLethal,
                  }
                );
              }
              // V26 Tier-3: Swallowed victim dealing damage inside swallower triggers CON save to regurgitate!
              if (dmgAttacker?.swallowedBy?.combatantId === targetCombatant.id && result.total > 0) {
                dmgAttacker.swallowedBy.damageDealtThisTurn += result.total;
                const sw = dmgAttacker.swallowedBy;
                if (sw.damageDealtThisTurn >= sw.escapeDamageThreshold && (targetCombatant.hp ?? 0) > 0) {
                  sw.damageDealtThisTurn = 0;
                  const conMod =
                    targetCombatant.statBlock?.savingThrows?.con ?? 2;
                  const conRoll = rollDiceExpression(`1d20${conMod >= 0 ? `+${conMod}` : conMod}`);
                  const keptDown = conRoll.total >= sw.conSaveDc;
                  appendLog(io, room, {
                    id: `sw-con-${Date.now()}`,
                    timestamp: Date.now(),
                    kind: 'roll',
                    visibility: 'public',
                    senderName: targetCombatant.name,
                    senderRole: 'DM',
                    title: `体内受创反胃体质豁免 (DC ${sw.conSaveDc})`,
                    roll: conRoll,
                    meta: { dcTarget: sw.conSaveDc, dcSuccess: keptDown },
                  });
                  if (!keptDown) {
                    dmgAttacker.swallowedBy = undefined;
                    dmgAttacker.conditions = dmgAttacker.conditions.filter((c) => c !== '失明' && c !== '束缚');
                    if (!dmgAttacker.conditions.includes('倒地')) dmgAttacker.conditions.push('倒地');
                    dmgAttacker.cover = 'none';
                    syncMemberFromCombatant(io, room, dmgAttacker);
                    broadcastCombat(io, room);
                    appendLog(io, room, {
                      id: `sw-reg-${Date.now()}`,
                      timestamp: Date.now(),
                      kind: 'system',
                      visibility: 'public',
                      senderName: '吐出脱离',
                      senderRole: 'DM',
                      content: `🤮【${targetCombatant.name}】未能扛住腹中剧痛（体质豁免 ${conRoll.total} < DC ${sw.conSaveDc}），被迫将【${dmgAttacker.name}】吐出体外！`,
                    });
                  }
                }
              }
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

        // Automatic SaveBatch + Pending Damage + Condition lifecycle resolution when PL/DM answers a Check Prompt
        if (meta && meta.dcTarget !== undefined && meta.dcSuccess !== undefined) {
          // Enforce ownership: PL may only submit save/condition outcomes for their own clientId!
          const targetClientId =
            session.role === 'DM'
              ? meta.targetClientId || session.clientId
              : session.clientId;
          // Also support DM resolving a Monster/NPC's concentration save via targetCombatantId!
          const monsterConcTarget =
            session.role === 'DM' && meta.isConcentrationSave && meta.targetCombatantId
              ? room.combat.combatants.find((c) => c.id === meta.targetCombatantId && c.type !== 'pc')
              : undefined;
          const matchingCombatants = monsterConcTarget
            ? [monsterConcTarget]
            : room.combat.combatants.filter(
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

        const ackEntry =
          isBlindRoll && session.role === 'PL'
            ? {
                ...sanitizeLogEntryForRole(entry, 'PL'),
                roll: undefined,
                meta: { ...sanitizeLogEntryForRole(entry, 'PL').meta, dcSuccess: undefined },
              }
            : sanitizeLogEntryForRole(entry, session.role);
        ack?.({
          ok: true,
          entry: ackEntry,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '掷骰公式解析失败';
        socket.emit('error:toast', { message: msg });
        ack?.({ ok: false, error: msg });
      }
    }
  );

  socket.on(
    'chat:send',
    (payload: { text: string; defaultAdvantage?: AdvantageMode; isPrivate?: boolean }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) return;
      const { room, session } = ctx;
      const rawText = typeof payload?.text === 'string' ? payload.text.trim() : '';
      if (!rawText) return;
      if (rawText.length > 1000) {
        socket.emit('error:toast', { message: '单条消息长度不能超过 1000 字符' });
        return;
      }
      const text = rawText;

      const parsed = parseSlashRollCommand(text);
      if (parsed) {
        if (parsed.isSecret && session.role !== 'DM') {
          socket.emit('error:toast', { message: '只有 DM 可以使用 /gm 暗骰指令' });
          return;
        }
        try {
          const adv =
            parsed.advantage !== 'normal' ? parsed.advantage : payload.defaultAdvantage ?? 'normal';
          const result = rollDiceExpression(parsed.expression, adv);
          const isPrivate = Boolean(
            !parsed.isSecret && (parsed.isPrivate || (payload.isPrivate && session.role === 'PL'))
          );
          appendLog(io, room, {
            id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: parsed.isSecret ? 'dm' : isPrivate ? 'private' : 'public',
            ...(isPrivate ? { visibleToClientIds: [session.clientId] } : {}),
            senderName: session.nickname,
            senderRole: session.role,
            title: parsed.label.slice(0, 120) || undefined,
            roll: result,
            ...(isPrivate ? { meta: { isPrivateRoll: true } } : {}),
          });
        } catch (err) {
          socket.emit('error:toast', {
            message: err instanceof Error ? err.message : '无效的掷骰指令',
          });
        }
        return;
      }

      const isPrivateChat = Boolean(payload.isPrivate && session.role === 'PL');
      appendLog(io, room, {
        id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        kind: 'chat',
        visibility: isPrivateChat ? 'private' : 'public',
        ...(isPrivateChat ? { visibleToClientIds: [session.clientId] } : {}),
        senderName: session.nickname,
        senderRole: session.role,
        content: text,
      });
    }
  );

  socket.on('log:system-note', (payload: { title?: string; content: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || typeof payload?.content !== 'string' || !payload.content.trim()) return;
    const { room, session } = ctx;
    appendLog(io, room, {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: session.nickname,
      senderRole: session.role,
      title: typeof payload.title === 'string' ? payload.title.slice(0, 120) : undefined,
      content: payload.content.slice(0, 1000),
    });
  });

  // Direct non-roll target effects (e.g. Lay on Hands fixed heal, Hold Person save-only, Turn Undead, Stunning Strike, Haste, Agathys)
  socket.on(
    'combat:apply-target-effect',
    (payload: {
      targetCombatantId: string;
      kind:
        | 'heal'
        | 'damage'
        | 'save_only'
        | 'condition'
        | 'temp_hp'
        | 'remove_condition'
        | 'haste'
        | 'agathys'
        | 'shield_of_faith'
        | 'slow'
        | 'banish'
        | 'fly'
        | 'spiritual_weapon'
        | 'pass_without_trace'
        | 'wall_of_force'
        | 'forcecage'
        | 'monster_heal'
        | 'summon_link';
      summonedTokenIds?: string[];
      amount?: number;
      effectName: string;
      sourceName?: string;
      casterCombatantId?: string;
      saveAbility?: AbilityKey;
      saveDc?: number;
      condition?: ConditionTag;
      invisibilityKind?: 'normal' | 'greater';
      wakeOnDamage?: boolean;
      castLevel?: number;
      damageExpr?: string;
      damageType?: string;
      endOfTurnSave?: { condition: ConditionTag; saveAbility: AbilityKey; saveDc: number };
      x?: number;
      y?: number;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) return;
      const { room, session } = ctx;
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target) return;

      // Enforce PL authorization & sane bounds on combat:apply-target-effect
      if (session.role !== 'DM') {
        if (payload.kind === 'monster_heal') {
          socket.emit('error:toast', { message: '只有 DM 可以执行怪物治疗' });
          return;
        }
        if (
          payload.casterCombatantId &&
          !canSessionControlCombatant(session, room, payload.casterCombatantId)
        ) {
          socket.emit('error:toast', { message: '无权以他人角色身份发动此效果' });
          return;
        }
        const selfOrOwnedKinds = new Set([
          'remove_condition',
          'temp_hp',
          'agathys',
          'spiritual_weapon',
          'summon_link',
          'wall_of_force',
          'pass_without_trace',
          'forcecage',
        ]);
        if (selfOrOwnedKinds.has(payload.kind)) {
          const checkId = payload.casterCombatantId || payload.targetCombatantId;
          if (!canSessionControlCombatant(session, room, checkId)) {
            socket.emit('error:toast', { message: '无权修改非己方角色的该状态或效果' });
            return;
          }
        } else {
          const ownsAnyCombatant = room.combat.combatants.some(
            (c) => c.type === 'pc' && c.ownerClientId === session.clientId
          );
          if (!ownsAnyCombatant) {
            socket.emit('error:toast', { message: '你尚未在先攻表中拥有己方角色' });
            return;
          }
        }
        if (typeof payload.amount === 'number' && Number.isFinite(payload.amount)) {
          payload.amount = Math.max(0, Math.min(500, Math.floor(payload.amount)));
        }
      }

      const sourceName = payload.sourceName || session.nickname;
      if (payload.kind === 'heal' && payload.amount && payload.amount > 0) {
        applyHpDeltaToCombatant(io, room, target, payload.amount, payload.effectName);
      } else if (payload.kind === 'damage' && payload.amount && payload.amount > 0) {
        applyHpDeltaToCombatant(io, room, target, -payload.amount, payload.effectName, {
          damageType: payload.damageType,
        });
      } else if (payload.kind === 'agathys' && payload.amount && payload.amount > 0) {
        const nextTemp = Math.max(target.tempHp || 0, payload.amount);
        target.tempHp = nextTemp;
        target.armorOfAgathys = { coldDamage: payload.amount };
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const member = room.members[target.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:hp-synced', {
              hp: target.hp ?? 0,
              tempHp: nextTemp,
              conditions: target.conditions,
              delta: 0,
              reason: `艾嘉西斯之铠赋予 ${payload.amount} 点临时 HP 与 ${payload.amount} 点近战寒冷反伤`,
            });
          }
        }
        appendLog(io, room, {
          id: `agathys-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '艾嘉西斯之铠',
          senderRole: session.role,
          content: `❄️【${target.name}】覆上寒冰护铠，获得 ${payload.amount} 点临时 HP（存续期间近战击中者自动受到 ${payload.amount} 点寒冷反伤）！`,
        });
      } else if (payload.kind === 'haste') {
        target.hasteActive = true;
        target.hasteLethargy = false;
        const hasteBuff = {
          id: `haste-${Date.now()}`,
          name: '加速术',
          polarity: 'buff' as const,
          acBonus: 2,
          durationMode: 'concentration' as const,
          note: 'AC +2、敏豁优势、移速翻倍、每回合额外 +1 动作（结束时 1 回合虚弱）',
        };
        target.customBuffs = [
          ...(target.customBuffs || []).filter((b) => !/加速术/.test(b.name)),
          hasteBuff,
        ];
        if (target.turnEconomy) {
          target.turnEconomy.actions += 1;
          target.turnEconomy.movementRemaining += target.turnEconomy.maxMovement;
        }
        syncMemberFromCombatant(io, room, target);
        if (target.type === 'pc' && target.ownerClientId) {
          const ownerMember = room.members[target.ownerClientId];
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('character:buffs-synced', {
              customBuffs: target.customBuffs,
            });
          }
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `haste-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '加速术',
          senderRole: session.role,
          content: `⚡【${sourceName}】对【${target.name}】施放【加速术】：AC +2、敏捷豁免优势、移速翻倍且每回合额外 +1 动作！`,
        });
      } else if (payload.kind === 'shield_of_faith') {
        const sofBuff = {
          id: `sof-${Date.now()}`,
          name: '信仰护盾',
          polarity: 'buff' as const,
          acBonus: 2,
          durationMode: 'concentration' as const,
          note: '专注期间护甲等级 AC +2',
        };
        target.customBuffs = [
          ...(target.customBuffs || []).filter((b) => !/信仰护盾/.test(b.name)),
          sofBuff,
        ];
        syncMemberFromCombatant(io, room, target);
        if (target.type === 'pc' && target.ownerClientId) {
          const ownerMember = room.members[target.ownerClientId];
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('character:buffs-synced', {
              customBuffs: target.customBuffs,
            });
          }
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `sof-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '信仰护盾',
          senderRole: session.role,
          content: `🛡️【${sourceName}】对【${target.name}】专注施放【信仰护盾】：持续期间 AC +2！`,
        });
      } else if (payload.kind === 'slow') {
        target.slowedActive = true;
        const slowBuff = {
          id: `slow-${Date.now()}`,
          name: '缓慢术',
          polarity: 'debuff' as const,
          acBonus: -2,
          durationMode: 'concentration' as const,
          note: 'AC -2、敏豁 -2、移速减半、禁反应、每回合动作/附赠二选一',
        };
        target.customBuffs = [
          ...(target.customBuffs || []).filter((b) => !/缓慢术/.test(b.name)),
          slowBuff,
        ];
        if (target.turnEconomy) {
          target.turnEconomy.reactions = 0;
          target.turnEconomy.maxReactions = 0;
          target.turnEconomy.movementRemaining = Math.floor(target.turnEconomy.movementRemaining / 2);
        }
        if (payload.casterCombatantId) {
          const caster = room.combat.combatants.find((c) => c.id === payload.casterCombatantId);
          if (caster) {
            if (caster.concentrationSpell !== (payload.effectName || '缓慢术')) {
              clearConcentrationLinks(io, room, caster, '改施【缓慢术】');
              caster.concentrationSpell = payload.effectName || '缓慢术';
            }
            if (!caster.conditions.includes('专注')) caster.conditions = [...caster.conditions, '专注'];
            caster.concentrationLinks = [
              ...(caster.concentrationLinks || []),
              { targetCombatantId: target.id, condition: '缓慢' },
            ];
          }
        }
        syncMemberFromCombatant(io, room, target);
        if (target.type === 'pc' && target.ownerClientId) {
          const ownerMember = room.members[target.ownerClientId];
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('character:buffs-synced', {
              customBuffs: target.customBuffs,
            });
          }
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `slow-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '缓慢术',
          senderRole: session.role,
          content: `🐌【${target.name}】陷入【缓慢术】：AC -2、敏捷豁免 -2、移速减半、无法使用反应！`,
        });
      } else if (payload.kind === 'banish') {
        target.banished = true;
        if (!target.conditions.includes('失能')) {
          target.conditions = [...target.conditions, '失能'];
        }
        if (target.conditions.includes('专注')) {
          target.conditions = target.conditions.filter((c) => c !== '专注');
          clearConcentrationLinks(io, room, target, '被放逐至异位面失能');
        }
        if (payload.casterCombatantId) {
          const caster = room.combat.combatants.find((c) => c.id === payload.casterCombatantId);
          if (caster) {
            if (caster.concentrationSpell !== (payload.effectName || '放逐术')) {
              clearConcentrationLinks(io, room, caster, '改施【放逐术】');
              caster.concentrationSpell = payload.effectName || '放逐术';
            }
            if (!caster.conditions.includes('专注')) caster.conditions = [...caster.conditions, '专注'];
            caster.concentrationLinks = [
              ...(caster.concentrationLinks || []),
              { targetCombatantId: target.id, condition: '放逐' },
            ];
          }
        }
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `ban-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '放逐术',
          senderRole: session.role,
          content: `🌀【${target.name}】被【放逐术】放逐至无害异位面（暂离战场并失能，专注中断时回归）！`,
        });
      } else if (payload.kind === 'fly') {
        const flyBuff = {
          id: `fly-${Date.now()}`,
          name: '飞行术',
          polarity: 'buff' as const,
          durationMode: 'concentration' as const,
          note: '专注 10 分钟：获得 60 尺飞行速度',
        };
        target.customBuffs = [
          ...(target.customBuffs || []).filter((b) => !/飞行术/.test(b.name)),
          flyBuff,
        ];
        if (target.turnEconomy) {
          target.turnEconomy.maxMovement = Math.max(target.turnEconomy.maxMovement, 60);
          target.turnEconomy.movementRemaining = Math.max(target.turnEconomy.movementRemaining, 60);
        }
        const flyTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (flyTok && (flyTok.elevationFt || 0) === 0) {
          flyTok.elevationFt = 10;
          broadcastMap(io, room);
        }
        if (payload.casterCombatantId) {
          const caster = room.combat.combatants.find((c) => c.id === payload.casterCombatantId);
          if (caster) {
            if (caster.concentrationSpell !== '飞行术') {
              clearConcentrationLinks(io, room, caster, '改施【飞行术】');
              caster.concentrationSpell = '飞行术';
            }
            if (!caster.conditions.includes('专注')) caster.conditions = [...caster.conditions, '专注'];
            caster.concentrationLinks = [
              ...(caster.concentrationLinks || []),
              { targetCombatantId: target.id, condition: '飞行术' },
            ];
          }
        }
        syncMemberFromCombatant(io, room, target);
        if (target.type === 'pc' && target.ownerClientId) {
          const ownerMember = room.members[target.ownerClientId];
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('character:buffs-synced', {
              customBuffs: target.customBuffs,
            });
          }
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `fly-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '飞行术',
          senderRole: session.role,
          content: `🪽【${sourceName}】对【${target.name}】专注施放【飞行术】：获得 60 尺飞行速度（已升空 10 尺，可在棋子右键继续调整高度）！`,
        });
      } else if (payload.kind === 'pass_without_trace') {
        const caster =
          (payload.casterCombatantId
            ? room.combat.combatants.find((c) => c.id === payload.casterCombatantId)
            : undefined) || target;
        const casterTok = findTokenForCombatant(caster, room.battleMap.tokens);
        const casterIsHostile = isCombatantHostileToParty(caster);
        const affected: string[] = [];
        clearConcentrationLinks(io, room, caster, '改施【行动无踪】');
        caster.concentrationSpell = '行动无踪';
        const links: NonNullable<Combatant['concentrationLinks']> = [];
        if (!caster.conditions.includes('专注')) {
          caster.conditions = [...caster.conditions, '专注'];
        }
        for (const ally of room.combat.combatants) {
          if (isCombatantHostileToParty(ally) !== casterIsHostile) continue;
          if ((ally.hp ?? 1) <= 0) continue;
          const aTok = findTokenForCombatant(ally, room.battleMap.tokens);
          if (casterTok && aTok && calcTokenDistanceFt(casterTok, aTok, room.battleMap.gridSize) > 30) {
            continue;
          }
          ally.customBuffs = [
            ...(ally.customBuffs || []).filter((b) => !/行动无踪/.test(b.name)),
            {
              id: `pwt-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
              name: '行动无踪 (+10 隐匿)',
              polarity: 'buff',
              durationMode: 'concentration',
              note: '专注 1 小时：30 尺内盟友敏捷（隐匿）检定 +10 且无法被非魔法手段追踪',
            },
          ];
          links.push({ targetCombatantId: ally.id, condition: '行动无踪' });
          affected.push(ally.name);
          syncMemberFromCombatant(io, room, ally, { broadcast: false });
          if (ally.type === 'pc' && ally.ownerClientId) {
            const m = room.members[ally.ownerClientId];
            if (m?.socketId) {
              io.to(m.socketId).emit('character:buffs-synced', { customBuffs: ally.customBuffs });
            }
          }
        }
        caster.concentrationLinks = links;
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `pwt-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '行动无踪',
          senderRole: session.role,
          content: `🌫️【${sourceName}】专注施放【行动无踪】：30 尺内盟友（${affected.join('、') || caster.name}）隐匿检定 +10（专注中断自动消散）！`,
        });
      } else if (payload.kind === 'wall_of_force') {
        const caster =
          (payload.casterCombatantId
            ? room.combat.combatants.find((c) => c.id === payload.casterCombatantId)
            : undefined) || target;
        const g = Math.max(24, room.battleMap.gridSize || 64);
        const refTok =
          findTokenForCombatant(target, room.battleMap.tokens) ||
          findTokenForCombatant(caster, room.battleMap.tokens);
        const cx = payload.x ?? (refTok ? refTok.x : g * 6);
        const cy = payload.y ?? (refTok ? refTok.y - g : g * 5);
        const wallId = `fwall-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        if (!room.battleMap.walls) room.battleMap.walls = [];
        room.battleMap.walls.push({
          id: wallId,
          x1: Math.max(0, Math.round(cx - g * 2.5)),
          y1: Math.max(0, Math.round(cy)),
          x2: Math.min(1600, Math.round(cx + g * 2.5)),
          y2: Math.max(0, Math.round(cy)),
          kind: 'wall',
          isOpen: false,
          isForceWall: true,
          casterCombatantId: caster.id,
        });
        clearConcentrationLinks(io, room, caster, '改施【力墙术】');
        caster.concentrationSpell = '力墙术';
        if (!caster.conditions.includes('专注')) {
          caster.conditions = [...caster.conditions, '专注'];
        }
        caster.concentrationLinks = [
          { targetCombatantId: caster.id, condition: '力墙', wallIds: [wallId] },
        ];
        broadcastMap(io, room);
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `wof-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '力墙术',
          senderRole: session.role,
          content: `🔷【${sourceName}】专注施放【力墙术】：在战棋地图上升起一道无敌的透明力场墙体（不可穿透，专注中断自动消散）！`,
        });
      } else if (payload.kind === 'forcecage') {
        const caster =
          (payload.casterCombatantId
            ? room.combat.combatants.find((c) => c.id === payload.casterCombatantId)
            : undefined) || target;
        const g = Math.max(24, room.battleMap.gridSize || 64);
        const refTok = findTokenForCombatant(target, room.battleMap.tokens);
        const cx = payload.x ?? (refTok ? refTok.x : g * 6);
        const cy = payload.y ?? (refTok ? refTok.y : g * 5);
        const half = g * 2; // 20x20ft box (4x4 grid cells)
        const left = Math.max(0, Math.round(cx - half));
        const right = Math.min(1600, Math.round(cx + half));
        const top = Math.max(0, Math.round(cy - half));
        const bottom = Math.min(1040, Math.round(cy + half));
        const baseId = `fcage-${Date.now()}`;
        if (!room.battleMap.walls) room.battleMap.walls = [];
        room.battleMap.walls.push(
          { id: `${baseId}-n`, x1: left, y1: top, x2: right, y2: top, kind: 'wall', isOpen: false, isForceWall: true, casterCombatantId: caster.id },
          { id: `${baseId}-s`, x1: left, y1: bottom, x2: right, y2: bottom, kind: 'wall', isOpen: false, isForceWall: true, casterCombatantId: caster.id },
          { id: `${baseId}-w`, x1: left, y1: top, x2: left, y2: bottom, kind: 'wall', isOpen: false, isForceWall: true, casterCombatantId: caster.id },
          { id: `${baseId}-e`, x1: right, y1: top, x2: right, y2: bottom, kind: 'wall', isOpen: false, isForceWall: true, casterCombatantId: caster.id }
        );
        broadcastMap(io, room);
        appendLog(io, room, {
          id: `fcage-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '力场监牢',
          senderRole: session.role,
          content: `💠【${sourceName}】施放 7 环【力场监牢】（无需专注）：在【${target.name}】四周筑起 20×20 尺不可穿透的立体力场囚笼！`,
        });
      } else if (payload.kind === 'monster_heal') {
        if (session.role !== 'DM') {
          socket.emit('error:toast', { message: '仅 DM 可触发怪物自我治疗' });
          return;
        }
        const healExpr = payload.damageExpr || '1d8+2';
        const healRes = tryRollDiceExpression(healExpr);
        if (!healRes.ok) {
          socket.emit('error:toast', { message: `治疗公式无效：${healRes.error}` });
          return;
        }
        const healRoll = healRes.result;
        appendLog(io, room, {
          id: `mheal-roll-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: sourceName,
          senderRole: session.role,
          title: `${payload.effectName} · 治疗量（→ ${target.name}）`,
          roll: healRoll,
        });
        applyHpDeltaToCombatant(io, room, target, healRoll.total, payload.effectName);
      } else if (payload.kind === 'summon_link') {
        const caster =
          (payload.casterCombatantId
            ? room.combat.combatants.find((c) => c.id === payload.casterCombatantId)
            : undefined) || target;
        const tokIds = Array.isArray((payload as { summonedTokenIds?: string[] }).summonedTokenIds)
          ? ((payload as { summonedTokenIds?: string[] }).summonedTokenIds || [])
          : [];
        if (tokIds.length > 0) {
          clearConcentrationLinks(io, room, caster, `改施【${payload.effectName || '召唤法术'}】`);
          caster.concentrationSpell = payload.effectName || '召唤动物';
          if (!caster.conditions.includes('专注')) {
            caster.conditions = [...caster.conditions, '专注'];
          }
          caster.concentrationLinks = [
            { targetCombatantId: caster.id, condition: '召唤', summonedTokenIds: tokIds },
          ];
          broadcastCombat(io, room);
        }
      } else if (payload.kind === 'spiritual_weapon') {
        target.spiritualWeaponActive = {
          castLevel: payload.castLevel || 2,
          damageExpr: payload.damageExpr || '1d8',
          remainingRounds: 10,
        };
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `sw-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '灵体武器',
          senderRole: session.role,
          content: `✨【${target.name}】唤出持续 10 轮的【灵体武器】（${payload.damageExpr || '1d8'} 力场），后续回合可直接以附赠动作挥击而不再消耗法术位！`,
        });
      } else if (payload.kind === 'temp_hp' && payload.amount && payload.amount > 0) {
        // 5e Temp HP does not stack; take the higher value
        const nextTemp = Math.max(target.tempHp || 0, payload.amount);
        target.tempHp = nextTemp;
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const member = room.members[target.ownerClientId];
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
        const wasConc = payload.condition === '专注' && target.conditions.includes('专注');
        target.conditions = target.conditions.filter((t) => t !== payload.condition);
        if (payload.condition === '隐形') target.invisibilityKind = undefined;
        if (wasConc) clearConcentrationLinks(io, room, target, `${payload.effectName}解除了专注`);
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const member = room.members[target.ownerClientId];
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
          if (payload.condition === '隐形' && payload.invisibilityKind) {
            target.invisibilityKind = payload.invisibilityKind;
          }
          if (payload.wakeOnDamage) {
            target.wakeOnDamage = true;
          }
          if (payload.endOfTurnSave) {
            target.endOfTurnSaves = [
              ...(target.endOfTurnSaves || []).filter(
                (s) => s.condition !== payload.endOfTurnSave!.condition
              ),
              { ...payload.endOfTurnSave, sourceName: payload.effectName },
            ];
          }
          syncMemberFromCombatant(io, room, target);
          broadcastCombat(io, room);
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
        aoeGeometry?: AoeTemplateGeometry;
        aoeExcludeCasterId?: string;
        aoeDispositionFilter?: 'enemy' | 'ally' | 'ally_other' | 'any';
        carefulProtectedIds?: string[];
      },
      ack?: (res: { ok: boolean; batchId?: string; hiddenCaughtCount?: number; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || (!payload?.targetCombatantIds?.length && !payload?.aoeGeometry)) {
        ack?.({ ok: false, error: '请先锁定至少一个目标' });
        return;
      }
      const { room, session } = ctx;
      let effectiveSaveDc = Math.max(5, Math.min(35, Math.floor(payload.saveDc || 12)));
      let effectiveSourceName = payload.sourceName || session.nickname;
      if (session.role !== 'DM') {
        const ownedPc = room.combat.combatants.find(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (!ownedPc) {
          ack?.({ ok: false, error: '你尚未在先攻表中拥有己方角色，无法发起豁免结算' });
          return;
        }
        if (
          payload.aoeExcludeCasterId &&
          !canSessionControlCombatant(session, room, payload.aoeExcludeCasterId)
        ) {
          ack?.({ ok: false, error: '无权以他人角色身份发起范围豁免' });
          return;
        }
        effectiveSaveDc = Math.max(8, Math.min(30, effectiveSaveDc));
        effectiveSourceName = ownedPc.name || session.nickname;
        if ((payload.targetCombatantIds || []).length > 20) {
          payload.targetCombatantIds = payload.targetCombatantIds.slice(0, 20);
        }
      }
      const aoeMerged = collectAoeCombatantIds(
        room,
        payload.targetCombatantIds || [],
        payload.aoeGeometry,
        {
          excludeCasterId: payload.aoeExcludeCasterId,
          dispositionFilter: payload.aoeDispositionFilter,
        }
      );
      if (aoeMerged.targetIds.length === 0) {
        ack?.({ ok: false, error: '范围内未命中有效目标' });
        return;
      }
      if (aoeMerged.hiddenCaughtCount > 0) {
        appendLog(io, room, {
          id: `aoe-hid-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'dm',
          senderName: 'AoE 盲打补判',
          senderRole: 'DM',
          content: `🎯【${payload.effectName}】范围模板额外波及了 ${aoeMerged.hiddenCaughtCount} 名隐藏/隐形单位，已自动纳入豁免批次（对 PL 隐藏身份防剧透）。`,
        });
      }
      const batch = initiateSaveBatch(io, room, socket.id, {
        casterClientId: session.clientId,
        sourceName: effectiveSourceName,
        effectName: payload.effectName,
        targetCombatantIds: aoeMerged.targetIds,
        saveAbility: payload.saveAbility,
        saveDc: effectiveSaveDc,
        damageExpr: payload.damageExpr,
        damageType: payload.damageType,
        saveHalfOnSuccess: payload.saveHalfOnSuccess,
        applyConditionOnFail: payload.applyConditionOnFail,
        forcedMoveFt: payload.forcedMoveFt,
        reduceMaxHpOnFail: payload.reduceMaxHpOnFail,
        reduceMaxHpAmount: payload.reduceMaxHpAmount,
        contestedKind: payload.contestedKind,
        carefulProtectedIds: payload.carefulProtectedIds,
      });
      if (!batch) {
        ack?.({ ok: false, error: '未找到有效目标' });
        return;
      }
      ack?.({
        ok: true,
        batchId: batch.id,
        // Never leak hiddenCaughtCount to PL clients (prevents AoE hidden-enemy radar!)
        ...(session.role === 'DM' ? { hiddenCaughtCount: aoeMerged.hiddenCaughtCount } : {}),
      });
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
      // Anti-AC-oracle guard: PLs can only recheck an attack they genuinely rolled against this target within 45s (max 3 rechecks)!
      if (ctx.session.role !== 'DM') {
        const atkKey = `${ctx.room.roomCode}:${ctx.session.clientId}:${target.id}`;
        const rec = recentAttacksByClientTarget.get(atkKey);
        if (!rec || Date.now() - rec.at > 45_000 || rec.rechecks >= 3) {
          ack?.({ ok: false });
          return;
        }
        rec.rechecks += 1;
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
