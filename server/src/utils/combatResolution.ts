import type { Server } from 'socket.io';
import {
  ABILITY_LIST,
  applyDamageModifiers5e,
  buildInjuryNarrative,
  calcAbilityMod,
  calcTokenDistanceFt,
  canCreatureSeeTarget5e,
  computeBlessBaneRollModifier5e,
  computeConcentrationDc,
  computeCoverBonus5e,
  computeHealthTier,
  evaluateCustomBuffModifiers5e,
  findCombatantForToken,
  findTokenForCombatant,
  getEffectiveFaction,
  getExhaustionEffects5e,
  getCharacterFeatsAndInvocations5e,
  getRacialPassives5e,
  getRacialResistances5e,
  HEALTH_TIER_META,
  INCAPACITATING_CONDITIONS,
  isAttackMagicalOrSilvered5e,
  isCombatantDead,
  isCombatantHostileToParty,
  isTargetAllyOf,
  isTokenInsideAoeTemplate,
  isTokenInsideHazardZone5e,
  resolveMonsterStatBlock,
  rollDiceExpression,
  tryRollDiceExpression,
  snapTokenCoordToGrid5e,
  type AbilityKey,
  type AdvantageMode,
  type AoeTemplateGeometry,
  type CheckRequestPayload,
  type Combatant,
  type ConditionTag,
  type DeathSavesState,
  type ReactionSpellKind,
  type ReactionSpellWindow,
  type ServerRoomState,
  type WildShapeFormState,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
  clearConcentrationLinks,
  dmChannel,
  emitNeutralProvocation,
  plChannel,
  recordSessionStat,
  getNearbyPaladinAura,
  releaseOutOfReachGrapples,
  syncMemberFromCombatant,
} from '../sockets/helpers.js';
import { isTokenVisibleToPl, sanitizeTokenForPl } from './sanitizer.js';

export interface UndoSnapshot {
  token: string;
  roomCode: string;
  logId: string;
  combatantId: string;
  combatantName: string;
  prevHp: number;
  prevMaxHp: number;
  prevTempHp: number;
  prevConditions: ConditionTag[];
  prevDeathSaves?: DeathSavesState;
  prevWildShapeForm?: WildShapeFormState | null;
  prevMaxMovement?: number;
  prevTokenSize?: number;
  prevArmorOfAgathys?: Combatant['armorOfAgathys'];
  prevWakeOnDamage?: boolean;
  prevRegenSuppressed?: boolean;
  prevWaterElementalFrozen?: boolean;
  prevRelentlessRageDc?: number;
  prevConcentrationLinks?: Combatant['concentrationLinks'];
  createdAt: number;
}

export interface SaveBatchTargetResult {
  combatantId: string;
  name: string;
  type: Combatant['type'];
  status: 'pending' | 'passed' | 'failed';
  rollTotal?: number;
  autoFailReason?: string;
  legendaryUsed?: boolean;
  magicResistanceAdv?: boolean;
  /** Rollback metadata so Boss Legendary Resistance cleanly undoes immediate failure side-effects */
  rollback?: {
    appliedSlow?: boolean;
    appliedBanish?: boolean;
    appliedPolymorph?: boolean;
    appliedGrapple?: boolean;
    reducedMaxHp?: number;
    appliedExtraConditions?: ConditionTag[];
    prevTokenPos?: { x: number; y: number };
  };
}

export interface SaveBatchState {
  id: string;
  roomCode: string;
  casterSocketId: string;
  casterClientId?: string;
  sourceName: string;
  effectName: string;
  saveAbility: AbilityKey;
  saveDc: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess: boolean;
  applyConditionOnFail?: ConditionTag;
  forcedMoveFt?: number;
  reduceMaxHpOnFail?: boolean;
  reduceMaxHpAmount?: number;
  contestedKind?: 'grapple' | 'shove';
  carefulProtectedIds?: string[];
  resolved: boolean;
  targets: SaveBatchTargetResult[];
  createdAt: number;
}

const undoStore = new Map<string, UndoSnapshot>();
const saveBatchStore = new Map<string, SaveBatchState>();
const recentHitDamageUndo = new Map<
  string,
  { undoToken: string; damage: number; createdAt: number }
>();

export function rollbackRecentDamageForShield(
  io: Server,
  room: ServerRoomState,
  combatantId: string
): { rolledBack: boolean; refundedDamage: number } {
  const key = `${room.roomCode}:${combatantId}`;
  const rec = recentHitDamageUndo.get(key);
  if (!rec) return { rolledBack: false, refundedDamage: 0 };
  recentHitDamageUndo.delete(key);
  // Only auto-rollback damage applied within the last 20 seconds (same attack!)
  if (Date.now() - rec.createdAt > 20000) {
    return { rolledBack: false, refundedDamage: 0 };
  }
  const res = undoCombatEffect(io, room, rec.undoToken, {
    silentLog: true,
    reason: '护盾术弹开攻击，自动退回刚才的伤害',
  });
  return { rolledBack: res.ok, refundedDamage: res.ok ? rec.damage : 0 };
}

function pruneStores(): void {
  if (undoStore.size > 100) {
    const oldest = Array.from(undoStore.keys()).slice(0, 30);
    oldest.forEach((k) => undoStore.delete(k));
  }
  if (recentHitDamageUndo.size > 60) {
    const now = Date.now();
    for (const [k, rec] of recentHitDamageUndo.entries()) {
      if (now - rec.createdAt > 60_000) recentHitDamageUndo.delete(k);
    }
    if (recentHitDamageUndo.size > 100) {
      Array.from(recentHitDamageUndo.keys())
        .slice(0, 30)
        .forEach((k) => recentHitDamageUndo.delete(k));
    }
  }
  if (saveBatchStore.size > 60) {
    const oldest = Array.from(saveBatchStore.keys()).slice(0, 20);
    oldest.forEach((k) => saveBatchStore.delete(k));
  }
  if (recentHitDamageUndo.size > 80) {
    const cutoff = Date.now() - 5 * 60 * 1000;
    for (const [k, v] of recentHitDamageUndo.entries()) {
      if (v.createdAt < cutoff || recentHitDamageUndo.size > 80) {
        recentHitDamageUndo.delete(k);
      }
    }
  }
}

export function getEffectiveAc(c: Combatant, opts?: { ignoreCover?: boolean }): number {
  const baseAc = c.wildShapeForm ? c.wildShapeForm.ac : (c.ac ?? 10);
  const buffAc = evaluateCustomBuffModifiers5e(c.customBuffs).acBonus;
  const hasteAc = c.hasteActive && !(c.customBuffs || []).some((b) => /加速术/.test(b.name)) ? 2 : 0;
  const slowPenalty = c.slowedActive && !(c.customBuffs || []).some((b) => /缓慢术/.test(b.name)) ? -2 : 0;
  const coverBonus = opts?.ignoreCover ? 0 : computeCoverBonus5e(c.cover);
  return baseAc + (c.tempAcBonus ?? 0) + buffAc + hasteAc + slowPenalty + coverBonus;
}

/** Checks creature conditionImmunities before automatically applying a condition. */
export function isCombatantImmuneToCondition(target: Combatant, cond: string): boolean {
  const imm = new Set<string>([
    ...(target.conditionImmunities || []),
    ...(target.statBlock?.conditionImmunities || []),
  ]);
  return imm.has(cond);
}

/** Releases anyone currently grappled by `grappler` when grappler dies or becomes incapacitated (5e PHB p.290). */
export function releaseGrapplesHeldBy(
  io: Server,
  room: ServerRoomState,
  grappler: Combatant
): void {
  const released: string[] = [];
  for (const other of room.combat.combatants) {
    if (other.grappledBy?.combatantId === grappler.id) {
      other.grappledBy = undefined;
      if (other.conditions.includes('被擒抱')) {
        other.conditions = other.conditions.filter((c) => c !== '被擒抱');
        if (other.type === 'pc' && other.ownerClientId) {
          syncMemberFromCombatant(io, room, other);
          const member = room.members[other.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:condition-delta', {
              add: [],
              remove: ['被擒抱'],
              conditions: other.conditions,
            });
          }
        }
      }
      released.push(other.name);
    }
  }
  if (released.length > 0) {
    broadcastCombat(io, room);
    appendLog(io, room, {
      id: `grapple-rel-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '状态结算',
      senderRole: 'DM',
      content: `🔓【${grappler.name}】失能或倒下，被其擒抱的【${released.join('、')}】已自动挣脱【被擒抱】状态！`,
    });
  }
}

export function applyConditionRespectingImmunity(
  io: Server,
  room: ServerRoomState,
  target: Combatant,
  cond: ConditionTag,
  effectName: string,
  sourceCombatant?: Combatant
): boolean {
  // V25: Paladin Lv.10 Aura of Courage (10ft/30ft immune to Frightened!)
  if (cond === '恐慌') {
    const aura = getNearbyPaladinAura(room, target);
    if (aura.courageImmuneFear) {
      appendLog(io, room, {
        id: `courage-imm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '勇气灵光',
        senderRole: 'DM',
        content: `🛡️【${target.name}】沐浴在【${aura.sourceName || '圣武士'}】的【勇气灵光】中，免疫【恐慌】状态（抵消了【${effectName}】）！`,
      });
      return false;
    }
  }
  // V25: Monk Lv.10 Purity of Body (immune to Poisoned!)
  if (cond === '中毒' && target.type === 'pc' && target.ownerClientId) {
    const sheet = room.members[target.ownerClientId]?.characterSheet;
    if (sheet && /武僧|monk/i.test(sheet.className || '') && sheet.level >= 10) {
      appendLog(io, room, {
        id: `monk-pure-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '纯洁之躯',
        senderRole: 'DM',
        content: `🥋【${target.name}】触发武僧 10 级【纯洁之躯】，免疫【中毒】状态！`,
      });
      return false;
    }
  }
  if (isCombatantImmuneToCondition(target, cond)) {
    appendLog(io, room, {
      id: `cond-imm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '状态免疫',
      senderRole: 'DM',
      content: `🛡️【${target.name}】免疫【${cond}】状态，自动抵消了【${effectName}】的异常效果！`,
    });
    return false;
  }

  const condSet = new Set<ConditionTag>(target.conditions);
  condSet.add(cond);
  if (cond === '妖火') {
    condSet.delete('隐形');
    target.invisibilityKind = undefined;
  }
  if (cond === '恐慌' && sourceCombatant) {
    target.frightenedBy = { combatantId: sourceCombatant.id, name: sourceCombatant.name };
  }
  if (cond === '魅惑' && sourceCombatant) {
    target.charmedBy = { combatantId: sourceCombatant.id, name: sourceCombatant.name };
  }
  const brokeConc = INCAPACITATING_CONDITIONS.includes(cond) && condSet.delete('专注');
  target.conditions = Array.from(condSet);
  if ((cond === '被擒抱' || cond === '束缚') && !target.grappledBy) {
    const dcMatch = /DC\s*(\d+)/i.exec(effectName);
    target.grappledBy = {
      name: effectName,
      escapeDc: dcMatch ? parseInt(dcMatch[1], 10) : 13,
    };
  }
  broadcastCombat(io, room);

  if (INCAPACITATING_CONDITIONS.includes(cond)) {
    releaseGrapplesHeldBy(io, room, target);
  }
  if (brokeConc) {
    clearConcentrationLinks(io, room, target, `陷入【${cond}】专注中断`);
  }

  if (target.type === 'pc' && target.ownerClientId) {
    syncMemberFromCombatant(io, room, target);
    const member = room.members[target.ownerClientId];
    if (member?.socketId) {
      io.to(member.socketId).emit('character:condition-delta', {
        add: [cond],
        remove: INCAPACITATING_CONDITIONS.includes(cond) ? ['专注'] : [],
        conditions: target.conditions,
      });
    }
  }
  return true;
}

/**
 * Bidirectional Forced Movement:
 * - pushFt > 0: pushes target AWAY from source (Thunderwave 10ft, Air Elemental Whirlwind 20ft, Pushing Attack 15ft)
 * - pushFt < 0: pulls target TOWARD source (Balor Flame Whip -25ft), stopping adjacent (5ft) so tokens never overlap!
 */
export function pushCombatantTokenAway(
  io: Server,
  room: ServerRoomState,
  sourceName: string,
  target: Combatant,
  pushFt: number,
  effectName: string
): boolean {
  if (!pushFt || pushFt === 0) return false;
  const targetTok = findTokenForCombatant(target, room.battleMap.tokens);
  if (!targetTok) return false;

  const sourceCmb = room.combat.combatants.find((c) => c.name === sourceName);
  const sourceTok = sourceCmb
    ? findTokenForCombatant(sourceCmb, room.battleMap.tokens)
    : room.battleMap.tokens.find((t) => t.name === sourceName);

  const g = Math.max(16, room.battleMap.gridSize || 50);
  const isPull = pushFt < 0;
  let effectiveDistFt = Math.abs(pushFt);

  let ux = 1;
  let uy = 0;
  if (sourceTok && (targetTok.x !== sourceTok.x || targetTok.y !== sourceTok.y)) {
    const dx = targetTok.x - sourceTok.x;
    const dy = targetTok.y - sourceTok.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      ux = isPull ? -dx / len : dx / len;
      uy = isPull ? -dy / len : dy / len;
    }
    if (isPull) {
      const curFt = calcTokenDistanceFt(sourceTok, targetTok, g);
      const maxPullFt = Math.max(0, curFt - 5);
      effectiveDistFt = Math.min(effectiveDistFt, maxPullFt);
      if (effectiveDistFt <= 0) return false;
    }
  } else if (isPull) {
    return false;
  }

  const movePx = (effectiveDistFt / 5) * g;
  const rawX = targetTok.x + ux * movePx;
  const rawY = targetTok.y + uy * movePx;
  const half = ((targetTok.sizeInCells || 1) * g) / 2;
  const snappedX = Math.max(half, Math.min(1600 - half, Math.round((rawX - half) / g) * g + half));
  const snappedY = Math.max(half, Math.min(1040 - half, Math.round((rawY - half) / g) * g + half));

  const wasVisibleToPl = isTokenVisibleToPl(targetTok, room.battleMap);
  targetTok.x = Math.round(snappedX);
  targetTok.y = Math.round(snappedY);
  const nowVisibleToPl = isTokenVisibleToPl(targetTok, room.battleMap);

  // V28: Mounted Combat (PHB p.198) — forced movement on a mounted rider forces a DC 10 DEX save or dismounts!
  if (targetTok.mountedOnTokenId) {
    targetTok.mountedOnTokenId = undefined;
    broadcastMap(io, room);
    appendLog(io, room, {
      id: `mount-push-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: targetTok.isHidden || (!wasVisibleToPl && !nowVisibleToPl) ? 'dm' : 'public',
      senderName: '骑乘坠马',
      senderRole: 'DM',
      content: `🐴【${target.name}】在骑乘状态遭到【${effectName}】强制位移，已自动下马（5e PHB p.198：需过 DC 10 敏捷豁免，失败将倒地）！`,
    });
  }

  io.to(dmChannel(room.roomCode)).emit('token:moved', {
    tokenId: targetTok.id,
    x: targetTok.x,
    y: targetTok.y,
  });
  if (wasVisibleToPl && nowVisibleToPl) {
    io.to(plChannel(room.roomCode)).emit('token:moved', {
      tokenId: targetTok.id,
      x: targetTok.x,
      y: targetTok.y,
    });
  } else if (!wasVisibleToPl && nowVisibleToPl) {
    io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(targetTok) });
  } else if (wasVisibleToPl && !nowVisibleToPl) {
    io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: targetTok.id });
  }

  appendLog(io, room, {
    id: `push-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: Date.now(),
    kind: 'system',
    visibility: targetTok.isHidden || (!wasVisibleToPl && !nowVisibleToPl) ? 'dm' : 'public',
    senderName: '强制位移',
    senderRole: 'DM',
    content: isPull
      ? `🪝【${target.name}】受【${effectName}】牵引被拉近 ${effectiveDistFt} 尺（不消耗自身移动力，不触发借机攻击）！`
      : `💨【${target.name}】受【${effectName}】冲击被击退 ${effectiveDistFt} 尺（不消耗自身移动力，不触发借机攻击）！`,
  });
  releaseOutOfReachGrapples(io, room, target.id);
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
    lifestealActorId?: string;
    reduceMaxHp?: boolean;
    isMagicalOrSilvered?: boolean;
    isWeaponDamage?: boolean;
    attackIsRanged?: boolean;
    attackIsMelee?: boolean;
    attackerCombatantId?: string;
    attackerName?: string;
    isRevive?: boolean;
    nonLethal?: boolean;
  }
): { appliedDelta: number; undoToken?: string } {
  if (delta === 0) return { appliedDelta: 0 };

  const oldHp = target.hp ?? target.maxHp ?? 10;
  const maxHp = target.maxHp ?? oldHp;
  const oldTemp = target.tempHp ?? 0;
  const prevConditions = [...target.conditions];
  const prevDeathSaves = target.deathSaves ? { ...target.deathSaves } : undefined;
  const prevWildShapeForm = target.wildShapeForm ? { ...target.wildShapeForm } : null;
  const prevMaxMovement = target.turnEconomy?.maxMovement;
  const prevTok = findTokenForCombatant(target, room.battleMap.tokens);
  const prevTokenSize = prevTok?.sizeInCells;
  const prevArmorOfAgathys = target.armorOfAgathys ? { ...target.armorOfAgathys } : undefined;
  const prevWakeOnDamage = target.wakeOnDamage;
  const prevRegenSuppressed = target.regenSuppressed;
  const prevWaterElementalFrozen = target.waterElementalFrozen;
  const prevRelentlessRageDc = target.relentlessRageDc;
  const prevConcentrationLinks = target.concentrationLinks
    ? target.concentrationLinks.map((l) => ({ ...l }))
    : undefined;

  let effectiveDelta = delta;
  let modTag: 'resistant' | 'immune' | 'vulnerable' | 'absorb' | undefined;
  let modNote: string | undefined;

  if (delta < 0 && !opts?.ignoreModifiers) {
    const isMagOrSilv =
      opts?.isMagicalOrSilvered ?? isAttackMagicalOrSilvered5e(reasonLabel, opts?.damageType);
    // V23+V24+V26.1: Merge PC racial resistances & Bear Totem Rage ONLY when NOT transformed in Wild Shape / Polymorph (PHB p.266)!
    const isTransformed = Boolean(target.wildShapeForm);
    const ownerMember =
      target.type === 'pc' && target.ownerClientId ? room.members[target.ownerClientId] : undefined;
    const racialRes =
      !isTransformed && ownerMember
        ? getRacialResistances5e(
            ownerMember.characterSheet?.race || ownerMember.characterSummary?.race,
            ownerMember.characterSheet?.featuresAndNotes
          )
        : [];
    const bearTotemRage =
      Boolean(target.bearTotemRage) ||
      Boolean(
        ownerMember?.characterSheet &&
          getCharacterFeatsAndInvocations5e(ownerMember.characterSheet).bearTotem
      );
    const underwaterFireRes = room.houseRules?.underwaterCombat ? ['火焰'] : [];
    const effectiveTarget = isTransformed
      ? {
          ...target,
          hasHeavyArmorMaster: false,
          resistances: [...underwaterFireRes],
          immunities: [],
          vulnerabilities: [],
          bearTotemRage,
        }
      : racialRes.length > 0 || bearTotemRage || underwaterFireRes.length > 0
        ? {
            ...target,
            bearTotemRage,
            resistances: Array.from(
              new Set([...(target.resistances || []), ...racialRes, ...underwaterFireRes])
            ),
          }
        : target;
    const mod = applyDamageModifiers5e(Math.abs(delta), opts?.damageType, effectiveTarget, {
      isMagicalOrSilvered: isMagOrSilv,
      isWeaponDamage: opts?.isWeaponDamage,
    });
    if (mod.absorbedHeal && mod.absorbedHeal > 0) {
      effectiveDelta = mod.absorbedHeal;
      modTag = 'absorb';
      modNote = mod.note;
    } else {
      effectiveDelta = -mod.finalDamage;
      modTag = mod.tag;
      modNote = mod.note;
    }
  }

  let nextTemp = oldTemp;
  let nextHp = oldHp;
  let nextMaxHp = maxHp;

  const condSet = new Set<ConditionTag>(target.conditions);
  const wasConcentrating = condSet.has('专注');
  let hpBrokeConcentration = false;
  let zeroHpDeathSaveFails = 0;
  let undeadFortitudeLog: string | null = null;
  let regenSuppressedNote = '';
  let maxHpReducedNote = '';

  let massiveDamageKill = false;
  let relentlessEnduranceTriggered = false;
  let totalDamageTakenForConc = 0;
  let wokeFromSleepOrHypnotic = false;
  let agathysRecoilDmg = 0;
  let fireFormRecoil = false;
  let mimicAdhesiveTriggered = false;
  let waterElementalFrozenNote = '';
  const prevTier = target.healthTier;

  if (effectiveDelta < 0) {
    let dmgAmt = Math.abs(effectiveDelta);
    totalDamageTakenForConc = dmgAmt;

    // V24: Armor of Agathys — if melee hit lands while Temp HP > 0, recoil Cold damage to attacker!
    if (opts?.attackIsMelee && target.armorOfAgathys && oldTemp > 0 && dmgAmt > 0) {
      agathysRecoilDmg = target.armorOfAgathys.coldDamage;
    }

    // V28: Fire Elemental Fire Form (火焰形态): melee attacker within 5ft takes 1d10 Fire recoil!
    if (
      opts?.attackIsMelee &&
      opts?.attackerCombatantId &&
      dmgAmt > 0 &&
      target.statBlock?.traits?.some((t) => /火焰形态|Fire Form/i.test(t.name))
    ) {
      fireFormRecoil = true;
    }

    // V28: Mimic Adhesive (强力黏着): melee attacker is automatically grappled (DC 13)!
    if (
      opts?.attackIsMelee &&
      opts?.attackerCombatantId &&
      dmgAmt > 0 &&
      target.statBlock?.traits?.some((t) => /强力黏着|Adhesive/i.test(t.name))
    ) {
      mimicAdhesiveTriggered = true;
    }

    // V28: Water Elemental Freeze (遇冷冻结): Cold damage reduces speed by 20ft until end of next turn!
    if (
      dmgAmt > 0 &&
      /寒冷|冷冻|cold/i.test(opts?.damageType || '') &&
      target.statBlock?.traits?.some((t) => /遇冷冻结|Freeze/i.test(t.name))
    ) {
      target.waterElementalFrozen = true;
      if (target.turnEconomy) {
        target.turnEconomy.movementRemaining = Math.max(0, target.turnEconomy.movementRemaining - 20);
      }
      waterElementalFrozenNote = `❄️【${target.name}】触发【遇冷冻结】：身躯局部结冰，移动速度降低 20 尺直至其下回合结束！`;
    }

    // V24: Wake-on-Damage (Sleep / Hypnotic Pattern): taking any damage immediately wakes/frees the target!
    if (target.wakeOnDamage && dmgAmt > 0 && (condSet.has('昏迷') || condSet.has('魅惑'))) {
      condSet.delete('昏迷');
      condSet.delete('魅惑');
      target.wakeOnDamage = false;
      wokeFromSleepOrHypnotic = true;
    }

    // 5e PHB p.67 Druid Wild Shape Beast HP Pool & Overflow Damage Carryover!
    if (target.wildShapeForm && dmgAmt > 0) {
      const ws = target.wildShapeForm;
      const wsBefore = ws.hp;
      const wsAbsorbed = Math.min(wsBefore, dmgAmt);
      ws.hp = Math.max(0, wsBefore - wsAbsorbed);
      const overflow = dmgAmt - wsAbsorbed;

      const ownerMember = target.ownerClientId ? room.members[target.ownerClientId] : undefined;

      if (ws.hp > 0) {
        // Beast form absorbed all damage! Druid's real HP is untouched (Concentration check STILL applies if concentrating!).
        const wsLogId = `ws-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const wsUndoToken = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        undoStore.set(wsUndoToken, {
          token: wsUndoToken,
          roomCode: room.roomCode,
          logId: wsLogId,
          combatantId: target.id,
          combatantName: target.name,
          prevHp: oldHp,
          prevMaxHp: maxHp,
          prevTempHp: oldTemp,
          prevConditions,
          prevWildShapeForm,
          createdAt: Date.now(),
        });
        recentHitDamageUndo.set(`${room.roomCode}:${target.id}`, {
          undoToken: wsUndoToken,
          damage: dmgAmt,
          createdAt: Date.now(),
        });
        pruneStores();

        broadcastCombat(io, room);
        syncMemberFromCombatant(io, room, target);
        if (ownerMember?.socketId) {
          io.to(ownerMember.socketId).emit('character:wild-shape-updated', { form: ws });
        }
        appendLog(io, room, {
          id: wsLogId,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '荒野形态承伤',
          senderRole: 'DM',
          content: `🐾【${target.name}（${ws.name}形态）】承受 ${dmgAmt} 点${opts?.damageType || ''}伤害：野兽 HP ${wsBefore} → ${ws.hp}/${ws.maxHp}（本体 HP 未受损）！`,
          meta: { undoToken: wsUndoToken, targetCombatantId: target.id, targetName: target.name },
        });
        if (wasConcentrating) {
          const dc = computeConcentrationDc(dmgAmt);
          const promptPayload = {
            targetClientId: target.ownerClientId,
            combatantId: target.id,
            characterName: target.name,
            damage: dmgAmt,
            dc,
          };
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('concentration:prompt', promptPayload);
          }
          appendLog(io, room, {
            id: `conc-ws-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'concentration',
            visibility: 'public',
            senderName: '规则提醒',
            senderRole: 'DM',
            title: `${target.name} 专注检定提醒`,
            content: `${target.name}（${ws.name}形态）受到 ${dmgAmt} 点伤害，必须通过体质豁免（DC ${dc}）以维持专注！`,
            meta: { concentrationDc: dc, targetClientId: target.ownerClientId },
          });
        }
        return { appliedDelta: -dmgAmt, undoToken: wsUndoToken };
      }

      // Beast HP reached 0 -> Revert to Druid form, restore base speed & 1x1 token, & carry over overflow damage ONLY to real HP!
      const revertedBeastName = ws.name;
      target.wildShapeForm = null;
      const baseSpeed = ownerMember?.characterSummary?.speed || 30;
      if (target.turnEconomy) {
        target.turnEconomy.maxMovement = baseSpeed;
        target.turnEconomy.movementRemaining = Math.min(target.turnEconomy.movementRemaining, baseSpeed);
      }
      const pcTok = findTokenForCombatant(target, room.battleMap.tokens);
      if (pcTok && pcTok.sizeInCells !== 1) {
        pcTok.sizeInCells = 1;
        const g = Math.max(16, room.battleMap.gridSize || 64);
        pcTok.x = snapTokenCoordToGrid5e(pcTok.x, 1, g);
        pcTok.y = snapTokenCoordToGrid5e(pcTok.y, 1, g);
        broadcastMap(io, room);
      }
      if (ownerMember?.socketId) {
        io.to(ownerMember.socketId).emit('character:wild-shape-updated', { form: null });
      }
      const revLogId = `ws-rev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const revUndoToken =
        overflow <= 0 ? `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : undefined;
      if (revUndoToken) {
        undoStore.set(revUndoToken, {
          token: revUndoToken,
          roomCode: room.roomCode,
          logId: revLogId,
          combatantId: target.id,
          combatantName: target.name,
          prevHp: oldHp,
          prevMaxHp: maxHp,
          prevTempHp: oldTemp,
          prevConditions,
          prevDeathSaves,
          prevWildShapeForm,
          prevMaxMovement,
          prevTokenSize,
          createdAt: Date.now(),
        });
        recentHitDamageUndo.set(`${room.roomCode}:${target.id}`, {
          undoToken: revUndoToken,
          damage: dmgAmt,
          createdAt: Date.now(),
        });
        pruneStores();
      }
      appendLog(io, room, {
        id: revLogId,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '荒野形态解除',
        senderRole: 'DM',
        content:
          overflow > 0
            ? `💥【${target.name}】的【${revertedBeastName}】形态生命值归 0 强制恢复人形！溢出 ${overflow} 点伤害转移至德鲁伊本体！`
            : `🐾【${target.name}】的【${revertedBeastName}】形态生命值归 0，自动恢复人形（无溢出伤害，本体保留 ${oldHp}/${maxHp} HP）！`,
        meta: revUndoToken ? { undoToken: revUndoToken, targetCombatantId: target.id, targetName: target.name } : undefined,
      });
      if (overflow <= 0) {
        broadcastCombat(io, room);
        syncMemberFromCombatant(io, room, target);
        if (wasConcentrating) {
          const dc = computeConcentrationDc(dmgAmt);
          if (ownerMember?.socketId) {
            io.to(ownerMember.socketId).emit('concentration:prompt', {
              targetClientId: target.ownerClientId,
              combatantId: target.id,
              characterName: target.name,
              damage: dmgAmt,
              dc,
            });
          }
        }
        return { appliedDelta: -dmgAmt, undoToken: revUndoToken };
      }
      dmgAmt = overflow;
      effectiveDelta = -overflow;
    }

    const regen = target.statBlock?.regeneration;
    if (regen && dmgAmt > 0 && opts?.damageType) {
      const matchedSup = regen.suppressedBy.find(
        (s) => opts.damageType?.includes(s) || s.includes(opts.damageType!)
      );
      if (matchedSup) {
        target.regenSuppressed = true;
        regenSuppressedNote = ` · 🔥再生被${matchedSup}抑制`;
      }
    }

    let remaining = dmgAmt;
    if (nextTemp > 0) {
      const absorbed = Math.min(nextTemp, remaining);
      nextTemp -= absorbed;
      remaining -= absorbed;
    }
    if (target.type === 'pc' && maxHp > 0 && remaining - oldHp >= maxHp && (target.deathSaves?.failures ?? 0) < 3) {
      massiveDamageKill = true;
      target.deathSaves = { successes: 0, failures: 3, stable: false };
    } else if (oldHp === 0 && target.type === 'pc' && remaining > 0) {
      zeroHpDeathSaveFails = opts?.isCrit ? 2 : 1;
      const prevDs = target.deathSaves || { successes: 0, failures: 0, stable: false };
      target.deathSaves = {
        ...prevDs,
        failures: Math.min(3, prevDs.failures + zeroHpDeathSaveFails),
        stable: false,
      };
    }
    nextHp = Math.max(0, oldHp - remaining);

    // 5e Racial Passive: Half-Orc Relentless Endurance (1/long rest: drop to 1 HP instead of 0 HP, if not massive damage!)
    if (target.type === 'pc' && oldHp > 0 && nextHp === 0 && !massiveDamageKill && target.ownerClientId) {
      const pcMember = room.members[target.ownerClientId];
      const pcSummary = pcMember?.characterSummary;
      if (
        pcSummary &&
        getRacialPassives5e(pcSummary.race).relentlessEndurance &&
        !pcSummary.relentlessEnduranceUsed
      ) {
        nextHp = 1;
        pcSummary.relentlessEnduranceUsed = true;
        if (pcMember?.characterSheet) {
          pcMember.characterSheet.relentlessEnduranceUsed = true;
        }
        relentlessEnduranceTriggered = true;
      }
    }

    // V25: Barbarian Lv.11 Relentless Rage (PHB p.49: while Raging, DC 10 CON save to stay at 1 HP; DC +5 each time)
    if (
      target.type === 'pc' &&
      oldHp > 0 &&
      nextHp === 0 &&
      !massiveDamageKill &&
      target.isBarbarian11Plus &&
      target.conditions.includes('狂暴')
    ) {
      const rrDc = target.relentlessRageDc || 10;
      const pcSheet = target.ownerClientId ? room.members[target.ownerClientId]?.characterSheet : undefined;
      const conMod = pcSheet ? calcAbilityMod(pcSheet.abilities.con) : 3;
      const pb = pcSheet ? Math.ceil(pcSheet.level / 4) + 1 : 4;
      const conProf = pcSheet?.savingThrows?.con ? pb : 0;
      const rrBonus = conMod + conProf;
      const rrRoll = rollDiceExpression(`1d20${rrBonus >= 0 ? `+${rrBonus}` : rrBonus}`);
      if (rrRoll.total >= rrDc) {
        nextHp = 1;
        target.relentlessRageDc = rrDc + 5;
        appendLog(io, room, {
          id: `rrage-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: target.name,
          senderRole: 'PL',
          title: `无情狂暴 · 体质豁免（DC ${rrDc} → 通过留 1 HP，下次 DC ${rrDc + 5}）`,
          roll: rrRoll,
          meta: { dcTarget: rrDc, dcSuccess: true },
        });
      } else {
        appendLog(io, room, {
          id: `rrage-f-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: target.name,
          senderRole: 'PL',
          title: `无情狂暴 · 体质豁免（DC ${rrDc} → 失败倒下）`,
          roll: rrRoll,
          meta: { dcTarget: rrDc, dcSuccess: false },
        });
      }
    }

    if (opts?.reduceMaxHp && dmgAmt > 0) {
      nextMaxHp = Math.max(0, maxHp - dmgAmt);
      nextHp = Math.min(nextHp, nextMaxHp);
      maxHpReducedNote = ` · 💀最大生命上限 ${maxHp} → ${nextMaxHp}`;
    }

    if (
      oldHp > 0 &&
      nextHp === 0 &&
      target.statBlock?.undeadFortitude &&
      !opts?.isCrit &&
      opts?.damageType !== '光耀'
    ) {
      const dc = 5 + dmgAmt;
      const conMod =
        target.statBlock.savingThrows?.con ??
        calcAbilityMod(target.statBlock.abilities?.con ?? 10);
      const saveRoll = rollDiceExpression(`1d20${conMod >= 0 ? `+${conMod}` : conMod}`);
      if (saveRoll.total >= dc) {
        nextHp = 1;
        undeadFortitudeLog = `🧟【${target.name}】触发【不死坚韧】体质豁免（DC ${dc}，掷出 ${saveRoll.total}）→ 豁免成功，强撑保留 1 HP 未倒下！`;
      } else {
        undeadFortitudeLog = `💀【${target.name}】触发【不死坚韧】体质豁免（DC ${dc}，掷出 ${saveRoll.total}）→ 豁免失败，彻底倒下！`;
      }
    }

    if (oldHp > 0 && nextHp === 0) {
      condSet.add('昏迷');
      condSet.add('倒地');
      if (condSet.delete('专注')) hpBrokeConcentration = true;
      // V26 Tier-3: If a swallower drops to 0 HP, automatically regurgitate all swallowed victims!
      for (const victim of room.combat.combatants) {
        if (victim.swallowedBy?.combatantId === target.id) {
          victim.swallowedBy = undefined;
          victim.conditions = victim.conditions.filter((c) => c !== '失明' && c !== '束缚');
          if (!victim.conditions.includes('倒地')) victim.conditions.push('倒地');
          victim.cover = 'none';
          syncMemberFromCombatant(io, room, victim, { broadcast: false });
          appendLog(io, room, {
            id: `sw-die-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '吐出脱离',
            senderRole: 'DM',
            content: `🤮【${target.name}】倒下身亡，腹中的【${victim.name}】得以脱困跌落【倒地】！`,
          });
        }
      }
      if (opts?.nonLethal && !massiveDamageKill) {
        target.knockedOut = true;
        if (target.type === 'pc') {
          target.deathSaves = { successes: 3, failures: 0, stable: true };
        }
        appendLog(io, room, {
          id: `ko-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '非致命打击',
          senderRole: 'DM',
          content: `💫【${target.name}】遭受非致命近战打击，陷入【昏迷】且伤势稳定（击晕留活口）！`,
        });
      }
    }
  } else if (effectiveDelta > 0) {
    // 5e PHB p.197: A PC with 3 Death Save failures is DEAD; ordinary healing/potions cannot heal a corpse (requires Revivify)!
    if (
      target.type === 'pc' &&
      oldHp === 0 &&
      (target.deathSaves?.failures ?? 0) >= 3 &&
      !opts?.isRevive
    ) {
      appendLog(io, room, {
        id: `dead-noheal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '5e 死亡规则',
        senderRole: 'DM',
        content: `☠️【${target.name}】已累计 3 次死亡豁免失败（阵亡），常规治疗【${reasonLabel}】无法生效，须使用 3 环【回生术 (Revivify)】或更高级复活法术！`,
      });
      return { appliedDelta: 0 };
    }
    // V24: Chill Touch prevents HP healing until target's next turn!
    if (target.noHealUntilNextTurn && !opts?.isRevive) {
      appendLog(io, room, {
        id: `noheal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '颤栗之触禁疗',
        senderRole: 'DM',
        content: `💀【${target.name}】正受【颤栗之触】幽灵之手压制，本回合前无法通过【${reasonLabel}】恢复生命值！`,
      });
      return { appliedDelta: 0 };
    }
    nextHp = Math.min(maxHp, oldHp + effectiveDelta);
    if (oldHp === 0 && nextHp > 0) {
      condSet.delete('昏迷');
      target.knockedOut = false;
      target.deathSaves = { successes: 0, failures: 0, stable: false };
      // 5e Waking Up Turn Economy: if woken on own active turn while movement was 0 due to 昏迷, restore speed!
      const activeCmb =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]
          : undefined;
      if (activeCmb?.id === target.id && target.turnEconomy && target.turnEconomy.movementRemaining === 0) {
        const exh = getExhaustionEffects5e(target.exhaustion);
        target.turnEconomy.movementRemaining = exh.speedZero
          ? 0
          : exh.speedHalved
            ? Math.max(5, Math.floor(target.turnEconomy.maxMovement / 2))
            : target.turnEconomy.maxMovement;
      }
    }
  }

  if (nextTemp <= 0 && target.armorOfAgathys) {
    target.armorOfAgathys = undefined;
  }

  target.hp = nextHp;
  target.maxHp = nextMaxHp;
  target.tempHp = nextTemp;
  target.conditions = Array.from(condSet);
  target.healthTier =
    nextHp <= 0 && target.knockedOut ? 'critical' : computeHealthTier(nextHp, nextMaxHp);

  broadcastCombat(io, room);

  if (wokeFromSleepOrHypnotic) {
    appendLog(io, room, {
      id: `wake-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '受击惊醒',
      senderRole: 'DM',
      content: `👁️【${target.name}】受到伤害，立即从【睡眠/催眠图纹】状态中惊醒！`,
    });
  }

  // V24: Armor of Agathys Cold Recoil to Melee Attacker!
  if (agathysRecoilDmg > 0 && opts?.attackerCombatantId) {
    const attacker = room.combat.combatants.find((c) => c.id === opts.attackerCombatantId);
    if (attacker && attacker.id !== target.id && (attacker.hp ?? 0) > 0) {
      appendLog(io, room, {
        id: `agathys-recoil-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '艾嘉西斯之铠',
        senderRole: 'DM',
        content: `❄️【${attacker.name}】近战击中了披挂【艾嘉西斯之铠】的【${target.name}】，遭到 ${agathysRecoilDmg} 点寒冷反伤！`,
      });
      applyHpDeltaToCombatant(io, room, attacker, -agathysRecoilDmg, '艾嘉西斯之铠反伤', {
        damageType: '寒冷',
      });
    }
  }

  // V28: Fire Elemental Fire Form (火焰形态) 1d10 Fire recoil to 5ft melee attacker!
  if (fireFormRecoil && opts?.attackerCombatantId) {
    const attacker = room.combat.combatants.find((c) => c.id === opts.attackerCombatantId);
    if (attacker && attacker.id !== target.id && (attacker.hp ?? 0) > 0) {
      const aTok = findTokenForCombatant(attacker, room.battleMap.tokens);
      const tTok = findTokenForCombatant(target, room.battleMap.tokens);
      const distFt = aTok && tTok ? calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize) : 5;
      if (distFt <= 5) {
        const recoilRoll = rollDiceExpression('1d10');
        appendLog(io, room, {
          id: `fireform-roll-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: target.name,
          senderRole: 'DM',
          title: `火焰形态灼烧反伤（→ ${attacker.name}）`,
          roll: recoilRoll,
          meta: { damageType: '火焰' },
        });
        applyHpDeltaToCombatant(io, room, attacker, -recoilRoll.total, `${target.name} 火焰形态反伤`, {
          damageType: '火焰',
        });
      }
    }
  }

  // V28: Mimic Adhesive (强力黏着) auto-grapple (DC 13) on melee hit!
  if (mimicAdhesiveTriggered && opts?.attackerCombatantId) {
    const attacker = room.combat.combatants.find((c) => c.id === opts.attackerCombatantId);
    if (attacker && attacker.id !== target.id && (attacker.hp ?? 0) > 0 && !attacker.conditions.includes('被擒抱')) {
      const applied = applyConditionRespectingImmunity(io, room, attacker, '被擒抱', `${target.name} 强力黏着 (DC 13)`, target);
      if (applied) {
        attacker.grappledBy = { combatantId: target.id, name: target.name, escapeDc: 13 };
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `mimic-adh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '强力黏着',
          senderRole: 'DM',
          content: `🫠【${attacker.name}】近战触及【${target.name}】黏稠表皮，被自动【被擒抱】（挣脱 DC 13）！`,
        });
      }
    }
  }

  // V28: Water Elemental Freeze log
  if (waterElementalFrozenNote) {
    appendLog(io, room, {
      id: `we-freeze-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '怪物特性 · 遇冷冻结',
      senderRole: 'DM',
      content: waterElementalFrozenNote,
    });
  }

  if (oldHp > 0 && nextHp === 0) {
    releaseGrapplesHeldBy(io, room, target);
  }
  if (hpBrokeConcentration) {
    clearConcentrationLinks(io, room, target, '生命值归 0 专注中断');
  }

  if (target.type === 'pc' && target.ownerClientId) {
    syncMemberFromCombatant(io, room, target);
    const member = room.members[target.ownerClientId];
    if (member) {
      if (member.socketId) {
        io.to(member.socketId).emit('character:hp-synced', {
          hp: nextHp,
          maxHp: nextMaxHp !== maxHp ? nextMaxHp : undefined,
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
        if (massiveDamageKill) {
          io.to(member.socketId).emit('character:instant-death', {
            reason: `巨额伤害即死（PHB p.197）：溢出伤害达到或超过最大生命值 ${maxHp}！`,
          });
        }
        if (relentlessEnduranceTriggered) {
          io.to(member.socketId).emit('character:relentless-endurance', {
            reason: '半兽人【坚韧不屈】触发！强撑保留 1 HP 未倒下（长休恢复）！',
          });
        }
      }
    }
  }

  const logId = `${effectiveDelta < 0 ? 'dmg' : 'heal'}-res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const undoToken = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  undoStore.set(undoToken, {
    token: undoToken,
    roomCode: room.roomCode,
    logId,
    combatantId: target.id,
    combatantName: target.name,
    prevHp: oldHp,
    prevMaxHp: maxHp,
    prevTempHp: oldTemp,
    prevConditions,
    prevDeathSaves,
    prevWildShapeForm,
    prevMaxMovement,
    prevTokenSize,
    prevArmorOfAgathys,
    prevWakeOnDamage,
    prevRegenSuppressed,
    prevWaterElementalFrozen,
    prevRelentlessRageDc,
    prevConcentrationLinks,
    createdAt: Date.now(),
  });
  if (effectiveDelta < 0) {
    recentHitDamageUndo.set(`${room.roomCode}:${target.id}`, {
      undoToken,
      damage: Math.abs(effectiveDelta),
      createdAt: Date.now(),
    });
  }
  pruneStores();

  const tierLabel = HEALTH_TIER_META[target.healthTier]?.label || '健康';
  const statusText = isCombatantHostileToParty(target)
    ? `（当前伤势：${tierLabel}）`
    : `（HP ${oldHp} → ${nextHp}/${nextMaxHp}${nextTemp > 0 ? ` · 临时HP ${nextTemp}` : ''}）`;
  const modSuffix = `${modNote ? ` [${modNote}]` : ''}${regenSuppressedNote}${maxHpReducedNote}`;

  // V27: Track live session MVP stats (damage dealt/taken, healing, kills)
  if (effectiveDelta < 0) {
    const dealtAmt = Math.abs(effectiveDelta);
    recordSessionStat(io, room, {
      actorName: target.name,
      isPc: target.type === 'pc',
      hidden: Boolean(target.isHidden),
      damageTaken: dealtAmt,
    });
    if (opts?.attackerName) {
      const atkCmb = opts.attackerCombatantId
        ? room.combat.combatants.find((x) => x.id === opts.attackerCombatantId)
        : undefined;
      const killedHostile = target.type !== 'pc' && oldHp > 0 && nextHp <= 0;
      recordSessionStat(io, room, {
        actorName: opts.attackerName,
        isPc: atkCmb ? atkCmb.type === 'pc' : !isCombatantHostileToParty(target),
        hidden: Boolean(target.isHidden || atkCmb?.isHidden),
        damageDealt: dealtAmt,
        kills: killedHostile ? 1 : 0,
        highlight: killedHostile ? `⚔️【${opts.attackerName}】终结了【${target.name}】（${reasonLabel} ${dealtAmt} 伤）` : undefined,
      });
    }
    // V27: If a neutral unit took damage from a PC attacker, notify DM to optionally turn it Hostile!
    if (getEffectiveFaction(target) === 'neutral' && opts?.attackerName) {
      const atkCmb = opts.attackerCombatantId
        ? room.combat.combatants.find((x) => x.id === opts.attackerCombatantId)
        : undefined;
      if (!atkCmb || atkCmb.type === 'pc') {
        const linkedTok = findTokenForCombatant(target, room.battleMap.tokens);
        emitNeutralProvocation(io, room, {
          attackerName: opts.attackerName,
          attackerClientId: atkCmb?.ownerClientId,
          targetCombatantId: target.id,
          targetTokenId: linkedTok?.id,
          targetName: target.name,
          factionGroup: target.factionGroup || linkedTok?.factionGroup,
          actionName: reasonLabel,
        });
      }
    }
  } else if (effectiveDelta > 0) {
    recordSessionStat(io, room, {
      actorName: opts?.attackerName || target.name,
      isPc: target.type === 'pc',
      healingDone: effectiveDelta,
    });
  }

  if (modTag === 'absorb') {
    appendLog(io, room, {
      id: logId,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '元素吸收',
      senderRole: 'DM',
      content: `⚡【${target.name}】吸收了此次${reasonLabel}${modSuffix}！${statusText}`,
      meta: {
        undoToken,
        damageModifierTag: 'absorb',
        targetCombatantId: target.id,
        targetName: target.name,
      },
    });
  } else if (delta < 0) {
    const dmgDisplay = Math.abs(effectiveDelta);
    const narrativeLine =
      room.houseRules?.narrativeLogEnabled !== false && dmgDisplay > 0
        ? buildInjuryNarrative(target, prevTier, target.healthTier, opts?.damageType)
        : null;
    const baseText =
      dmgDisplay === 0 && modTag === 'immune'
        ? `🛡️【${target.name}】免疫此次${reasonLabel}（伤害为 0）！${statusText}`
        : `⚔️【${target.name}】受到 ${dmgDisplay} 点${reasonLabel}${modSuffix}！${statusText}`;
    const massiveNote = massiveDamageKill
      ? `\n☠️【巨额伤害即死 (PHB p.197)】溢出伤害 ≥ 最大生命值（${maxHp}），【${target.name}】当场陨落！`
      : '';
    appendLog(io, room, {
      id: logId,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: '战斗自动结算',
      senderRole: 'DM',
      content: `${baseText}${narrativeLine ? `\n📖 ${narrativeLine}` : ''}${massiveNote}`,
      meta: {
        undoToken,
        damageModifierTag: modTag,
        targetCombatantId: target.id,
        targetName: target.name,
      },
    });

    if (opts?.lifestealActorId && dmgDisplay > 0) {
      const attacker = room.combat.combatants.find((c) => c.id === opts.lifestealActorId);
      if (attacker && (attacker.hp ?? 0) > 0) {
        const aOld = attacker.hp ?? 0;
        const aMax = attacker.maxHp ?? aOld;
        const healed = Math.min(dmgDisplay, Math.max(0, aMax - aOld));
        if (healed > 0) {
          attacker.hp = aOld + healed;
          attacker.healthTier = computeHealthTier(attacker.hp, aMax);
          broadcastCombat(io, room);
          appendLog(io, room, {
            id: `lifesteal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: attacker.isHidden ? 'dm' : 'public',
            senderName: '生命汲取',
            senderRole: 'DM',
            content: `🩸【${attacker.name}】汲取了 ${healed} 点生命力回复自身！`,
          });
        }
      }
    }

    if (relentlessEnduranceTriggered) {
      appendLog(io, room, {
        id: `relentless-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '种族被动',
        senderRole: 'DM',
        content: `💪【${target.name}】触发半兽人【坚韧不屈】！本应倒地却咬牙强撑保留 1 HP（长休恢复）！`,
      });
    }

    // 5e Reaction Spell Window: Living PC took damage -> offer Absorb Elements (if elemental) & Hellish Rebuke!
    if (
      target.type === 'pc' &&
      target.ownerClientId &&
      nextHp > 0 &&
      dmgDisplay > 0 &&
      !target.surprised &&
      !target.conditions.includes('受惊') &&
      !target.slowedActive &&
      !target.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) &&
      (target.turnEconomy?.reactions ?? 1) > 0
    ) {
      const pcMember = room.members[target.ownerClientId];
      if (pcMember?.socketId) {
        const explicitAttacker = opts?.attackerCombatantId
          ? room.combat.combatants.find((c) => c.id === opts.attackerCombatantId)
          : opts?.attackerName
            ? room.combat.combatants.find(
                (c) => c.id !== target.id && c.name === opts.attackerName
              )
            : undefined;
        const activeAttacker =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]
            : undefined;
        const resolvedAttacker =
          explicitAttacker && explicitAttacker.id !== target.id
            ? explicitAttacker
            : activeAttacker && activeAttacker.id !== target.id
              ? activeAttacker
              : undefined;

        // 5e Sight Check: Hellish Rebuke (PHB p.250) & Uncanny Dodge (PHB p.96) require SEEING the attacker!
        let attackerDistFt: number | undefined;
        if (resolvedAttacker) {
          const tTok = findTokenForCombatant(target, room.battleMap.tokens);
          const aTok = findTokenForCombatant(resolvedAttacker, room.battleMap.tokens);
          if (tTok && aTok) {
            attackerDistFt = calcTokenDistanceFt(tTok, aTok, room.battleMap.gridSize);
          }
        }
        const canSeeAttacker = resolvedAttacker
          ? canCreatureSeeTarget5e({
              observerId: target.id,
              observerConditions: target.conditions,
              observerSensesText: pcMember.characterSheet?.featuresAndNotes,
              targetId: resolvedAttacker.id,
              targetConditions: resolvedAttacker.conditions,
              distanceFt: attackerDistFt,
            }).canSee
          : true;

        const isElemental = Boolean(
          opts?.damageType && /强酸|寒冷|火焰|闪电|雷鸣/.test(opts.damageType)
        );
        const eligible: ReactionSpellKind[] = [];
        if (isElemental) eligible.push('absorb_elements');
        if (canSeeAttacker) {
          eligible.push('hellish_rebuke', 'uncanny_dodge');
        }
        eligible.push('bm_parry');
        if (opts?.attackIsRanged || /箭|弓|弩|远程|投掷/.test(reasonLabel)) {
          eligible.push('deflect_missiles');
        }
        const rxWin: ReactionSpellWindow = {
          id: `rx-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          triggerKind: isElemental ? 'elemental_damage' : 'damage_taken',
          targetClientId: target.ownerClientId,
          targetCombatantId: target.id,
          attackerCombatantId: resolvedAttacker?.id,
          attackerName: resolvedAttacker?.name || opts?.attackerName || '敌方攻击者',
          attackIsRanged: Boolean(opts?.attackIsRanged || /箭|弓|弩|远程|投掷/.test(reasonLabel)),
          damageAmount: dmgDisplay,
          damageType: opts?.damageType,
          eligibleSpells: eligible,
          createdAt: Date.now(),
        };
        io.to(pcMember.socketId).emit('combat:reaction-window', { window: rxWin });
      }
    }

    if (undeadFortitudeLog) {
      appendLog(io, room, {
        id: `uf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '怪物特性自动结算',
        senderRole: 'DM',
        content: undeadFortitudeLog,
      });
    }

    if (target.type === 'monster' && oldHp > 0 && nextHp <= 0 && target.statBlock?.deathBurst) {
      const burst = target.statBlock.deathBurst;
      const deadTok = findTokenForCombatant(target, room.battleMap.tokens);
      const g = Math.max(16, room.battleMap.gridSize || 50);
      const victimIds = room.combat.combatants
        .filter((other) => {
          if (other.id === target.id) return false;
          if (other.type === 'monster' && (other.hp ?? 0) <= 0) return false;
          if (!deadTok) return other.type === 'pc';
          const oTok = findTokenForCombatant(other, room.battleMap.tokens);
          if (!oTok) return false;
          return calcTokenDistanceFt(deadTok, oTok, g) <= burst.radiusFt;
        })
        .map((o) => o.id);

      appendLog(io, room, {
        id: `dburst-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '死亡自爆',
        senderRole: 'DM',
        content: `💥【${target.name}】阵亡瞬间触发【${burst.name}】！${burst.radiusFt} 尺范围内（${victimIds.length} 个单位）须进行 DC ${burst.saveDc} 豁免，承受 ${burst.damageExpr} ${burst.damageType}伤害（成功减半）！`,
      });

      if (victimIds.length > 0) {
        const dmMember = Object.values(room.members).find((m) => m.role === 'DM' && m.socketId);
        initiateSaveBatch(io, room, dmMember?.socketId || '', {
          sourceName: target.name,
          effectName: burst.name,
          targetCombatantIds: victimIds,
          saveAbility: burst.saveAbility,
          saveDc: burst.saveDc,
          damageExpr: burst.damageExpr,
          damageType: burst.damageType,
          saveHalfOnSuccess: true,
        });
      }
    }

    // Check if a hostile unit just died (HP dropped from >0 to 0) and if ALL hostiles are now dead!
    if (isCombatantHostileToParty(target) && oldHp > 0 && nextHp <= 0) {
      const hostiles = room.combat.combatants.filter((x) => isCombatantHostileToParty(x));
      if (hostiles.length > 0 && hostiles.every((m) => (m.hp ?? 0) <= 0)) {
        appendLog(io, room, {
          id: `all-dead-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战斗追踪器',
          senderRole: 'DM',
          content: '🎉 战场上所有敌对单位已全部阵亡！DM 可点击「结束战斗」或「清理尸体」。',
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
      const dmg = totalDamageTakenForConc > 0 ? totalDamageTakenForConc : Math.abs(effectiveDelta);
      const dc = computeConcentrationDc(dmg);
      // Item 9 Fix: ONLY send concentration prompt to the owning PL socket (or DM if a monster is concentrating!)
      const promptPayload = {
        targetClientId: target.ownerClientId,
        combatantId: target.id,
        characterName: target.name,
        damage: dmg,
        dc,
      };
      if (target.type === 'pc' && target.ownerClientId) {
        const ownerSocketId = room.members[target.ownerClientId]?.socketId;
        if (ownerSocketId) {
          io.to(ownerSocketId).emit('concentration:prompt', promptPayload);
        }
      } else {
        io.to(dmChannel(room.roomCode)).emit('concentration:prompt', promptPayload);
      }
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
  undoToken: string,
  opts?: { silentLog?: boolean; reason?: string }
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
  target.maxHp = snap.prevMaxHp;
  target.tempHp = snap.prevTempHp;
  target.conditions = [...snap.prevConditions];
  if (snap.prevDeathSaves !== undefined) {
    target.deathSaves = { ...snap.prevDeathSaves };
  }
  if (snap.prevWildShapeForm !== undefined) {
    target.wildShapeForm = snap.prevWildShapeForm ? { ...snap.prevWildShapeForm } : null;
  }
  if (snap.prevMaxMovement !== undefined && target.turnEconomy) {
    target.turnEconomy.maxMovement = snap.prevMaxMovement;
  }
  if (snap.prevTokenSize !== undefined) {
    const tok = findTokenForCombatant(target, room.battleMap.tokens);
    if (tok && tok.sizeInCells !== snap.prevTokenSize) {
      tok.sizeInCells = snap.prevTokenSize;
      const g = Math.max(16, room.battleMap.gridSize || 64);
      tok.x = snapTokenCoordToGrid5e(tok.x, tok.sizeInCells, g);
      tok.y = snapTokenCoordToGrid5e(tok.y, tok.sizeInCells, g);
      broadcastMap(io, room);
    }
  }
  target.armorOfAgathys = snap.prevArmorOfAgathys ? { ...snap.prevArmorOfAgathys } : undefined;
  target.wakeOnDamage = snap.prevWakeOnDamage;
  target.regenSuppressed = snap.prevRegenSuppressed;
  target.waterElementalFrozen = snap.prevWaterElementalFrozen;
  target.relentlessRageDc = snap.prevRelentlessRageDc;
  target.concentrationLinks = snap.prevConcentrationLinks
    ? snap.prevConcentrationLinks.map((l) => ({ ...l }))
    : undefined;
  target.healthTier = computeHealthTier(target.hp, target.maxHp);
  undoStore.delete(undoToken);

  const entry = room.logs.find((l) => l.id === snap.logId);
  if (entry?.meta) {
    entry.meta.undone = true;
  }

  broadcastCombat(io, room);

  if (target.type === 'pc' && target.ownerClientId) {
    syncMemberFromCombatant(io, room, target);
    const member = room.members[target.ownerClientId];
    if (member?.socketId) {
      if (snap.prevWildShapeForm !== undefined) {
        io.to(member.socketId).emit('character:wild-shape-updated', {
          form: target.wildShapeForm ?? null,
        });
      }
      io.to(member.socketId).emit('character:hp-synced', {
        hp: target.hp,
        maxHp: target.maxHp,
        tempHp: target.tempHp,
        conditions: target.conditions,
        delta: 0,
        reason: opts?.reason || 'DM 撤销了上一条战斗结算',
      });
    }
  }

  io.to(allChannel(room.roomCode)).emit('log:undone', { logId: snap.logId });
  if (!opts?.silentLog) {
    appendLog(io, room, {
      id: `undo-log-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: 'DM 撤销结算',
      senderRole: 'DM',
      content: `↩️ DM 已撤销对【${target.name}】的结算，生命值与状态已回滚！`,
    });
  }

  return { ok: true };
}

function getMonsterSaveAdvantage(
  target: Combatant,
  saveAbility: AbilityKey,
  contextText?: string
): {
  autoFail?: string;
  adv: AdvantageMode;
  magicResistanceAdv?: boolean;
  traitNote?: string;
} {
  const conds = new Set(target.conditions);
  if (
    (saveAbility === 'str' || saveAbility === 'dex') &&
    (conds.has('麻痹') || conds.has('昏迷') || conds.has('眩晕') || conds.has('石化'))
  ) {
    const culprit = conds.has('麻痹')
      ? '麻痹'
      : conds.has('昏迷')
        ? '昏迷'
        : conds.has('石化')
          ? '石化'
          : '眩晕';
    return { autoFail: `陷入【${culprit}】，力/敏豁免自动失败`, adv: 'normal' };
  }
  const hasMagicRes = Boolean(target.magicResistance || target.statBlock?.magicResistance);
  const ctx = contextText || '';
  const traits = target.statBlock?.traits || [];
  const hasDarkDevotion =
    traits.some((t) => /黑暗虔诚|Dark Devotion/i.test(t.name)) &&
    (/魅惑|恐慌|恐惧|催眠|定身|命令|暗示|charm|fright/i.test(ctx) || saveAbility === 'wis');
  const hasBrave =
    traits.some((t) => /无畏|Brave/i.test(t.name)) &&
    /恐慌|恐惧|吓唬|威吓|fright/i.test(ctx);
  const hasAdv =
    hasMagicRes ||
    hasDarkDevotion ||
    hasBrave ||
    (saveAbility === 'dex' && (conds.has('回避') || Boolean(target.hasteActive))) ||
    (saveAbility === 'str' && conds.has('狂暴'));
  const hasDis =
    (saveAbility === 'dex' && conds.has('束缚')) || (target.exhaustion || 0) >= 3;
  const traitNote = hasDarkDevotion ? '黑暗虔诚优势' : hasBrave ? '无畏优势' : undefined;
  if (hasAdv && !hasDis) return { adv: 'advantage', magicResistanceAdv: hasMagicRes, traitNote };
  if (hasDis && !hasAdv) return { adv: 'disadvantage' };
  return { adv: 'normal' };
}

/**
 * Server-authoritative AoE footprint resolver: merges any hidden (`isHidden`) or invisible
 * tokens on the battle map that fall inside a placed AoE template so PL AoE spells
 * (Fireball, Burning Hands, Sleep, Faerie Fire, etc.) hit unseen enemies without spoiling positions.
 */
export function collectAoeCombatantIds(
  room: ServerRoomState,
  baseTargetIds: string[],
  aoeGeometry?: AoeTemplateGeometry,
  opts?: {
    excludeCasterId?: string;
    dispositionFilter?: 'enemy' | 'ally' | 'ally_other' | 'any';
  }
): { targetIds: string[]; hiddenCaughtCount: number } {
  const idSet = new Set<string>(baseTargetIds || []);
  let hiddenCaughtCount = 0;
  if (!aoeGeometry || !room.battleMap?.tokens?.length) {
    return { targetIds: Array.from(idSet), hiddenCaughtCount };
  }
  const actorCmb = opts?.excludeCasterId
    ? room.combat.combatants.find((c) => c.id === opts.excludeCasterId)
    : undefined;
  const gridSize = room.battleMap.gridSize || 64;

  for (const tok of room.battleMap.tokens) {
    const cmb = findCombatantForToken(tok, room.combat.combatants);
    if (!cmb) continue;
    if (opts?.excludeCasterId && cmb.id === opts.excludeCasterId) continue;
    if (actorCmb && opts?.dispositionFilter) {
      if (opts.dispositionFilter === 'enemy' && isTargetAllyOf(actorCmb, cmb)) continue;
      if (opts.dispositionFilter === 'ally' && !isTargetAllyOf(actorCmb, cmb)) continue;
      if (
        opts.dispositionFilter === 'ally_other' &&
        (cmb.id === actorCmb.id || !isTargetAllyOf(actorCmb, cmb))
      ) {
        continue;
      }
    }
    if (opts?.dispositionFilter !== 'ally' && isCombatantHostileToParty(cmb) && isCombatantDead(cmb)) {
      continue;
    }
    if (isTokenInsideAoeTemplate(tok, aoeGeometry, gridSize)) {
      if (!idSet.has(cmb.id)) {
        idSet.add(cmb.id);
        if (tok.isHidden || cmb.isHidden) hiddenCaughtCount += 1;
      }
    }
  }
  return { targetIds: Array.from(idSet), hiddenCaughtCount };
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
    forcedMoveFt: batch.forcedMoveFt,
    reduceMaxHpOnFail: batch.reduceMaxHpOnFail,
    contestedKind: batch.contestedKind,
    resolved: batch.resolved,
    targets: batch.targets,
  };
  // Resolve live socketId via casterClientId so reconnects never orphan SaveBatch updates!
  const liveCasterMember = batch.casterClientId
    ? room.members[batch.casterClientId]
    : Object.values(room.members).find((m) => m.socketId === batch.casterSocketId);
  const liveCasterSocketId = liveCasterMember?.socketId || batch.casterSocketId;
  if (liveCasterSocketId) {
    const casterIsDm = liveCasterMember?.role === 'DM';
    const casterPayload = casterIsDm
      ? payload
      : {
          ...payload,
          // Filter out hidden enemies completely from PL caster payload (prevents AoE hidden-enemy radar!)
          targets: batch.targets.filter((t) => {
            const cmb = room.combat.combatants.find((c) => c.id === t.combatantId);
            return !cmb?.isHidden;
          }),
        };
    io.to(liveCasterSocketId).emit('combat:save-batch-updated', casterPayload);
  }
  io.to(dmChannel(room.roomCode)).emit('combat:save-batch-updated', payload);
}

export function initiateSaveBatch(
  io: Server,
  room: ServerRoomState,
  casterSocketId: string,
  opts: {
    casterClientId?: string;
    sourceName: string;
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
    carefulProtectedIds?: string[];
  }
): SaveBatchState | null {
  const targets = opts.targetCombatantIds
    .map((id) => room.combat.combatants.find((c) => c.id === id))
    .filter((c): c is Combatant => Boolean(c));

  if (targets.length === 0) return null;

  const casterMember = opts.casterClientId
    ? room.members[opts.casterClientId]
    : Object.values(room.members).find((m) => m.socketId === casterSocketId);

  const batch: SaveBatchState = {
    id: `sbatch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    roomCode: room.roomCode,
    casterSocketId,
    casterClientId: opts.casterClientId || casterMember?.clientId,
    sourceName: opts.sourceName,
    effectName: opts.effectName,
    saveAbility: opts.saveAbility,
    saveDc: opts.saveDc,
    damageExpr: opts.damageExpr,
    damageType: opts.damageType,
    saveHalfOnSuccess: Boolean(opts.saveHalfOnSuccess),
    applyConditionOnFail: opts.applyConditionOnFail,
    forcedMoveFt: opts.forcedMoveFt,
    reduceMaxHpOnFail: opts.reduceMaxHpOnFail,
    reduceMaxHpAmount: opts.reduceMaxHpAmount,
    contestedKind: opts.contestedKind,
    carefulProtectedIds: opts.carefulProtectedIds,
    resolved: false,
    targets: [],
    createdAt: Date.now(),
  };

  const abLabel = ABILITY_LIST.find((a) => a.key === opts.saveAbility)?.label || opts.saveAbility;
  const carefulSet = new Set(opts.carefulProtectedIds || []);

  for (const target of targets) {
    // Sorcerer Careful Spell: chosen allies automatically succeed on the saving throw!
    if (carefulSet.has(target.id)) {
      batch.targets.push({
        combatantId: target.id,
        name: target.name,
        type: target.type,
        status: 'passed',
        rollTotal: opts.saveDc,
      });
      appendLog(io, room, {
        id: `careful-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '超魔法 · 谨慎法术',
        senderRole: 'DM',
        content: `✨ 受【谨慎法术】庇护，【${target.name}】自动通过了【${opts.effectName}】的豁免检定！`,
      });
      continue;
    }

    if (target.type === 'pc' && target.ownerClientId) {
      const member = room.members[target.ownerClientId];
      if (member?.online && member?.socketId) {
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
      const saveCheck = getMonsterSaveAdvantage(
        target,
        opts.saveAbility,
        `${opts.effectName} ${opts.applyConditionOnFail || ''}`
      );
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
        const coverDex = opts.saveAbility === 'dex' ? computeCoverBonus5e(target.cover) : 0;
        const saveBonus =
          (sb.savingThrows?.[opts.saveAbility] ?? calcAbilityMod(sb.abilities[opts.saveAbility])) +
          coverDex +
          (opts.saveAbility === 'dex' && target.slowedActive ? -2 : 0) +
          getNearbyPaladinAura(room, target).saveBonus;
        const palAura = getNearbyPaladinAura(room, target);
        const bbMod = computeBlessBaneRollModifier5e(target.conditions);
        const roll = rollDiceExpression(
          `1d20${saveBonus >= 0 ? `+${saveBonus}` : saveBonus}${bbMod.exprSuffix}`,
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
          title: `${abLabel}豁免（对抗${opts.effectName}${saveCheck.magicResistanceAdv ? ' · 魔法抗性优势' : ''}${coverDex > 0 ? ` · 掩体+${coverDex}` : ''}${palAura.saveBonus > 0 ? ` · 守护灵光+${palAura.saveBonus}` : ''}${bbMod.label ? ` · ${bbMod.label}` : ''}）`,
          roll,
          meta: { dcTarget: opts.saveDc, dcSuccess: success },
        });
      }
    }

    const targetEntry: SaveBatchTargetResult = {
      combatantId: target.id,
      name: target.name,
      type: target.type,
      status: success ? 'passed' : 'failed',
      rollTotal,
      autoFailReason,
      magicResistanceAdv: Boolean(!opts.contestedKind && (target.magicResistance || target.statBlock?.magicResistance)),
    };
    batch.targets.push(targetEntry);

    if (!success) {
      const rb: NonNullable<SaveBatchTargetResult['rollback']> = {};
      const preMoveTok = findTokenForCombatant(target, room.battleMap.tokens);
      if (preMoveTok) {
        rb.prevTokenPos = { x: preMoveTok.x, y: preMoveTok.y };
      }
      if (opts.contestedKind === 'grapple') {
        const srcCmb = room.combat.combatants.find((c) => c.name === opts.sourceName);
        target.grappledBy = {
          combatantId: srcCmb?.id,
          name: opts.sourceName,
          escapeDc: opts.saveDc,
        };
        rb.appliedGrapple = true;
      }
      if (/缓慢术/.test(opts.effectName) && !target.slowedActive) {
        const srcCmb = room.combat.combatants.find((c) => c.name === opts.sourceName);
        target.slowedActive = true;
        rb.appliedSlow = true;
        target.customBuffs = [
          ...(target.customBuffs || []).filter((b) => !/缓慢术/.test(b.name)),
          {
            id: `slow-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
            name: '缓慢术',
            polarity: 'debuff',
            acBonus: -2,
            durationMode: 'concentration',
            note: 'AC -2、敏豁 -2、移速减半、禁反应、每回合动作/附赠二选一',
          },
        ];
        if (target.turnEconomy) {
          target.turnEconomy.reactions = 0;
          target.turnEconomy.maxReactions = 0;
          target.turnEconomy.movementRemaining = Math.floor(target.turnEconomy.movementRemaining / 2);
        }
        if (srcCmb) {
          if (!srcCmb.conditions.includes('专注')) srcCmb.conditions = [...srcCmb.conditions, '专注'];
          srcCmb.concentrationLinks = [
            ...(srcCmb.concentrationLinks || []),
            { targetCombatantId: target.id, condition: '缓慢' },
          ];
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `monslow-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '缓慢术',
          senderRole: 'DM',
          content: `🐌【${target.name}】感知豁免失败，陷入【缓慢术】（AC -2、敏豁 -2、移速减半、禁反应、动作/附赠二选一）！`,
        });
      }
      if (/放逐术/.test(opts.effectName) && !target.banished) {
        const srcCmb = room.combat.combatants.find((c) => c.name === opts.sourceName);
        target.banished = true;
        rb.appliedBanish = true;
        if (!target.conditions.includes('失能')) target.conditions = [...target.conditions, '失能'];
        if (target.conditions.includes('专注')) {
          target.conditions = target.conditions.filter((c) => c !== '专注');
          clearConcentrationLinks(io, room, target, '被放逐至异位面失能');
        }
        if (srcCmb) {
          if (!srcCmb.conditions.includes('专注')) srcCmb.conditions = [...srcCmb.conditions, '专注'];
          srcCmb.concentrationLinks = [
            ...(srcCmb.concentrationLinks || []),
            { targetCombatantId: target.id, condition: '放逐' },
          ];
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `monban-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '放逐术',
          senderRole: 'DM',
          content: `🌀【${target.name}】魅力豁免失败，被放逐至异位面（暂离战场并失能，专注中断时回归）！`,
        });
      }
      if (/变形术/.test(opts.effectName)) {
        const srcCmb = room.combat.combatants.find((c) => c.name === opts.sourceName);
        rb.appliedPolymorph = true;
        target.wildShapeForm = {
          beastId: 'poly-sheep',
          name: '绵羊（变形术）',
          cr: '0',
          hp: 3,
          maxHp: 3,
          ac: 10,
          speed: 30,
          sizeInCells: 1,
          abilities: { str: 6, dex: 10, con: 10 },
          actions: [],
          traits: [],
        };
        if (srcCmb) {
          if (!srcCmb.conditions.includes('专注')) srcCmb.conditions = [...srcCmb.conditions, '专注'];
          srcCmb.concentrationLinks = [
            ...(srcCmb.concentrationLinks || []),
            { targetCombatantId: target.id, condition: '变形' },
          ];
        }
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `monpoly-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '变形术',
          senderRole: 'DM',
          content: `🐑【${target.name}】感知豁免失败，被【变形术】化为一只温顺的绵羊（HP 3/3 · AC 10，专注中断或野兽 HP 归 0 复原）！`,
        });
      }
      if (opts.applyConditionOnFail) {
        const srcCmb = room.combat.combatants.find((c) => c.name === opts.sourceName);
        const applied = applyConditionRespectingImmunity(
          io,
          room,
          target,
          opts.applyConditionOnFail,
          opts.effectName,
          srcCmb
        );
        if (applied) {
          if (/催眠图纹/.test(opts.effectName)) {
            applyConditionRespectingImmunity(io, room, target, '失能', opts.effectName, srcCmb);
            target.wakeOnDamage = true;
            rb.appliedExtraConditions = [...(rb.appliedExtraConditions || []), '失能'];
            if (srcCmb) {
              srcCmb.concentrationLinks = [
                ...(srcCmb.concentrationLinks || []),
                { targetCombatantId: target.id, condition: '失能' },
              ];
            }
          }
          if (
            opts.applyConditionOnFail === '妖火' ||
            opts.applyConditionOnFail === '灾祸' ||
            /妖火|灾祸|定身|催眠|困惑/.test(opts.effectName)
          ) {
            if (srcCmb) {
              srcCmb.concentrationLinks = [
                ...(srcCmb.concentrationLinks || []),
                { targetCombatantId: target.id, condition: opts.applyConditionOnFail },
              ];
            }
          }
          if (
            (opts.applyConditionOnFail === '麻痹' && /定身/.test(opts.effectName)) ||
            /困惑术/.test(opts.effectName)
          ) {
            target.endOfTurnSaves = [
              ...(target.endOfTurnSaves || []).filter((e) => e.condition !== opts.applyConditionOnFail!),
              { condition: opts.applyConditionOnFail, saveAbility: 'wis', saveDc: opts.saveDc, sourceName: opts.effectName },
            ];
            broadcastCombat(io, room);
          }
          if (/催眠图纹/.test(opts.effectName)) {
            target.wakeOnDamage = true;
            broadcastCombat(io, room);
          }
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
      }
      if (opts.reduceMaxHpAmount && opts.reduceMaxHpAmount > 0) {
        const oldMax = target.maxHp ?? target.hp ?? 10;
        const nextMax = Math.max(0, oldMax - opts.reduceMaxHpAmount);
        rb.reducedMaxHp = oldMax - nextMax;
        target.maxHp = nextMax;
        if (target.hp !== undefined && target.hp > nextMax) target.hp = nextMax;
        target.healthTier = computeHealthTier(target.hp, target.maxHp);
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `maxhp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '生命吸取',
          senderRole: 'DM',
          content: `💀【${target.name}】抵抗【${opts.effectName}】失败，最大生命上限降低 ${opts.reduceMaxHpAmount} 点（${oldMax} → ${nextMax}）！`,
        });
      }
      let pushed = false;
      if (opts.forcedMoveFt) {
        pushed = pushCombatantTokenAway(io, room, opts.sourceName, target, opts.forcedMoveFt, opts.effectName);
      } else if (/雷鸣波/.test(opts.effectName)) {
        pushed = pushCombatantTokenAway(io, room, opts.sourceName, target, 10, opts.effectName);
      } else if (/推击攻击/.test(opts.effectName)) {
        pushed = pushCombatantTokenAway(io, room, opts.sourceName, target, 15, opts.effectName);
      } else if (/击退/.test(opts.effectName)) {
        pushed = pushCombatantTokenAway(io, room, opts.sourceName, target, 5, opts.effectName);
      }
      if (!pushed) {
        delete rb.prevTokenPos;
      }
      if (Object.keys(rb).length > 0) {
        targetEntry.rollback = rb;
      }
    }
  }

  const allDone = batch.targets.every((t) => t.status !== 'pending');
  const anyBossCanUseLegendary = batch.targets.some((t) => {
    if (t.status !== 'failed') return false;
    const c = room.combat.combatants.find((x) => x.id === t.combatantId);
    return Boolean(c?.legendaryResistances && c.legendaryResistances.current > 0);
  });
  const anyAffectedByDamage =
    Boolean(batch.damageExpr) &&
    batch.targets.some((t) => t.status === 'failed' || (t.status === 'passed' && batch.saveHalfOnSuccess));
  if ((!batch.damageExpr && !anyBossCanUseLegendary) || (allDone && !anyAffectedByDamage && !anyBossCanUseLegendary)) {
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

  if (!success) {
    const pcTarget = room.combat.combatants.find((c) => c.id === entry.combatantId);
    if (pcTarget) {
      if (batch.contestedKind === 'grapple') {
        const srcCmb = room.combat.combatants.find((c) => c.name === batch.sourceName);
        pcTarget.grappledBy = {
          combatantId: srcCmb?.id,
          name: batch.sourceName,
          escapeDc: batch.saveDc,
        };
        broadcastCombat(io, room);
      }
      if (batch.applyConditionOnFail) {
        if (
          batch.applyConditionOnFail === '妖火' ||
          batch.applyConditionOnFail === '灾祸' ||
          /妖火|灾祸|定身|催眠/.test(batch.effectName)
        ) {
          const srcCmb = room.combat.combatants.find((c) => c.name === batch.sourceName);
          if (srcCmb) {
            srcCmb.concentrationLinks = [
              ...(srcCmb.concentrationLinks || []),
              { targetCombatantId: pcTarget.id, condition: batch.applyConditionOnFail },
            ];
          }
        }
        if (
          (batch.applyConditionOnFail === '麻痹' && /定身/.test(batch.effectName)) ||
          /困惑术/.test(batch.effectName)
        ) {
          pcTarget.endOfTurnSaves = [
            ...(pcTarget.endOfTurnSaves || []).filter((e) => e.condition !== batch.applyConditionOnFail!),
            { condition: batch.applyConditionOnFail, saveAbility: 'wis', saveDc: batch.saveDc, sourceName: batch.effectName },
          ];
          broadcastCombat(io, room);
        }
        if (/催眠图纹/.test(batch.effectName)) {
          pcTarget.wakeOnDamage = true;
          broadcastCombat(io, room);
        }
      }
      if (/缓慢术/.test(batch.effectName) && !pcTarget.slowedActive) {
        pcTarget.slowedActive = true;
        pcTarget.customBuffs = [
          ...(pcTarget.customBuffs || []).filter((b) => !/缓慢术/.test(b.name)),
          {
            id: `slow-${Date.now()}`,
            name: '缓慢术',
            polarity: 'debuff',
            acBonus: -2,
            durationMode: 'concentration',
            note: 'AC -2、敏豁 -2、移速减半、禁反应、每回合动作/附赠二选一',
          },
        ];
        if (pcTarget.turnEconomy) {
          pcTarget.turnEconomy.reactions = 0;
          pcTarget.turnEconomy.maxReactions = 0;
          pcTarget.turnEconomy.movementRemaining = Math.floor(pcTarget.turnEconomy.movementRemaining / 2);
        }
        syncMemberFromCombatant(io, room, pcTarget);
        if (pcTarget.ownerClientId) {
          const m = room.members[pcTarget.ownerClientId];
          if (m?.socketId) io.to(m.socketId).emit('character:buffs-synced', { customBuffs: pcTarget.customBuffs });
        }
        broadcastCombat(io, room);
      }
      if (/放逐术/.test(batch.effectName) && !pcTarget.banished) {
        pcTarget.banished = true;
        if (!pcTarget.conditions.includes('失能')) pcTarget.conditions = [...pcTarget.conditions, '失能'];
        if (pcTarget.conditions.includes('专注')) {
          pcTarget.conditions = pcTarget.conditions.filter((c) => c !== '专注');
          clearConcentrationLinks(io, room, pcTarget, '被放逐至异位面失能');
        }
        syncMemberFromCombatant(io, room, pcTarget);
        broadcastCombat(io, room);
      }
      if (batch.reduceMaxHpAmount && batch.reduceMaxHpAmount > 0) {
        const oldMax = pcTarget.maxHp ?? pcTarget.hp ?? 10;
        const oldHp = pcTarget.hp ?? oldMax;
        const nextMax = Math.max(0, oldMax - batch.reduceMaxHpAmount);
        const nextHp = Math.min(oldHp, nextMax);
        pcTarget.maxHp = nextMax;
        pcTarget.hp = nextHp;
        pcTarget.healthTier = computeHealthTier(nextHp, nextMax);
        broadcastCombat(io, room);
        if (pcTarget.ownerClientId) {
          const member = room.members[pcTarget.ownerClientId];
          if (member?.characterSummary) {
            member.characterSummary.maxHp = nextMax;
            member.characterSummary.hp = nextHp;
          }
          if (member?.socketId) {
            io.to(member.socketId).emit('character:hp-synced', {
              hp: nextHp,
              maxHp: nextMax,
              tempHp: pcTarget.tempHp ?? 0,
              conditions: pcTarget.conditions,
              delta: 0,
              reason: `${batch.effectName} 降低最大生命上限`,
            });
          }
        }
        appendLog(io, room, {
          id: `maxhp-pc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '生命吸取',
          senderRole: 'DM',
          content: `💀【${pcTarget.name}】抵抗【${batch.effectName}】失败，最大生命上限降低 ${batch.reduceMaxHpAmount} 点（${oldMax} → ${nextMax}）！`,
        });
      }
      if (batch.forcedMoveFt) {
        pushCombatantTokenAway(io, room, batch.sourceName, pcTarget, batch.forcedMoveFt, batch.effectName);
      } else if (/雷鸣波/.test(batch.effectName)) {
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
  damageType?: string,
  damageBreakdown?: Record<string, number>
): boolean {
  const batch = saveBatchStore.get(saveBatchId);
  if (!batch || batch.roomCode !== room.roomCode || batch.resolved) return false;

  const dmgEntries: Array<[string | undefined, number]> =
    damageBreakdown && Object.keys(damageBreakdown).length > 0
      ? Object.entries(damageBreakdown).filter(([, amt]) => amt > 0)
      : [[damageType || batch.damageType, rawDamage]];

  for (const t of batch.targets) {
    if (t.status === 'pending') continue;
    const combatant = room.combat.combatants.find((c) => c.id === t.combatantId);
    if (!combatant) continue;

    const evasionApplies =
      Boolean(combatant.hasEvasion) && batch.saveAbility === 'dex' && batch.saveHalfOnSuccess;

    if (t.status === 'failed') {
      for (const [dtype, partRaw] of dmgEntries) {
        const dmg = evasionApplies ? Math.floor(partRaw / 2) : partRaw;
        if (dmg > 0) {
          applyHpDeltaToCombatant(
            io,
            room,
            combatant,
            -dmg,
            `${dtype || ''}伤害（${batch.effectName}${evasionApplies ? '·反射闪避减半' : ''}）`,
            {
              damageType: dtype,
              reduceMaxHp: Boolean(batch.reduceMaxHpOnFail),
            }
          );
        }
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
        let totalHalf = 0;
        let firstDtype: string | undefined;
        for (const [dtype, partRaw] of dmgEntries) {
          const half = Math.floor(partRaw / 2);
          if (half > 0) {
            totalHalf += half;
            if (!firstDtype) firstDtype = dtype;
            applyHpDeltaToCombatant(
              io,
              room,
              combatant,
              -half,
              `${dtype || ''}伤害（${batch.effectName}·豁免减半）`,
              { damageType: dtype }
            );
          }
        }
        if (totalHalf > 0) {
          // V28: Shield Master Reaction (PHB p.170) — on successful DEX save for half damage, spend Reaction to take 0 damage!
          if (
            batch.saveAbility === 'dex' &&
            combatant.type === 'pc' &&
            combatant.ownerClientId &&
            combatant.hasShieldMasterFeat &&
            (combatant.hp ?? 0) > 0 &&
            (combatant.turnEconomy?.reactions ?? 1) > 0 &&
            !combatant.surprised &&
            !combatant.slowedActive &&
            !combatant.conditions.some((c) => INCAPACITATING_CONDITIONS.includes(c))
          ) {
            const smMember = room.members[combatant.ownerClientId];
            if (smMember?.socketId) {
              const smWin: ReactionSpellWindow = {
                id: `rx-sm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                triggerKind: 'damage_taken',
                targetRole: 'PL',
                targetClientId: combatant.ownerClientId,
                targetCombatantId: combatant.id,
                targetName: combatant.name,
                attackerName: batch.effectName,
                damageAmount: totalHalf,
                damageType: firstDtype || damageType || batch.damageType,
                eligibleSpells: ['shield_master_evade'],
                createdAt: Date.now(),
              };
              io.to(smMember.socketId).emit('combat:reaction-window', { window: smWin });
            }
          }
        }
      }
    }
  }

  batch.resolved = true;
  emitSaveBatchUpdate(io, room, batch);
  return true;
}

export function useLegendaryResistanceOnSave(
  io: Server,
  room: ServerRoomState,
  batchId: string,
  combatantId: string
): { ok: boolean; error?: string; remaining?: number } {
  const batch = saveBatchStore.get(batchId);
  if (!batch || batch.roomCode !== room.roomCode) {
    return { ok: false, error: '该豁免结算已过期' };
  }
  const entry = batch.targets.find((t) => t.combatantId === combatantId);
  if (!entry || entry.status !== 'failed') {
    return { ok: false, error: '该目标并非豁免失败状态' };
  }
  const combatant = room.combat.combatants.find((c) => c.id === combatantId);
  if (!combatant?.legendaryResistances || combatant.legendaryResistances.current <= 0) {
    return { ok: false, error: '该 Boss 已无可用传奇抗性次数' };
  }

  combatant.legendaryResistances.current -= 1;
  entry.status = 'passed';
  entry.legendaryUsed = true;

  if (batch.applyConditionOnFail && combatant.conditions.includes(batch.applyConditionOnFail)) {
    combatant.conditions = combatant.conditions.filter((c) => c !== batch.applyConditionOnFail);
  }

  // Roll back ALL immediate failure side effects (Slow, Banish, Polymorph, Grapple, Push, MaxHP drain, extra conditions)!
  const rb = entry.rollback;
  if (rb) {
    if (rb.appliedSlow) {
      combatant.slowedActive = false;
      combatant.customBuffs = (combatant.customBuffs || []).filter((b) => !/缓慢术/.test(b.name));
      if (combatant.turnEconomy) {
        combatant.turnEconomy.reactions = 1;
        combatant.turnEconomy.maxReactions = 1;
      }
    }
    if (rb.appliedBanish) {
      combatant.banished = false;
      combatant.conditions = combatant.conditions.filter((c) => c !== '失能');
    }
    if (rb.appliedPolymorph && combatant.wildShapeForm?.beastId === 'poly-sheep') {
      combatant.wildShapeForm = null;
    }
    if (rb.appliedGrapple) {
      combatant.grappledBy = undefined;
      combatant.conditions = combatant.conditions.filter((c) => c !== '被擒抱');
    }
    if (rb.appliedExtraConditions?.length) {
      const remSet = new Set(rb.appliedExtraConditions);
      combatant.conditions = combatant.conditions.filter((c) => !remSet.has(c));
    }
    if (rb.reducedMaxHp && rb.reducedMaxHp > 0 && combatant.maxHp !== undefined) {
      combatant.maxHp += rb.reducedMaxHp;
      combatant.healthTier = computeHealthTier(combatant.hp, combatant.maxHp);
    }
    if (rb.prevTokenPos) {
      const tok = findTokenForCombatant(combatant, room.battleMap.tokens);
      if (tok) {
        tok.x = rb.prevTokenPos.x;
        tok.y = rb.prevTokenPos.y;
        io.to(dmChannel(room.roomCode)).emit('token:moved', { tokenId: tok.id, x: tok.x, y: tok.y });
        if (isTokenVisibleToPl(tok, room.battleMap)) {
          io.to(plChannel(room.roomCode)).emit('token:moved', { tokenId: tok.id, x: tok.x, y: tok.y });
        }
      }
    }
    if (combatant.endOfTurnSaves?.length) {
      combatant.endOfTurnSaves = combatant.endOfTurnSaves.filter((e) => e.sourceName !== batch.effectName);
    }
    // Remove stale concentration links targeting this Boss from the caster
    for (const c of room.combat.combatants) {
      if (c.concentrationLinks?.length) {
        c.concentrationLinks = c.concentrationLinks.filter(
          (l) => l.targetCombatantId !== combatant.id
        );
      }
    }
    entry.rollback = undefined;
  }

  broadcastCombat(io, room);

  const allDone = batch.targets.every((t) => t.status !== 'pending');
  const anyAffectedByDamage =
    Boolean(batch.damageExpr) &&
    batch.targets.some((t) => t.status === 'failed' || (t.status === 'passed' && batch.saveHalfOnSuccess));
  if (!batch.damageExpr || (allDone && !anyAffectedByDamage)) {
    batch.resolved = true;
  }
  emitSaveBatchUpdate(io, room, batch);

  appendLog(io, room, {
    id: `legres-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: Date.now(),
    kind: 'system',
    visibility: combatant.isHidden ? 'dm' : 'public',
    senderName: '传奇抗性',
    senderRole: 'DM',
    content: `👑【${combatant.name}】消耗 1 次传奇抗性（剩余 ${combatant.legendaryResistances.current}/${combatant.legendaryResistances.max}），强行将【${batch.effectName}】豁免改判为成功！`,
  });

  return { ok: true, remaining: combatant.legendaryResistances.current };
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
  let monRollTotal = 0;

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
    const coverDex = opts.saveAbility === 'dex' ? computeCoverBonus5e(target.cover) : 0;
    const slowDex = opts.saveAbility === 'dex' && target.slowedActive ? -2 : 0;
    const bb = computeBlessBaneRollModifier5e(target.conditions);
    const buffMod = evaluateCustomBuffModifiers5e(target.customBuffs);
    const saveBonus =
      (sb.savingThrows?.[opts.saveAbility] ?? calcAbilityMod(sb.abilities[opts.saveAbility])) +
      coverDex +
      slowDex;
    const expr = `1d20${saveBonus >= 0 ? `+${saveBonus}` : saveBonus}${bb.exprSuffix}${buffMod.saveExprSuffix}`;
    const effectiveAdv: AdvantageMode =
      saveCheck.adv !== 'normal' ? saveCheck.adv : (buffMod.saveAdvantage || 'normal');
    const saveRoll = rollDiceExpression(expr, effectiveAdv);
    monRollTotal = saveRoll.total;
    success = saveRoll.total >= opts.saveDc;

    const noteParts = [
      coverDex > 0 ? `掩体+${coverDex}` : '',
      bb.label || '',
      ...buffMod.saveLabels,
    ].filter(Boolean);

    appendLog(io, room, {
      id: `monsave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      kind: 'roll',
      visibility: target.isHidden ? 'dm' : 'public',
      senderName: target.name,
      senderRole: 'DM',
      title: `${abLabel}豁免（对抗${opts.effectName}${noteParts.length ? ` · ${noteParts.join(' / ')}` : ''}）`,
      roll: saveRoll,
      meta: {
        dcTarget: opts.saveDc,
        dcSuccess: success,
      },
    });
  }

  // Boss Legendary Resistance Hook for single-target saves (hazard zones, attack riders, single spells):
  // Pause settlement and send a 1-target SaveBatch to DM so DM can spend Legendary Resistance!
  if (
    !success &&
    target.type !== 'pc' &&
    target.legendaryResistances &&
    target.legendaryResistances.current > 0
  ) {
    const dmMember = Object.values(room.members).find((m) => m.role === 'DM' && m.socketId);
    const singleBatch: SaveBatchState = {
      id: `sbatch-lr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roomCode: room.roomCode,
      casterSocketId: dmMember?.socketId || '',
      casterClientId: dmMember?.clientId,
      sourceName: opts.sourceName,
      effectName: opts.effectName,
      saveAbility: opts.saveAbility,
      saveDc: opts.saveDc,
      damageExpr: opts.pendingDamage && opts.pendingDamage > 0 ? String(opts.pendingDamage) : undefined,
      damageType: opts.damageType,
      saveHalfOnSuccess: Boolean(opts.saveHalfOnSuccess),
      applyConditionOnFail: opts.applyConditionOnFail,
      resolved: false,
      targets: [
        {
          combatantId: target.id,
          name: target.name,
          type: target.type,
          status: 'failed',
          rollTotal: monRollTotal,
          autoFailReason: saveCheck.autoFail,
          magicResistanceAdv: Boolean(target.magicResistance || target.statBlock?.magicResistance),
        },
      ],
      createdAt: Date.now(),
    };
    if (opts.applyConditionOnFail) {
      applyConditionRespectingImmunity(io, room, target, opts.applyConditionOnFail, opts.effectName);
    }
    saveBatchStore.set(singleBatch.id, singleBatch);
    pruneStores();
    emitSaveBatchUpdate(io, room, singleBatch);
    return;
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

  // Apply condition on fail (respecting conditionImmunities!)
  if (!success && opts.applyConditionOnFail) {
    const applied = applyConditionRespectingImmunity(
      io,
      room,
      target,
      opts.applyConditionOnFail,
      opts.effectName
    );
    if (applied) {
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
}

/**
 * V25: Counterspell true negation — cancels any pending SaveBatch initiated by `casterName`
 * in the last 20 seconds so targets' save popups/damage resolution immediately stop!
 */
export function cancelRecentSaveBatchesByCaster(
  io: Server,
  room: ServerRoomState,
  casterName?: string
): number {
  const now = Date.now();
  let cancelled = 0;
  for (const batch of saveBatchStore.values()) {
    if (batch.roomCode !== room.roomCode || batch.resolved) continue;
    if (now - batch.createdAt > 20_000) continue;
    if (casterName && batch.sourceName !== casterName) continue;
    batch.resolved = true;
    emitSaveBatchUpdate(io, room, batch);
    cancelled += 1;
  }
  return cancelled;
}

/**
 * V25: Evaluates all persistent MapHazardZones for `target` on movement entry or turn start:
 * - Syncs Silence zone (`沉默` condition) automatically
 * - Triggers Spirit Guardians, Web, Grease, Wall of Fire, Hunger of Hadar saving throws & damage!
 */
export function triggerHazardZonesForCombatant(
  io: Server,
  room: ServerRoomState,
  target: Combatant,
  phase: 'enter' | 'turn_start' | 'turn_end'
): void {
  const zones = room.battleMap.hazardZones || [];
  if (zones.length === 0) return;
  if ((target.hp ?? 0) <= 0 || target.banished) return;

  const targetTok = findTokenForCombatant(target, room.battleMap.tokens);
  if (!targetTok) return;

  let insideSilence = false;
  for (const z of zones) {
    const inside = isTokenInsideHazardZone5e(targetTok, z, room.battleMap, room.combat.combatants);
    if (!inside) continue;

    if (z.silences) {
      insideSilence = true;
    }

    // PHB p.251 Hunger of Hadar:
    // - Start of turn: automatic 2d6 COLD damage (no save)
    // - End of turn: DEX save or take 2d6 ACID damage (0 on success)
    // - Entry: no damage (only darkness/difficult terrain)
    if (z.kind === 'hunger_of_hadar') {
      if (phase === 'turn_start') {
        const coldParsed = tryRollDiceExpression(z.damageExpr || '2d6');
        if (coldParsed.ok && coldParsed.result.total > 0) {
          appendLog(io, room, {
            id: `hz-hoh-cold-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: target.isHidden ? 'dm' : 'public',
            senderName: z.casterName || z.name,
            senderRole: 'DM',
            title: `持续领域【${z.name}】· 回合开始必受寒冷伤害`,
            roll: coldParsed.result,
            meta: { damageType: '寒冷' },
          });
          applyHpDeltaToCombatant(
            io,
            room,
            target,
            -coldParsed.result.total,
            `寒冷伤害（${z.name}·回合开始）`,
            { damageType: '寒冷' }
          );
        }
      } else if (phase === 'turn_end') {
        const acidParsed = tryRollDiceExpression('2d6');
        if (acidParsed.ok && acidParsed.result.total > 0) {
          appendLog(io, room, {
            id: `hz-hoh-acid-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: target.isHidden ? 'dm' : 'public',
            senderName: z.casterName || z.name,
            senderRole: 'DM',
            title: `持续领域【${z.name}】· 回合结束强酸伤害`,
            roll: acidParsed.result,
            meta: { damageType: '强酸' },
          });
          resolveTargetSavingThrow(io, room, target, {
            sourceName: z.casterName || z.name,
            effectName: `${z.name}（回合结束强酸触须）`,
            saveAbility: 'dex',
            saveDc: z.saveDc || 13,
            pendingDamage: acidParsed.result.total,
            damageType: '强酸',
            saveHalfOnSuccess: false,
          });
        }
      }
      continue;
    }

    // Other hazard zones only trigger on enter or turn_start
    if (phase === 'turn_end') continue;

    const targetSide: 'party' | 'monster' = target.type === 'monster' ? 'monster' : 'party';
    if (z.kind === 'spirit_guardians' && z.casterSide && z.casterSide === targetSide) {
      continue;
    }
    // PHB p.278: Spirit Guardians / Moonbeam triggers at most once per turn per creature!
    const turnStamp = `${room.combat.round}:${room.combat.activeTurnIndex}`;
    if (z.kind === 'spirit_guardians' || /月华之光|moonbeam/i.test(z.name)) {
      if (!target.hazardZoneTriggeredTurn) target.hazardZoneTriggeredTurn = {};
      if (target.hazardZoneTriggeredTurn[z.id] === turnStamp) {
        continue;
      }
      target.hazardZoneTriggeredTurn[z.id] = turnStamp;
    }
    if (z.casterCombatantId === target.id && z.kind === 'spirit_guardians') {
      continue;
    }

    if (z.saveAbility && z.saveDc) {
      let dmgRoll: ReturnType<typeof rollDiceExpression> | undefined;
      if (z.damageExpr) {
        const parsed = tryRollDiceExpression(z.damageExpr);
        if (parsed.ok) {
          dmgRoll = parsed.result;
        }
      }
      if (dmgRoll) {
        appendLog(io, room, {
          id: `hz-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: z.casterName || z.name,
          senderRole: 'DM',
          title: `持续领域【${z.name}】· ${phase === 'enter' ? '进入触发' : '回合开始触发'}`,
          roll: dmgRoll,
        });
      }
      resolveTargetSavingThrow(io, room, target, {
        sourceName: z.casterName || z.name,
        effectName: `${z.name}（${phase === 'enter' ? '进入领域' : '回合开始'}）`,
        saveAbility: z.saveAbility,
        saveDc: z.saveDc,
        pendingDamage: dmgRoll?.total,
        damageType: z.damageType,
        saveHalfOnSuccess: z.saveHalfOnSuccess,
        applyConditionOnFail: z.applyConditionOnFail as ConditionTag | undefined,
      });
    }
  }

  const hadSilence = target.conditions.includes('沉默');
  if (insideSilence && !hadSilence) {
    applyConditionRespectingImmunity(io, room, target, '沉默', '沉默术领域');
  } else if (!insideSilence && hadSilence && zones.some((z) => z.silences)) {
    target.conditions = target.conditions.filter((t) => t !== '沉默');
    syncMemberFromCombatant(io, room, target);
    broadcastCombat(io, room);
    if (target.type === 'pc' && target.ownerClientId) {
      const m = room.members[target.ownerClientId];
      if (m?.socketId) {
        io.to(m.socketId).emit('character:condition-delta', {
          add: [],
          remove: ['沉默'],
          conditions: target.conditions,
        });
      }
    }
  }
}
