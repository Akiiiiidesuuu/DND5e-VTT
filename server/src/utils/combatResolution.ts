import type { Server } from 'socket.io';
import {
  ABILITY_LIST,
  applyDamageModifiers5e,
  calcAbilityMod,
  computeConcentrationDc,
  computeHealthTier,
  findTokenForCombatant,
  HEALTH_TIER_META,
  INCAPACITATING_CONDITIONS,
  resolveMonsterStatBlock,
  rollDiceExpression,
  type AbilityKey,
  type AdvantageMode,
  type CheckRequestPayload,
  type Combatant,
  type ConditionTag,
  type ServerRoomState,
} from '@dnd-vtt/shared';
import { allChannel, appendLog, broadcastCombat, dmChannel } from '../sockets/helpers.js';

export interface UndoSnapshot {
  token: string;
  roomCode: string;
  logId: string;
  combatantId: string;
  combatantName: string;
  prevHp: number;
  prevTempHp: number;
  prevConditions: ConditionTag[];
  createdAt: number;
}

export interface SaveBatchTargetResult {
  combatantId: string;
  name: string;
  type: Combatant['type'];
  status: 'pending' | 'passed' | 'failed';
  rollTotal?: number;
  autoFailReason?: string;
}

export interface SaveBatchState {
  id: string;
  roomCode: string;
  casterSocketId: string;
  sourceName: string;
  effectName: string;
  saveAbility: AbilityKey;
  saveDc: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess: boolean;
  applyConditionOnFail?: ConditionTag;
  contestedKind?: 'grapple' | 'shove';
  resolved: boolean;
  targets: SaveBatchTargetResult[];
  createdAt: number;
}

const undoStore = new Map<string, UndoSnapshot>();
const saveBatchStore = new Map<string, SaveBatchState>();

function pruneStores(): void {
  if (undoStore.size > 100) {
    const oldest = Array.from(undoStore.keys()).slice(0, 30);
    oldest.forEach((k) => undoStore.delete(k));
  }
  if (saveBatchStore.size > 60) {
    const oldest = Array.from(saveBatchStore.keys()).slice(0, 20);
    oldest.forEach((k) => saveBatchStore.delete(k));
  }
}

export function getEffectiveAc(c: Combatant): number {
  return (c.ac ?? 10) + (c.tempAcBonus ?? 0);
}

/**
 * Forced movement (Thunderwave push, Shove knockback, Pushing Attack, Repelling Blast):
 * Pushes the target's Battle Map token away from the source by `pushFt` without consuming target movement!
 */
export function pushCombatantTokenAway(
  io: Server,
  room: ServerRoomState,
  sourceName: string,
  target: Combatant,
  pushFt: number,
  effectName: string
): boolean {
  if (pushFt <= 0) return false;
  const targetTok = findTokenForCombatant(target, room.battleMap.tokens);
  if (!targetTok) return false;

  const sourceCmb = room.combat.combatants.find((c) => c.name === sourceName);
  const sourceTok = sourceCmb
    ? findTokenForCombatant(sourceCmb, room.battleMap.tokens)
    : room.battleMap.tokens.find((t) => t.name === sourceName);

  const g = Math.max(16, room.battleMap.gridSize || 50);
  const pushPx = (pushFt / 5) * g;

  let ux = 1;
  let uy = 0;
  if (sourceTok && (targetTok.x !== sourceTok.x || targetTok.y !== sourceTok.y)) {
    const dx = targetTok.x - sourceTok.x;
    const dy = targetTok.y - sourceTok.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      ux = dx / len;
      uy = dy / len;
    }
  }

  const rawX = targetTok.x + ux * pushPx;
  const rawY = targetTok.y + uy * pushPx;
  const half = ((targetTok.sizeInCells || 1) * g) / 2;
  const snappedX = Math.max(half, Math.min(1600 - half, Math.round((rawX - half) / g) * g + half));
  const snappedY = Math.max(half, Math.min(1040 - half, Math.round((rawY - half) / g) * g + half));

  targetTok.x = Math.round(snappedX);
  targetTok.y = Math.round(snappedY);

  const targetChannel = targetTok.isHidden ? dmChannel(room.roomCode) : allChannel(room.roomCode);
  io.to(targetChannel).emit('token:moved', {
    tokenId: targetTok.id,
    x: targetTok.x,
    y: targetTok.y,
  });

  appendLog(io, room, {
    id: `push-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: Date.now(),
    kind: 'system',
    visibility: targetTok.isHidden ? 'dm' : 'public',
    senderName: '强制位移',
    senderRole: 'DM',
    content: `💨【${target.name}】受【${effectName}】冲击被击退 ${pushFt} 尺（不消耗自身移动力，不触发借机攻击）！`,
  });
  return true;
}

export function applyHpDeltaToCombatant(
  io: Server,
  room: ServerRoomState,
  target: Combatant,
  delta: number,
  reasonLabel: string,
  opts?: {
    damageType?: string;
    isCrit?: boolean;
    ignoreModifiers?: boolean;
  }
): { appliedDelta: number; undoToken?: string } {
  if (delta === 0) return { appliedDelta: 0 };

  const oldHp = target.hp ?? target.maxHp ?? 10;
  const maxHp = target.maxHp ?? oldHp;
  const oldTemp = target.tempHp ?? 0;
  const prevConditions = [...target.conditions];

  let effectiveDelta = delta;
  let modTag: 'resistant' | 'immune' | 'vulnerable' | undefined;
  let modNote: string | undefined;

  if (delta < 0 && !opts?.ignoreModifiers) {
    const mod = applyDamageModifiers5e(Math.abs(delta), opts?.damageType, target);
    effectiveDelta = -mod.finalDamage;
    modTag = mod.tag;
    modNote = mod.note;
  }

  let nextTemp = oldTemp;
  let nextHp = oldHp;

  const condSet = new Set<ConditionTag>(target.conditions);
  const wasConcentrating = condSet.has('专注');
  let hpBrokeConcentration = false;
  let zeroHpDeathSaveFails = 0;

  if (effectiveDelta < 0) {
    const dmgAmt = Math.abs(effectiveDelta);
    if (oldHp === 0 && target.type === 'pc' && dmgAmt > 0) {
      // 5e PHB p.197: Damage at 0 HP causes 1 Death Save failure (2 on Critical Hit!)
      zeroHpDeathSaveFails = opts?.isCrit ? 2 : 1;
    }

    let remaining = dmgAmt;
    if (nextTemp > 0) {
      const absorbed = Math.min(nextTemp, remaining);
      nextTemp -= absorbed;
      remaining -= absorbed;
    }
    nextHp = Math.max(0, oldHp - remaining);
    if (oldHp > 0 && nextHp === 0) {
      condSet.add('昏迷');
      condSet.add('倒地');
      if (condSet.delete('专注')) hpBrokeConcentration = true;
    }
  } else if (effectiveDelta > 0) {
    nextHp = Math.min(maxHp, oldHp + effectiveDelta);
    if (oldHp === 0 && nextHp > 0) {
      condSet.delete('昏迷');
    }
  }

  target.hp = nextHp;
  target.tempHp = nextTemp;
  target.conditions = Array.from(condSet);
  target.healthTier = computeHealthTier(nextHp, maxHp);

  broadcastCombat(io, room);

  // Sync updated HP & conditions directly back to owning PL's Character Sheet!
  if (target.type === 'pc' && target.ownerClientId) {
    const member = room.members[target.ownerClientId];
    if (member) {
      if (member.characterSummary) {
        member.characterSummary.hp = nextHp;
        member.characterSummary.tempHp = nextTemp;
        member.characterSummary.concentrating = condSet.has('专注');
        member.characterSummary.conditions = target.conditions;
      }
      if (member.socketId) {
        io.to(member.socketId).emit('character:hp-synced', {
          hp: nextHp,
          tempHp: nextTemp,
          conditions: target.conditions,
          delta: effectiveDelta,
          reason: reasonLabel,
        });
        if (zeroHpDeathSaveFails > 0) {
          io.to(member.socketId).emit('character:death-save-damage', {
            failuresToAdd: zeroHpDeathSaveFails,
            reason: reasonLabel,
          });
        }
      }
    }
  }

  // Create DM Undo snapshot
  const logId = `${effectiveDelta < 0 ? 'dmg' : 'heal'}-res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const undoToken = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  undoStore.set(undoToken, {
    token: undoToken,
    roomCode: room.roomCode,
    logId,
    combatantId: target.id,
    combatantName: target.name,
    prevHp: oldHp,
    prevTempHp: oldTemp,
    prevConditions,
    createdAt: Date.now(),
  });
  pruneStores();

  // Public spoiler-safe combat resolution log
  const tierLabel = HEALTH_TIER_META[target.healthTier]?.label || '健康';
  const statusText =
    target.type === 'monster'
      ? `（当前伤势：${tierLabel}）`
      : `（HP ${oldHp} → ${nextHp}/${maxHp}${nextTemp > 0 ? ` · 临时HP ${nextTemp}` : ''}）`;
  const modSuffix = modNote ? ` [${modNote}]` : '';

  if (delta < 0) {
    const dmgDisplay = Math.abs(effectiveDelta);
    appendLog(io, room, {
      id: logId,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '战斗自动结算',
      senderRole: 'DM',
      content:
        dmgDisplay === 0 && modTag === 'immune'
          ? `🛡️【${target.name}】免疫此次${reasonLabel}（伤害为 0）！${statusText}`
          : `⚔️【${target.name}】受到 ${dmgDisplay} 点${reasonLabel}${modSuffix}！${statusText}`,
      meta: {
        undoToken,
        damageModifierTag: modTag,
        targetCombatantId: target.id,
        targetName: target.name,
      },
    });

    // Check if a monster just died (HP dropped from >0 to 0) and if ALL monsters are now dead!
    if (target.type === 'monster' && oldHp > 0 && nextHp <= 0) {
      const monsters = room.combat.combatants.filter((x) => x.type === 'monster');
      if (monsters.length > 0 && monsters.every((m) => (m.hp ?? 0) <= 0)) {
        appendLog(io, room, {
          id: `all-dead-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战斗追踪器',
          senderRole: 'DM',
          content: '🎉 战场上所有敌对怪物已全部阵亡！DM 可点击「结束战斗」或「清理尸体」。',
        });
      }
    }
  } else {
    appendLog(io, room, {
      id: logId,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '治疗自动结算',
      senderRole: 'DM',
      content: `💚【${target.name}】恢复了 ${effectiveDelta} 点生命值（${reasonLabel}）！${statusText}`,
      meta: {
        undoToken,
        targetCombatantId: target.id,
        targetName: target.name,
      },
    });
  }

  if (zeroHpDeathSaveFails > 0) {
    appendLog(io, room, {
      id: `ds-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '5e 死亡豁免规则',
      senderRole: 'DM',
      content: `💀【${target.name}】在 0 HP 昏迷状态下受到${opts?.isCrit ? '重击' : ''}伤害，自动记入 ${zeroHpDeathSaveFails} 次死亡豁免失败！`,
    });
  }

  // Trigger Concentration check or break notice if target took damage while concentrating
  if (effectiveDelta < 0 && wasConcentrating) {
    if (hpBrokeConcentration) {
      appendLog(io, room, {
        id: `conc-zero-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '规则提醒',
        senderRole: 'DM',
        content: `【${target.name}】生命值归 0 陷入【昏迷】【倒地】，【专注】已自动中断！`,
      });
    } else if (nextHp > 0) {
      const dmg = Math.abs(effectiveDelta);
      const dc = computeConcentrationDc(dmg);
      io.to(allChannel(room.roomCode)).emit('concentration:prompt', {
        targetClientId: target.ownerClientId,
        combatantId: target.id,
        characterName: target.name,
        damage: dmg,
        dc,
      });
      appendLog(io, room, {
        id: `conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'concentration',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '规则提醒',
        senderRole: 'DM',
        title: `${target.name} 专注检定提醒`,
        content: `${target.name} 受到 ${dmg} 点伤害，必须通过体质豁免（DC ${dc}）以维持专注！`,
        meta: { concentrationDc: dc, targetClientId: target.ownerClientId },
      });
    }
  }

  return { appliedDelta: effectiveDelta, undoToken };
}

export function undoCombatEffect(
  io: Server,
  room: ServerRoomState,
  undoToken: string
): { ok: boolean; error?: string } {
  const snap = undoStore.get(undoToken);
  if (!snap || snap.roomCode !== room.roomCode) {
    return { ok: false, error: '该结算记录已过期或已撤销' };
  }
  const target = room.combat.combatants.find((c) => c.id === snap.combatantId);
  if (!target) {
    undoStore.delete(undoToken);
    return { ok: false, error: '目标单位已不在先攻列表中' };
  }

  target.hp = snap.prevHp;
  target.tempHp = snap.prevTempHp;
  target.conditions = [...snap.prevConditions];
  target.healthTier = computeHealthTier(target.hp, target.maxHp);
  undoStore.delete(undoToken);

  // Mark log entry as undone
  const entry = room.logs.find((l) => l.id === snap.logId);
  if (entry?.meta) {
    entry.meta.undone = true;
  }

  broadcastCombat(io, room);

  if (target.type === 'pc' && target.ownerClientId) {
    const member = room.members[target.ownerClientId];
    if (member) {
      if (member.characterSummary) {
        member.characterSummary.hp = target.hp;
        member.characterSummary.tempHp = target.tempHp;
        member.characterSummary.conditions = target.conditions;
        member.characterSummary.concentrating = target.conditions.includes('专注');
      }
      if (member.socketId) {
        io.to(member.socketId).emit('character:hp-synced', {
          hp: target.hp,
          tempHp: target.tempHp,
          conditions: target.conditions,
          delta: 0,
          reason: 'DM 撤销了上一条战斗结算',
        });
      }
    }
  }

  io.to(allChannel(room.roomCode)).emit('log:undone', { logId: snap.logId });
  appendLog(io, room, {
    id: `undo-log-${Date.now()}`,
    timestamp: Date.now(),
    kind: 'system',
    visibility: target.isHidden ? 'dm' : 'public',
    senderName: 'DM 撤销结算',
    senderRole: 'DM',
    content: `↩️ DM 已撤销对【${target.name}】的结算，生命值与状态已回滚！`,
  });

  return { ok: true };
}

function getMonsterSaveAdvantage(target: Combatant, saveAbility: AbilityKey): {
  autoFail?: string;
  adv: AdvantageMode;
} {
  const conds = new Set(target.conditions);
  if (
    (saveAbility === 'str' || saveAbility === 'dex') &&
    (conds.has('麻痹') || conds.has('昏迷') || conds.has('眩晕'))
  ) {
    const culprit = conds.has('麻痹') ? '麻痹' : conds.has('昏迷') ? '昏迷' : '眩晕';
    return { autoFail: `陷入【${culprit}】，力/敏豁免自动失败`, adv: 'normal' };
  }
  const hasAdv =
    (saveAbility === 'dex' && conds.has('回避')) ||
    (saveAbility === 'str' && conds.has('狂暴'));
  const hasDis = saveAbility === 'dex' && conds.has('束缚');
  if (hasAdv && !hasDis) return { adv: 'advantage' };
  if (hasDis && !hasAdv) return { adv: 'disadvantage' };
  return { adv: 'normal' };
}

function emitSaveBatchUpdate(io: Server, room: ServerRoomState, batch: SaveBatchState): void {
  const payload = {
    id: batch.id,
    sourceName: batch.sourceName,
    effectName: batch.effectName,
    saveAbility: batch.saveAbility,
    saveDc: batch.saveDc,
    damageExpr: batch.damageExpr,
    damageType: batch.damageType,
    saveHalfOnSuccess: batch.saveHalfOnSuccess,
    applyConditionOnFail: batch.applyConditionOnFail,
    contestedKind: batch.contestedKind,
    resolved: batch.resolved,
    targets: batch.targets,
  };
  io.to(batch.casterSocketId).emit('combat:save-batch-updated', payload);
  io.to(dmChannel(room.roomCode)).emit('combat:save-batch-updated', payload);
}

export function initiateSaveBatch(
  io: Server,
  room: ServerRoomState,
  casterSocketId: string,
  opts: {
    sourceName: string;
    effectName: string;
    targetCombatantIds: string[];
    saveAbility: AbilityKey;
    saveDc: number;
    damageExpr?: string;
    damageType?: string;
    saveHalfOnSuccess?: boolean;
    applyConditionOnFail?: ConditionTag;
    contestedKind?: 'grapple' | 'shove';
  }
): SaveBatchState | null {
  const targets = opts.targetCombatantIds
    .map((id) => room.combat.combatants.find((c) => c.id === id))
    .filter((c): c is Combatant => Boolean(c));

  if (targets.length === 0) return null;

  const batch: SaveBatchState = {
    id: `sbatch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    roomCode: room.roomCode,
    casterSocketId,
    sourceName: opts.sourceName,
    effectName: opts.effectName,
    saveAbility: opts.saveAbility,
    saveDc: opts.saveDc,
    damageExpr: opts.damageExpr,
    damageType: opts.damageType,
    saveHalfOnSuccess: Boolean(opts.saveHalfOnSuccess),
    applyConditionOnFail: opts.applyConditionOnFail,
    contestedKind: opts.contestedKind,
    resolved: false,
    targets: [],
    createdAt: Date.now(),
  };

  const abLabel = ABILITY_LIST.find((a) => a.key === opts.saveAbility)?.label || opts.saveAbility;

  for (const target of targets) {
    if (target.type === 'pc' && target.ownerClientId) {
      const member = room.members[target.ownerClientId];
      if (member?.socketId) {
        const isContested = Boolean(opts.contestedKind);
        const req: CheckRequestPayload = {
          id: `autosave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          requestedBy: opts.sourceName,
          targetClientIds: [target.ownerClientId],
          checkKind: isContested ? 'skill' : 'save',
          skillKey: isContested ? 'athletics' : undefined,
          abilityKey: isContested ? undefined : opts.saveAbility,
          label: isContested
            ? `对抗${opts.effectName}（运动/体操）`
            : `${abLabel}豁免（对抗${opts.effectName}）`,
          dc: opts.saveDc,
          hideDc: false,
          reason: isContested
            ? `${opts.sourceName} 对你发起【${opts.effectName}】，需对抗检定 DC ${opts.saveDc}`
            : `${opts.sourceName} 对你施放【${opts.effectName}】（${abLabel}豁免 DC ${opts.saveDc}${
                opts.damageExpr
                  ? ` · 失败受 ${opts.damageExpr} ${opts.damageType || ''}伤害${
                      opts.saveHalfOnSuccess ? '，成功减半' : ''
                    }`
                  : ''
              }）`,
          onFailCondition: opts.applyConditionOnFail,
          combatantId: target.id,
          saveBatchId: batch.id,
          damageType: opts.damageType,
          saveHalfOnSuccess: opts.saveHalfOnSuccess,
          effectName: opts.effectName,
          contestedSkillOptions: isContested ? ['athletics', 'acrobatics'] : undefined,
        };
        io.to(member.socketId).emit('check:requested', req);
        batch.targets.push({
          combatantId: target.id,
          name: target.name,
          type: target.type,
          status: 'pending',
        });
        appendLog(io, room, {
          id: `req-save-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '5e 豁免先行',
          senderRole: 'DM',
          content: `🎲 等待【${target.name}】进行 ${req.label}（DC ${opts.saveDc}）…`,
        });
        continue;
      }
    }

    // Monster / NPC (or offline PC): Server resolves Save / Contested Roll immediately!
    const sb = resolveMonsterStatBlock(target);
    let success = false;
    let rollTotal = 0;
    let autoFailReason: string | undefined;

    if (opts.contestedKind) {
      const ath =
        sb.skills?.find((s) => s.key === 'athletics')?.bonus ?? calcAbilityMod(sb.abilities.str);
      const acr =
        sb.skills?.find((s) => s.key === 'acrobatics')?.bonus ?? calcAbilityMod(sb.abilities.dex);
      const useAth = ath >= acr;
      const bonus = useAth ? ath : acr;
      const roll = rollDiceExpression(`1d20${bonus >= 0 ? `+${bonus}` : bonus}`);
      rollTotal = roll.total;
      success = roll.total >= opts.saveDc;
      appendLog(io, room, {
        id: `moncont-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: target.name,
        senderRole: 'DM',
        title: `${useAth ? '运动' : '体操'}对抗（抵抗${opts.effectName}）`,
        roll,
        meta: { dcTarget: opts.saveDc, dcSuccess: success },
      });
    } else {
      const saveCheck = getMonsterSaveAdvantage(target, opts.saveAbility);
      if (saveCheck.autoFail) {
        success = false;
        rollTotal = 0;
        autoFailReason = saveCheck.autoFail;
        appendLog(io, room, {
          id: `monautofail-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '5e 豁免结算',
          senderRole: 'DM',
          content: `❌【${target.name}】${saveCheck.autoFail}（对抗${opts.effectName}）！`,
        });
      } else {
        const saveBonus =
          sb.savingThrows?.[opts.saveAbility] ?? calcAbilityMod(sb.abilities[opts.saveAbility]);
        const roll = rollDiceExpression(
          `1d20${saveBonus >= 0 ? `+${saveBonus}` : saveBonus}`,
          saveCheck.adv
        );
        rollTotal = roll.total;
        success = roll.total >= opts.saveDc;
        appendLog(io, room, {
          id: `monsave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: target.name,
          senderRole: 'DM',
          title: `${abLabel}豁免（对抗${opts.effectName}）`,
          roll,
          meta: { dcTarget: opts.saveDc, dcSuccess: success },
        });
      }
    }

    batch.targets.push({
      combatantId: target.id,
      name: target.name,
      type: target.type,
      status: success ? 'passed' : 'failed',
      rollTotal,
      autoFailReason,
    });

    // Apply condition & forced push immediately on failure
    if (!success) {
      if (opts.applyConditionOnFail) {
        const condSet = new Set<ConditionTag>(target.conditions);
        condSet.add(opts.applyConditionOnFail);
        if (INCAPACITATING_CONDITIONS.includes(opts.applyConditionOnFail)) {
          condSet.delete('专注');
        }
        target.conditions = Array.from(condSet);
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `moncond-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '状态结算',
          senderRole: 'DM',
          content: `⚡【${target.name}】抵抗【${opts.effectName}】失败，陷入【${opts.applyConditionOnFail}】状态！`,
        });
      }
      if (/雷鸣波/.test(opts.effectName)) {
        pushCombatantTokenAway(io, room, opts.sourceName, target, 10, opts.effectName);
      } else if (/推击攻击/.test(opts.effectName)) {
        pushCombatantTokenAway(io, room, opts.sourceName, target, 15, opts.effectName);
      } else if (/击退/.test(opts.effectName)) {
        pushCombatantTokenAway(io, room, opts.sourceName, target, 5, opts.effectName);
      }
    }
  }

  // If no damage roll needed (save-only or contested), or all targets passed with no half-damage, mark resolved
  const allDone = batch.targets.every((t) => t.status !== 'pending');
  const anyAffectedByDamage =
    Boolean(batch.damageExpr) &&
    batch.targets.some((t) => t.status === 'failed' || (t.status === 'passed' && batch.saveHalfOnSuccess));
  if (!batch.damageExpr || (allDone && !anyAffectedByDamage)) {
    batch.resolved = true;
  }

  saveBatchStore.set(batch.id, batch);
  pruneStores();
  emitSaveBatchUpdate(io, room, batch);
  return batch;
}

export function recordPcSaveResultInBatch(
  io: Server,
  room: ServerRoomState,
  saveBatchId: string,
  combatantId: string | undefined,
  ownerClientId: string,
  success: boolean,
  rollTotal: number
): void {
  const batch = saveBatchStore.get(saveBatchId);
  if (!batch || batch.roomCode !== room.roomCode) return;

  const entry = batch.targets.find((t) => {
    if (combatantId && t.combatantId === combatantId) return true;
    const c = room.combat.combatants.find((x) => x.id === t.combatantId);
    return c?.ownerClientId === ownerClientId;
  });
  if (!entry) return;

  entry.status = success ? 'passed' : 'failed';
  entry.rollTotal = rollTotal;

  // Forced push for PC failing Thunderwave / Pushing Attack
  if (!success) {
    const pcTarget = room.combat.combatants.find((c) => c.id === entry.combatantId);
    if (pcTarget) {
      if (/雷鸣波/.test(batch.effectName)) {
        pushCombatantTokenAway(io, room, batch.sourceName, pcTarget, 10, batch.effectName);
      } else if (/推击攻击/.test(batch.effectName)) {
        pushCombatantTokenAway(io, room, batch.sourceName, pcTarget, 15, batch.effectName);
      } else if (/击退/.test(batch.effectName)) {
        pushCombatantTokenAway(io, room, batch.sourceName, pcTarget, 5, batch.effectName);
      }
    }
  }

  const allDone = batch.targets.every((t) => t.status !== 'pending');
  const anyAffectedByDamage =
    Boolean(batch.damageExpr) &&
    batch.targets.some((t) => t.status === 'failed' || (t.status === 'passed' && batch.saveHalfOnSuccess));
  if (!batch.damageExpr || (allDone && !anyAffectedByDamage)) {
    batch.resolved = true;
  }

  emitSaveBatchUpdate(io, room, batch);
}

export function applyDamageToSaveBatch(
  io: Server,
  room: ServerRoomState,
  saveBatchId: string,
  rawDamage: number,
  damageType?: string
): boolean {
  const batch = saveBatchStore.get(saveBatchId);
  if (!batch || batch.roomCode !== room.roomCode || batch.resolved) return false;

  for (const t of batch.targets) {
    if (t.status === 'pending') continue;
    const combatant = room.combat.combatants.find((c) => c.id === t.combatantId);
    if (!combatant) continue;

    const evasionApplies =
      Boolean(combatant.hasEvasion) && batch.saveAbility === 'dex' && batch.saveHalfOnSuccess;

    if (t.status === 'failed') {
      const dmg = evasionApplies ? Math.floor(rawDamage / 2) : rawDamage;
      if (dmg > 0) {
        applyHpDeltaToCombatant(
          io,
          room,
          combatant,
          -dmg,
          `${damageType || batch.damageType || ''}伤害（${batch.effectName}${evasionApplies ? '·反射闪避减半' : ''}）`,
          { damageType: damageType || batch.damageType }
        );
      }
    } else if (t.status === 'passed' && batch.saveHalfOnSuccess) {
      if (evasionApplies) {
        appendLog(io, room, {
          id: `evasion-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: combatant.isHidden ? 'dm' : 'public',
          senderName: '反射闪避',
          senderRole: 'DM',
          content: `💨【${combatant.name}】敏捷豁免成功并触发【反射闪避】，完全避开【${batch.effectName}】伤害（0 伤）！`,
        });
      } else {
        const half = Math.floor(rawDamage / 2);
        if (half > 0) {
          applyHpDeltaToCombatant(
            io,
            room,
            combatant,
            -half,
            `${damageType || batch.damageType || ''}伤害（${batch.effectName}·豁免减半）`,
            { damageType: damageType || batch.damageType }
          );
        }
      }
    }
  }

  batch.resolved = true;
  emitSaveBatchUpdate(io, room, batch);
  return true;
}

export function resolveTargetSavingThrow(
  io: Server,
  room: ServerRoomState,
  target: Combatant,
  opts: {
    sourceName: string;
    effectName: string;
    saveAbility: AbilityKey;
    saveDc: number;
    pendingDamage?: number;
    damageType?: string;
    saveHalfOnSuccess?: boolean;
    applyConditionOnFail?: ConditionTag;
  }
): void {
  const abLabel = ABILITY_LIST.find((a) => a.key === opts.saveAbility)?.label || opts.saveAbility;

  // If Target is a PC -> send an interactive auto-calculated Save Prompt straight to that PL!
  if (target.type === 'pc' && target.ownerClientId) {
    const member = room.members[target.ownerClientId];
    if (member?.socketId) {
      const req: CheckRequestPayload = {
        id: `autosave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        requestedBy: opts.sourceName,
        targetClientIds: [target.ownerClientId],
        checkKind: 'save',
        abilityKey: opts.saveAbility,
        label: `${abLabel}豁免（对抗${opts.effectName}）`,
        dc: opts.saveDc,
        hideDc: false,
        reason: `${opts.sourceName} 对你施放【${opts.effectName}】${
          opts.pendingDamage
            ? `（伤害 ${opts.pendingDamage} ${opts.damageType || ''}${opts.saveHalfOnSuccess ? '，豁免成功减半' : ''}）`
            : ''
        }`,
        onFailCondition: opts.applyConditionOnFail,
        combatantId: target.id,
        pendingDamage: opts.pendingDamage,
        damageType: opts.damageType,
        saveHalfOnSuccess: opts.saveHalfOnSuccess,
        effectName: opts.effectName,
      };
      io.to(member.socketId).emit('check:requested', req);
      appendLog(io, room, {
        id: `req-save-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '5e 自动豁免',
        senderRole: 'DM',
        content: `已向【${target.name}】发送 ${abLabel}豁免检定请求（DC ${opts.saveDc} · 对抗${opts.effectName}）！`,
      });
      return;
    }
  }

  // Target is a Monster / NPC -> Server automatically rolls Monster's Saving Throw!
  const sb = resolveMonsterStatBlock(target);
  const saveCheck = getMonsterSaveAdvantage(target, opts.saveAbility);
  let success = false;

  if (saveCheck.autoFail) {
    appendLog(io, room, {
      id: `monautofail-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '5e 豁免结算',
      senderRole: 'DM',
      content: `❌【${target.name}】${saveCheck.autoFail}（对抗${opts.effectName}）！`,
    });
  } else {
    const saveBonus =
      sb.savingThrows?.[opts.saveAbility] ?? calcAbilityMod(sb.abilities[opts.saveAbility]);
    const expr = `1d20${saveBonus >= 0 ? `+${saveBonus}` : saveBonus}`;
    const saveRoll = rollDiceExpression(expr, saveCheck.adv);
    success = saveRoll.total >= opts.saveDc;

    appendLog(io, room, {
      id: `monsave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      kind: 'roll',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: target.name,
      senderRole: 'DM',
      title: `${abLabel}豁免（对抗${opts.effectName}）`,
      roll: saveRoll,
      meta: {
        dcTarget: opts.saveDc,
        dcSuccess: success,
      },
    });
  }

  // Apply damage (full on fail, half on success if saveHalfOnSuccess; respects Rogue/Monk Evasion)
  if (opts.pendingDamage && opts.pendingDamage > 0) {
    const evasionApplies =
      Boolean(target.hasEvasion) && opts.saveAbility === 'dex' && Boolean(opts.saveHalfOnSuccess);

    if (success && evasionApplies) {
      appendLog(io, room, {
        id: `evasion-single-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '反射闪避',
        senderRole: 'DM',
        content: `💨【${target.name}】敏捷豁免成功并触发【反射闪避】，完全避开【${opts.effectName}】伤害（0 伤）！`,
      });
    } else {
      const finalDmg = success
        ? opts.saveHalfOnSuccess
          ? Math.floor(opts.pendingDamage / 2)
          : 0
        : evasionApplies
          ? Math.floor(opts.pendingDamage / 2)
          : opts.pendingDamage;
      if (finalDmg > 0) {
        applyHpDeltaToCombatant(
          io,
          room,
          target,
          -finalDmg,
          `${opts.damageType || ''}伤害（${opts.effectName}${
            success ? '·豁免减半' : evasionApplies ? '·反射闪避减半' : ''
          }）`,
          { damageType: opts.damageType }
        );
      }
    }
  }

  // Apply condition on fail
  if (!success && opts.applyConditionOnFail) {
    const condSet = new Set<ConditionTag>(target.conditions);
    condSet.add(opts.applyConditionOnFail);
    if (INCAPACITATING_CONDITIONS.includes(opts.applyConditionOnFail)) {
      condSet.delete('专注');
    }
    target.conditions = Array.from(condSet);
    broadcastCombat(io, room);
    appendLog(io, room, {
      id: `moncond-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '5e 状态结算',
      senderRole: 'DM',
      content: `⚡【${target.name}】豁免失败，自动陷入【${opts.applyConditionOnFail}】状态！`,
    });
  }
}
