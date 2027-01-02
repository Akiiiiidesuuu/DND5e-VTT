import type { Server, Socket } from 'socket.io';
import {
  allocateMonsterInstanceNames,
  applyHalflingLuckyToRoll5e,
  calcTokenDistanceFt,
  canCreatureSeeTarget5e,
  cloneMonsterStatBlock,
  computeConcentrationDc,
  computeHealthTier,
  createDefaultTurnEconomy,
  FACTION_META,
  findSrdMonsterById,
  findTokenForCombatant,
  getCharacterFeatsAndInvocations5e,
  getCombatantPassivePerception5e,
  getDestroyUndeadMaxCr5e,
  getEffectiveFaction,
  getExhaustionEffects5e,
  getPrimaryClassLevel5e,
  getRacialPassives5e,
  getRacialResistances5e,
  INCAPACITATING_CONDITIONS,
  inferMonsterMeleeReachFt,
  inferMonsterSizeInCells,
  initMonsterSpellSlots,
  isCombatantDead,
  isCombatantHostileToParty,
  isCreatureUndead5e,
  isTargetAllyOf,
  parseCrNumber5e,
  resolveMonsterStatBlock,
  rollDiceExpression,
  tryRollDiceExpression,
  snapTokenCoordToGrid5e,
  type AbilityKey,
  type AdvantageMode,
  type AoeTemplateGeometry,
  type Combatant,
  type ConditionTag,
  type CoverLevel,
  type CustomBuff,
  type DeathSavesState,
  type FactionType,
  type InventoryItem,
  type MapToken,
  type MonsterAction,
  type MonsterStatBlock,
  type ReactionSpellKind,
  type ReactionSpellWindow,
  type RollResult,
  type ServerRoomState,
  type WildShapeFormState,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  applyExhaustionLevelEffects,
  broadcastCombat,
  broadcastKnownNpcs,
  broadcastMap,
  broadcastMembers,
  canSessionControlCombatant,
  clearConcentrationLinks,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  requireDm,
  resyncSilenceZones,
  syncCombatantSheetTraits,
  syncMemberFromCombatant,
} from './helpers.js';
import {
  applyHpDeltaToCombatant,
  cancelRecentSaveBatchesByCaster,
  collectAoeCombatantIds,
  getEffectiveAc,
  resolveTargetSavingThrow,
  rollbackRecentDamageForShield,
  triggerHazardZonesForCombatant,
} from '../utils/combatResolution.js';

function sortCombatantsDesc(combatants: Combatant[], activeId?: string): number {
  combatants.sort((a, b) => {
    const ia = a.initiative ?? -999;
    const ib = b.initiative ?? -999;
    if (ib !== ia) return ib - ia;
    return b.initBonus - a.initBonus;
  });
  // Keep pre-combat prep state (-1) until DM explicitly starts combat via combat:next-turn!
  if (!activeId) return -1;
  return combatants.findIndex((c) => c.id === activeId);
}

function resetCombatantTurnEconomy(io: Server, room: ServerRoomState, c: Combatant): void {
  const baseMaxMove = c.turnEconomy?.maxMovement || c.statBlock?.speed || 30;
  const exh = getExhaustionEffects5e(c.exhaustion);
  const effectiveMoveBase = exh.speedZero
    ? 0
    : exh.speedHalved
      ? Math.max(5, Math.floor(baseMaxMove / 2))
      : baseMaxMove;
  const effectiveMoveRaw = c.hasteActive ? effectiveMoveBase * 2 : effectiveMoveBase;
  const effectiveMoveSlowed = c.slowedActive
    ? Math.max(5, Math.floor(effectiveMoveRaw / 2))
    : effectiveMoveRaw;
  // V28: Water Elemental Freeze reduces speed by 20ft until end of next turn!
  const effectiveMove = c.waterElementalFrozen
    ? Math.max(0, effectiveMoveSlowed - 20)
    : effectiveMoveSlowed;
  if (c.waterElementalFrozen) {
    c.waterElementalFrozen = false;
  }
  const immobilized = c.conditions.some((t) =>
    (['束缚', '麻痹', '昏迷', '眩晕', '被擒抱', '石化'] as ConditionTag[]).includes(t)
  );
  if (c.surprised || c.conditions.includes('受惊')) {
    // 5e PHB p.189 Surprise: cannot move, take actions, or take reactions until after first turn ends!
    c.turnEconomy = {
      actions: 0,
      maxActions: 0,
      bonusActions: 0,
      maxBonusActions: 0,
      reactions: 0,
      maxReactions: 0,
      movementRemaining: 0,
      maxMovement: baseMaxMove,
    };
    appendLog(io, room, {
      id: `surp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: c.isHidden ? 'dm' : 'public',
      senderName: '突袭受惊',
      senderRole: 'DM',
      content: `😲【${c.name}】首轮处于【受惊】状态，本回合无法移动或行动（本回合结束后将恢复反应能力）！`,
    });
  } else if (c.hasteLethargy) {
    // 5e PHB p.250 Haste Lethargy: cannot move or take actions until after next turn!
    c.turnEconomy = {
      actions: 0,
      maxActions: 0,
      bonusActions: 0,
      maxBonusActions: 0,
      reactions: 0,
      maxReactions: 0,
      movementRemaining: 0,
      maxMovement: baseMaxMove,
    };
    appendLog(io, room, {
      id: `haste-leth-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: c.isHidden ? 'dm' : 'public',
      senderName: '加速虚弱',
      senderRole: 'DM',
      content: `😮‍💨【${c.name}】受【加速术】结束后的虚弱反噬，本回合无法移动或采取任何动作！`,
    });
  } else {
    const turnActions = c.hasteActive ? 2 : 1;
    const turnReactions = c.slowedActive ? 0 : 1;
    c.turnEconomy = {
      actions: turnActions,
      maxActions: turnActions,
      bonusActions: 1,
      maxBonusActions: 1,
      reactions: turnReactions,
      maxReactions: turnReactions,
      movementRemaining: immobilized ? 0 : effectiveMove,
      maxMovement: baseMaxMove,
    };
  }
  if (c.legendaryActions && c.legendaryActions.max > 0) {
    c.legendaryActions.current = c.legendaryActions.max;
  }
  c.multiattackRemaining = 0;
  c.mobileAttackedTargetIds = [];
  c.dashedThisTurn = false;
  c.bonusLeveledSpellCast = false;
  c.actionLeveledSpellCast = false;
  c.disengaged = false;
  c.readiedAction = false;
  c.readiedTrigger = undefined;
  c.readiedSpellId = undefined;
  c.readiedSpellLevel = undefined;
  c.recklessUntilNextTurn = false;
  c.noHealUntilNextTurn = false;
  c.absorbElementsResistance = undefined;
  if (c.spiritualWeaponActive) {
    c.spiritualWeaponActive.remainingRounds -= 1;
    if (c.spiritualWeaponActive.remainingRounds <= 0) {
      c.spiritualWeaponActive = undefined;
    }
  }

  // 5e Help lasts until the start of the helper's next turn
  for (const other of room.combat.combatants) {
    if (other.helpedBy?.combatantId === c.id) {
      other.helpedBy = undefined;
    }
    if (other.helpedCheckBy?.combatantId === c.id) {
      other.helpedCheckBy = undefined;
    }
  }

  let pcSynced = false;
  // PHB p.192: Dodge ends at start of your next turn (sync removal back to PC client!)
  if (c.conditions.includes('回避')) {
    c.conditions = c.conditions.filter((t) => t !== '回避');
    pcSynced = true;
    if (c.type === 'pc' && c.ownerClientId) {
      const member = room.members[c.ownerClientId];
      if (member?.socketId) {
        io.to(member.socketId).emit('character:condition-delta', {
          add: [],
          remove: ['回避'],
          conditions: c.conditions,
        });
      }
    }
  }

  // PHB p.275: Shield (+5 temp AC) expires at start of caster's next turn
  if (c.tempAcBonus && c.tempAcBonus !== 0) {
    c.tempAcBonus = 0;
    pcSynced = true;
    if (c.type === 'pc' && c.ownerClientId) {
      const member = room.members[c.ownerClientId];
      if (member?.socketId) {
        io.to(member.socketId).emit('character:temp-ac-cleared', {
          reason: '你的回合开始，护盾术临时 AC (+5) 已自动到期恢复',
        });
      }
    }
  }

  if (pcSynced && c.type === 'pc' && c.ownerClientId) {
    syncMemberFromCombatant(io, room, c);
  }
}

export function registerCombatHandlers(io: Server, socket: Socket): void {
  const applyPcHalflingLucky = (
    room: ServerRoomState,
    roll: RollResult,
    ownerClientId: string | undefined,
    actorName: string,
    visibility: 'public' | 'dm' = 'public'
  ) => {
    if (!ownerClientId) return;
    const member = room.members[ownerClientId];
    const race = member?.characterSheet?.race || member?.characterSummary?.race;
    const lucky = applyHalflingLuckyToRoll5e(roll, race, actorName);
    if (lucky.rerolled && lucky.note) {
      appendLog(io, room, {
        id: `lucky-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility,
        senderName: '种族被动',
        senderRole: 'PL',
        content: lucky.note,
      });
    }
  };
  socket.on(
    'combat:add-combatant',
    (payload: {
      name: string;
      type: 'pc' | 'npc' | 'monster';
      faction?: FactionType;
      factionGroup?: string;
      ownerClientId?: string;
      initBonus: number;
      initiative?: number;
      hp?: number;
      maxHp?: number;
      ac?: number;
      speed?: number;
      conditions?: ConditionTag[];
      surprised?: boolean;
      entityId?: string;
      rollNow?: boolean;
      isHidden?: boolean;
      wildShapeForm?: WildShapeFormState | null;
      statBlock?: MonsterStatBlock;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.name) return;
      const { room, session } = ctx;

      const isDm = session.role === 'DM';
      const type = isDm ? payload.type : 'pc';
      const effectiveOwnerId =
        type === 'pc'
          ? isDm && payload.ownerClientId
            ? payload.ownerClientId
            : session.clientId
          : undefined;
      const ownerMember =
        type === 'pc' && effectiveOwnerId ? room.members[effectiveOwnerId] : undefined;
      const ownerSummary = ownerMember?.characterSummary;

      const initBonus =
        type === 'pc' && ownerSummary?.initBonus !== undefined
          ? ownerSummary.initBonus
          : Number.isFinite(payload.initBonus)
            ? payload.initBonus
            : 0;
      let initiative: number | null =
        typeof payload.initiative === 'number' && Number.isFinite(payload.initiative)
          ? payload.initiative
          : null;

      if (payload.rollNow) {
        const expr = `1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`;
        const roll = rollDiceExpression(expr);
        if (type === 'pc') {
          applyPcHalflingLucky(room, roll, effectiveOwnerId, payload.name, 'public');
        }
        initiative = roll.total;
        appendLog(io, room, {
          id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: type === 'monster' && payload.isHidden ? 'dm' : 'public',
          senderName: payload.name,
          senderRole: session.role,
          title: '先攻检定',
          roll,
        });
      }

      const maxHp =
        type === 'pc' && ownerSummary?.maxHp !== undefined
          ? ownerSummary.maxHp
          : payload.maxHp ?? payload.hp ?? 10;
      const hp =
        type === 'pc' && ownerSummary?.hp !== undefined
          ? ownerSummary.hp
          : payload.hp ?? maxHp;
      const resolvedAc =
        type === 'pc' && ownerSummary?.ac !== undefined
          ? ownerSummary.ac
          : payload.ac ?? 12;

      // Auto-resolve SRD monster/NPC stat block if DM adds any monster or NPC
      const resolvedStatBlock =
        isDm && (type === 'monster' || type === 'npc')
          ? resolveMonsterStatBlock({
              id: `mon-${Date.now()}`,
              name: payload.name,
              hp,
              maxHp,
              ac: payload.ac,
              initBonus,
              statBlock: payload.statBlock,
            })
          : undefined;

      const speed =
        type === 'pc' && ownerSummary?.speed !== undefined
          ? ownerSummary.speed
          : payload.speed ?? resolvedStatBlock?.speed ?? 30;

      const rawWs =
        type === 'pc'
          ? payload.wildShapeForm !== undefined
            ? payload.wildShapeForm
            : ownerMember?.characterSheet?.wildShapeForm ?? null
          : null;
      const ownerWildShape = rawWs ? { ...rawWs } : null;
      if (type === 'pc' && ownerMember?.characterSheet && ownerWildShape) {
        ownerMember.characterSheet.wildShapeForm = { ...ownerWildShape };
      }
      const ownerBuffs = ownerSummary?.customBuffs
        ? ownerSummary.customBuffs.map((b) => ({ ...b }))
        : ownerMember?.characterSheet?.customBuffs
          ? ownerMember.characterSheet.customBuffs.map((b) => ({ ...b }))
          : [];

      // Prevent duplicate PC entries when a PL clicks "Join Combat" (or DM right-clicks PC token) twice: update & reroll existing entry!
      if (type === 'pc' && effectiveOwnerId) {
        const existingPc = room.combat.combatants.find(
          (c) => c.type === 'pc' && c.ownerClientId === effectiveOwnerId
        );
        if (existingPc) {
          existingPc.name = ownerSummary?.name || payload.name;
          existingPc.initBonus = initBonus;
          if (initiative !== null) existingPc.initiative = initiative;
          existingPc.hp = hp;
          existingPc.maxHp = maxHp;
          existingPc.ac = resolvedAc;
          existingPc.meleeReachFt = ownerSummary?.meleeReachFt ?? existingPc.meleeReachFt ?? 5;
          if (ownerWildShape !== null) {
            existingPc.wildShapeForm = ownerWildShape;
          }
          existingPc.healthTier = computeHealthTier(hp, maxHp);
          const activeId =
            room.combat.activeTurnIndex >= 0
              ? room.combat.combatants[room.combat.activeTurnIndex]?.id
              : undefined;
          if (initiative !== null) {
            room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
          }
          broadcastCombat(io, room);
          return;
        }
      }

      const combatant: Combatant = {
        id: `cmb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: type === 'pc' && ownerSummary?.name ? ownerSummary.name : payload.name,
        type,
        faction: isDm
          ? payload.faction || (type === 'monster' ? 'hostile' : type === 'npc' ? 'neutral' : 'ally')
          : 'ally',
        factionGroup: isDm ? payload.factionGroup?.trim() || undefined : undefined,
        ownerClientId: effectiveOwnerId,
        entityId: payload.entityId,
        initiative,
        initBonus,
        hp,
        maxHp,
        tempHp: ownerSummary?.tempHp ?? 0,
        ac: resolvedAc,
        tempAcBonus: ownerSummary?.tempAcBonus ?? 0,
        hasEvasion: ownerSummary?.hasEvasion ?? Boolean(resolvedStatBlock?.hasEvasion),
        meleeReachFt:
          type === 'monster' || type === 'npc'
            ? inferMonsterMeleeReachFt(resolvedStatBlock?.actions)
            : ownerSummary?.meleeReachFt ?? 5,
        resistances: resolvedStatBlock?.resistances
          ? [...resolvedStatBlock.resistances]
          : ownerSummary?.resistances
            ? [...ownerSummary.resistances]
            : undefined,
        immunities: resolvedStatBlock?.immunities
          ? [...resolvedStatBlock.immunities]
          : ownerSummary?.immunities
            ? [...ownerSummary.immunities]
            : undefined,
        vulnerabilities: resolvedStatBlock?.vulnerabilities
          ? [...resolvedStatBlock.vulnerabilities]
          : ownerSummary?.vulnerabilities
            ? [...ownerSummary.vulnerabilities]
            : undefined,
        damageAbsorption: resolvedStatBlock?.damageAbsorption
          ? [...resolvedStatBlock.damageAbsorption]
          : undefined,
        conditionImmunities: resolvedStatBlock?.conditionImmunities
          ? [...resolvedStatBlock.conditionImmunities]
          : undefined,
        magicResistance: resolvedStatBlock?.magicResistance,
        legendaryResistances: resolvedStatBlock?.legendaryResistancesMax
          ? {
              current: resolvedStatBlock.legendaryResistancesMax,
              max: resolvedStatBlock.legendaryResistancesMax,
            }
          : undefined,
        legendaryActions: resolvedStatBlock?.legendaryActionsMax
          ? {
              current: resolvedStatBlock.legendaryActionsMax,
              max: resolvedStatBlock.legendaryActionsMax,
            }
          : undefined,
        cover: ownerSummary?.cover ?? 'none',
        exhaustion: ownerSummary?.exhaustion ?? 0,
        healthTier: computeHealthTier(hp, maxHp),
        conditions:
          isDm && Array.isArray(payload.conditions) && payload.conditions.length > 0
            ? payload.conditions
            : (ownerSummary?.conditions as ConditionTag[] | undefined) || [],
        surprised:
          isDm && (payload.surprised || payload.conditions?.includes('受惊')) ? true : undefined,
        isHidden: isDm ? Boolean(payload.isHidden) : false,
        turnEconomy: (() => {
          const eco = createDefaultTurnEconomy(ownerWildShape ? ownerWildShape.speed : speed);
          if (isDm && (payload.surprised || payload.conditions?.includes('受惊'))) {
            eco.reactions = 0;
            eco.maxReactions = 0;
          }
          return eco;
        })(),
        statBlock: resolvedStatBlock,
        rechargingActions: {},
        monsterSpellSlots: initMonsterSpellSlots(resolvedStatBlock),
        regenSuppressed: false,
        wildShapeForm: ownerWildShape,
        customBuffs: ownerBuffs,
      };
      if (type === 'pc' && ownerMember?.characterSheet) {
        syncCombatantSheetTraits(combatant, ownerMember.characterSheet);
      }

      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;
      room.combat.combatants.push(combatant);
      if (initiative !== null) {
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }

      broadcastCombat(io, room);
    }
  );

  socket.on('combat:roll-initiative', (payload?: { combatantId?: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;

    // V24: Prevent PLs from endlessly re-rolling initiative once combat has started!
    if (session.role !== 'DM' && room.combat.activeTurnIndex >= 0) {
      socket.emit('error:toast', { message: '🚫 战斗已经开始，仅 DM 可调整或重投先攻' });
      return;
    }

    const targetId = payload?.combatantId;
    const targets = targetId
      ? room.combat.combatants.filter((c) => c.id === targetId)
      : session.role === 'DM'
        ? room.combat.combatants
        : room.combat.combatants.filter((c) => c.ownerClientId === session.clientId);

    if (targets.length === 0) return;

    const activeId =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]?.id
        : undefined;

    for (const c of targets) {
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) continue;
      const expr = `1d20${c.initBonus >= 0 ? `+${c.initBonus}` : c.initBonus}`;
      const member = c.ownerClientId ? room.members[c.ownerClientId] : undefined;
      const sheet = member?.characterSheet;
      const feralInstinct =
        Boolean(sheet && /野蛮人|barbarian/i.test(sheet.className || '') && sheet.level >= 7) &&
        !c.conditions.some((t) => ['昏迷', '麻痹', '眩晕', '石化', '失能'].includes(t));
      const hasInitDisadv =
        (c.exhaustion || 0) >= 1 || c.conditions.includes('中毒') || c.conditions.includes('恐慌');
      const initAdv: 'normal' | 'advantage' | 'disadvantage' =
        feralInstinct && hasInitDisadv
          ? 'normal'
          : feralInstinct
            ? 'advantage'
            : hasInitDisadv
              ? 'disadvantage'
              : 'normal';
      const roll = rollDiceExpression(expr, initAdv);
      if (c.type === 'pc') {
        applyPcHalflingLucky(room, roll, c.ownerClientId, c.name, c.isHidden ? 'dm' : 'public');
      }
      c.initiative = roll.total;
      appendLog(io, room, {
        id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: c.isHidden ? 'dm' : 'public',
        senderName: c.name,
        senderRole: c.type === 'pc' ? 'PL' : 'DM',
        title: `先攻检定${initAdv === 'advantage' ? '（野性本能优势）' : initAdv === 'disadvantage' ? '（状态/力竭劣势）' : ''}`,
        roll,
      });
    }

    room.combat.activeTurnIndex = sortCombatantsDesc(
      room.combat.combatants,
      room.combat.activeTurnIndex >= 0 ? activeId : undefined
    );
    broadcastCombat(io, room);
  });

  socket.on(
    'combat:update-combatant',
    (payload: {
      combatantId: string;
      patch: Partial<{
        name: string;
        initiative: number | null;
        hp: number;
        maxHp: number;
        tempHp: number;
        ac: number;
        conditions: ConditionTag[];
        surprised: boolean;
        isHidden: boolean;
        faction: FactionType;
        factionGroup: string;
      }>;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;

      const combatant = room.combat.combatants.find((c) => c.id === payload.combatantId);
      if (!combatant) return;

      if (session.role !== 'DM' && combatant.ownerClientId !== session.clientId) {
        socket.emit('error:toast', { message: '仅 DM 或本人可修改该战斗单位' });
        return;
      }

      // V23 Security Guard: PLs cannot directly mutate HP/MaxHP/TempHP/AC/Initiative via Initiative Tracker!
      if (
        session.role !== 'DM' &&
        (payload.patch.hp !== undefined ||
          payload.patch.maxHp !== undefined ||
          payload.patch.tempHp !== undefined ||
          payload.patch.ac !== undefined ||
          payload.patch.initiative !== undefined)
      ) {
        socket.emit('error:toast', {
          message: '🚫 仅 DM 可在先攻栏直接修改生命值、护甲等级与先攻值',
        });
        return;
      }

      const oldHp = combatant.hp;
      const wasConcentrating = combatant.conditions.includes('专注');

      // V21 Wild Shape Guard: if DM/PL clicks -1/-5 on InitiativeTracker while Druid is in Wild Shape,
      // route negative HP deltas through applyHpDeltaToCombatant so Beast HP absorbs damage & reverts to humanoid!
      if (
        payload.patch.hp !== undefined &&
        oldHp !== undefined &&
        payload.patch.hp < oldHp &&
        combatant.wildShapeForm
      ) {
        const dmgDelta = payload.patch.hp - oldHp;
        applyHpDeltaToCombatant(
          io,
          room,
          combatant,
          dmgDelta,
          session.role === 'DM' ? 'DM 先攻表扣血' : '先攻表扣血',
          { ignoreModifiers: true }
        );
        // Apply any other non-HP fields in the same patch if present
        if (payload.patch.name !== undefined) combatant.name = payload.patch.name;
        if (payload.patch.initiative !== undefined) combatant.initiative = payload.patch.initiative;
        if (payload.patch.conditions !== undefined) {
        if (session.role === 'DM' && combatant.type !== 'pc') {
          const prevSet = new Set(combatant.conditions);
          const immSet = new Set<string>([
            ...(combatant.conditionImmunities || []),
            ...(combatant.statBlock?.conditionImmunities || []),
          ]);
          const addedImmune = payload.patch.conditions.filter(
            (cond) => !prevSet.has(cond) && immSet.has(cond)
          );
          if (addedImmune.length > 0) {
            socket.emit('error:toast', {
              message: `⚠️ 提示：【${combatant.name}】规则上免疫【${addedImmune.join('、')}】状态（已按 DM 手动裁决强制挂载）`,
            });
          }
        }
        combatant.conditions = [...payload.patch.conditions];
      }
        if (session.role === 'DM' && payload.patch.faction !== undefined) {
        combatant.faction = payload.patch.faction;
        const linkedTok = findTokenForCombatant(combatant, room.battleMap.tokens);
        if (linkedTok) {
          linkedTok.faction = payload.patch.faction;
          broadcastMap(io, room);
        }
      }
      if (session.role === 'DM' && payload.patch.factionGroup !== undefined) {
        combatant.factionGroup = payload.patch.factionGroup.trim() || undefined;
        const linkedTok = findTokenForCombatant(combatant, room.battleMap.tokens);
        if (linkedTok) {
          linkedTok.factionGroup = combatant.factionGroup;
          broadcastMap(io, room);
        }
      }
      if (session.role === 'DM' && payload.patch.isHidden !== undefined) {
          combatant.isHidden = payload.patch.isHidden;
          const tok = findTokenForCombatant(combatant, room.battleMap.tokens);
          if (tok && tok.isHidden !== combatant.isHidden) {
            tok.isHidden = combatant.isHidden;
            broadcastMap(io, room);
          }
        }
        broadcastCombat(io, room);
        return;
      }

      if (payload.patch.name !== undefined) combatant.name = payload.patch.name;
      if (payload.patch.initiative !== undefined) combatant.initiative = payload.patch.initiative;
      if (payload.patch.hp !== undefined) combatant.hp = Math.max(0, payload.patch.hp);
      if (payload.patch.maxHp !== undefined) combatant.maxHp = Math.max(1, payload.patch.maxHp);
      if (payload.patch.tempHp !== undefined) combatant.tempHp = Math.max(0, payload.patch.tempHp);
      if (payload.patch.ac !== undefined) combatant.ac = payload.patch.ac;
      if (payload.patch.conditions !== undefined) {
        if (session.role === 'DM' && combatant.type !== 'pc') {
          const prevSet = new Set(combatant.conditions);
          const immSet = new Set<string>([
            ...(combatant.conditionImmunities || []),
            ...(combatant.statBlock?.conditionImmunities || []),
          ]);
          const addedImmune = payload.patch.conditions.filter(
            (cond) => !prevSet.has(cond) && immSet.has(cond)
          );
          if (addedImmune.length > 0) {
            socket.emit('error:toast', {
              message: `⚠️ 提示：【${combatant.name}】规则上免疫【${addedImmune.join('、')}】状态（已按 DM 手动裁决强制挂载）`,
            });
          }
        }
        combatant.conditions = [...payload.patch.conditions];
      }
      if (session.role === 'DM' && (payload.patch.surprised !== undefined || payload.patch.conditions !== undefined)) {
        const wantsSurp =
          payload.patch.surprised !== undefined
            ? Boolean(payload.patch.surprised)
            : combatant.conditions.includes('受惊');
        const ownerSheet =
          combatant.type === 'pc' && combatant.ownerClientId
            ? room.members[combatant.ownerClientId]?.characterSheet
            : undefined;
        const hasAlertFeat = Boolean(ownerSheet && getCharacterFeatsAndInvocations5e(ownerSheet).alert);
        if (wantsSurp && hasAlertFeat) {
          combatant.surprised = false;
          combatant.conditions = combatant.conditions.filter((t) => t !== '受惊');
          socket.emit('error:toast', {
            message: `⚡【${combatant.name}】拥有【警觉】专长，清醒时免疫【受惊】！`,
          });
        } else {
          combatant.surprised = wantsSurp;
          if (wantsSurp && !combatant.conditions.includes('受惊')) {
            combatant.conditions = [...combatant.conditions, '受惊'];
          } else if (!wantsSurp) {
            combatant.conditions = combatant.conditions.filter((t) => t !== '受惊');
          }
          if (combatant.turnEconomy) {
            if (wantsSurp) {
              combatant.turnEconomy.reactions = 0;
              combatant.turnEconomy.maxReactions = 0;
            } else if (!combatant.slowedActive && combatant.turnEconomy.maxReactions === 0) {
              combatant.turnEconomy.reactions = 1;
              combatant.turnEconomy.maxReactions = 1;
            }
          }
        }
      }
      if (session.role === 'DM' && payload.patch.faction !== undefined) {
        combatant.faction = payload.patch.faction;
        const linkedTok = findTokenForCombatant(combatant, room.battleMap.tokens);
        if (linkedTok) {
          linkedTok.faction = payload.patch.faction;
          broadcastMap(io, room);
        }
      }
      if (session.role === 'DM' && payload.patch.factionGroup !== undefined) {
        combatant.factionGroup = payload.patch.factionGroup.trim() || undefined;
        const linkedTok = findTokenForCombatant(combatant, room.battleMap.tokens);
        if (linkedTok) {
          linkedTok.factionGroup = combatant.factionGroup;
          broadcastMap(io, room);
        }
      }
      if (session.role === 'DM' && payload.patch.isHidden !== undefined) {
        combatant.isHidden = payload.patch.isHidden;
        // V21: Bidirectionally sync linked BattleMap token visibility!
        const linkedTok = findTokenForCombatant(combatant, room.battleMap.tokens);
        if (linkedTok && linkedTok.isHidden !== combatant.isHidden) {
          linkedTok.isHidden = combatant.isHidden;
          broadcastMap(io, room);
        }
      }

      // 5e Automatic Condition Rules:
      // 1) Incapacitating conditions (昏迷/麻痹/眩晕) immediately break 专注
      const condSet = new Set<ConditionTag>(combatant.conditions);
      if (INCAPACITATING_CONDITIONS.some((inc) => condSet.has(inc))) {
        condSet.delete('专注');
      }

      // 2) Dropping to 0 HP automatically applies 昏迷 + 倒地 and breaks 专注; healing > 0 removes 昏迷
      let hpBrokeConcentration = false;
      if (oldHp !== undefined && combatant.hp !== undefined) {
        if (oldHp > 0 && combatant.hp === 0) {
          condSet.add('昏迷');
          condSet.add('倒地');
          if (condSet.delete('专注')) hpBrokeConcentration = true;
        } else if (oldHp === 0 && combatant.hp > 0) {
          condSet.delete('昏迷');
        }
      }
      combatant.conditions = Array.from(condSet);

      // Keep owning player's Character Sheet AND Online Members summary in sync!
      if (combatant.ownerClientId) {
        syncMemberFromCombatant(io, room, combatant);
        const ownerMember = room.members[combatant.ownerClientId];
        if (ownerMember?.socketId) {
          const hpChanged =
            payload.patch.hp !== undefined ||
            payload.patch.maxHp !== undefined ||
            payload.patch.tempHp !== undefined;
          if (hpChanged) {
            const hpDelta =
              oldHp !== undefined && combatant.hp !== undefined ? combatant.hp - oldHp : 0;
            io.to(ownerMember.socketId).emit('character:hp-synced', {
              hp: combatant.hp ?? 0,
              maxHp: payload.patch.maxHp !== undefined ? combatant.maxHp : undefined,
              tempHp: combatant.tempHp ?? 0,
              conditions: combatant.conditions,
              delta: hpDelta,
              reason: session.role === 'DM' ? 'DM 在先攻表调整生命值' : '先攻表调整生命值',
            });
          } else if (payload.patch.conditions !== undefined) {
            io.to(ownerMember.socketId).emit('character:condition-delta', {
              add: [],
              remove: [],
              conditions: combatant.conditions,
            });
          }
        }
      }
      if (wasConcentrating && !combatant.conditions.includes('专注')) {
        clearConcentrationLinks(io, room, combatant, '专注状态被移除');
      }

      combatant.healthTier = computeHealthTier(combatant.hp, combatant.maxHp);

      if (payload.patch.initiative !== undefined) {
        const activeId =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }

      // 5e Concentration check reminder on HP damage (if still > 0 HP; 0 HP already broke concentration)
      if (
        wasConcentrating &&
        !hpBrokeConcentration &&
        oldHp !== undefined &&
        combatant.hp !== undefined &&
        combatant.hp > 0 &&
        combatant.hp < oldHp
      ) {
        const damage = oldHp - combatant.hp;
        const dc = computeConcentrationDc(damage);
        const promptPayload = {
          targetClientId: combatant.ownerClientId,
          combatantId: combatant.id,
          characterName: combatant.name,
          damage,
          dc,
        };
        if (combatant.type === 'pc' && combatant.ownerClientId) {
          const ownerSid = room.members[combatant.ownerClientId]?.socketId;
          if (ownerSid) io.to(ownerSid).emit('concentration:prompt', promptPayload);
        } else {
          io.to(dmChannel(room.roomCode)).emit('concentration:prompt', promptPayload);
        }
        appendLog(io, room, {
          id: `conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'concentration',
          visibility: combatant.isHidden ? 'dm' : 'public',
          senderName: '规则提醒',
          senderRole: 'DM',
          title: `${combatant.name} 专注检定提醒`,
          content: `${combatant.name} 受到 ${damage} 点伤害，必须通过体质豁免（DC ${dc}）以维持专注！`,
          meta: {
            concentrationDc: dc,
            targetClientId: combatant.ownerClientId,
          },
        });
      } else if (hpBrokeConcentration) {
        appendLog(io, room, {
          id: `conc-zero-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: combatant.isHidden ? 'dm' : 'public',
          senderName: '规则提醒',
          senderRole: 'DM',
          content: `${combatant.name} 生命值归 0 陷入【昏迷】【倒地】，【专注】已自动中断！`,
        });
      }

      broadcastCombat(io, room);

      // Notify if the last living monster just dropped to 0 HP!
      if (
        combatant.type === 'monster' &&
        oldHp !== undefined &&
        oldHp > 0 &&
        combatant.hp !== undefined &&
        combatant.hp <= 0
      ) {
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
    }
  );

  socket.on('combat:remove-combatant', (payload: { combatantId: string }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload?.combatantId) return;
    const { room } = ctx;

    const idx = room.combat.combatants.findIndex((c) => c.id === payload.combatantId);
    if (idx === -1) return;

    const wasActive = room.combat.activeTurnIndex === idx;
    const [removed] = room.combat.combatants.splice(idx, 1);
    if (removed) {
      clearConcentrationLinks(io, room, removed, '已离开战场');
    }
    if (room.combat.combatants.length === 0) {
      room.combat.activeTurnIndex = -1;
      broadcastCombat(io, room);
      return;
    }

    if (wasActive) {
      // Removed the active combatant: advance properly to the next living combatant (handles round++, Lair Action, turn economy reset!)
      if (idx >= room.combat.combatants.length) {
        // Was the last combatant in the order -> wrap to new round
        room.combat.activeTurnIndex = room.combat.combatants.length - 1;
        advanceTurn(room, { skipEndingTurnLifecycle: true });
      } else {
        // Next combatant shifted into `idx`: place pointer at `idx - 1` (or -1 if idx === 0) so advanceTurn enters `idx` cleanly!
        room.combat.activeTurnIndex = idx - 1;
        advanceTurn(room, { skipEndingTurnLifecycle: true });
      }
      return;
    }

    if (room.combat.activeTurnIndex >= 0 && idx < room.combat.activeTurnIndex) {
      room.combat.activeTurnIndex = Math.max(0, room.combat.activeTurnIndex - 1);
    }

    broadcastCombat(io, room);
  });

  const advanceTurn = (room: ServerRoomState, opts?: { skipEndingTurnLifecycle?: boolean }) => {
    const count = room.combat.combatants.length;
    if (count === 0) return;

    const canReviveAtZero = (c: Combatant) =>
      c.type !== 'pc' &&
      (c.hp ?? 0) <= 0 &&
      Boolean(c.statBlock?.regeneration?.revivesAtZero) &&
      !c.regenSuppressed;
    const isDeadMonster = (c: Combatant) =>
      (c.type !== 'pc' && (c.hp ?? 0) <= 0 && !canReviveAtZero(c)) || Boolean(c.banished);

    // V24+V25: End-of-Turn Lifecycle (Surprise expiry, Haste Lethargy expiry & End-of-Turn Repeat Saves!)
    if (!opts?.skipEndingTurnLifecycle && room.combat.activeTurnIndex >= 0 && room.combat.activeTurnIndex < count) {
      const ending = room.combat.combatants[room.combat.activeTurnIndex];
      if (ending && !isDeadMonster(ending)) {
        if (ending.surprised || ending.conditions.includes('受惊')) {
          ending.surprised = false;
          ending.conditions = ending.conditions.filter((t) => t !== '受惊');
          if (ending.turnEconomy) {
            ending.turnEconomy.reactions = ending.slowedActive ? 0 : 1;
            ending.turnEconomy.maxReactions = ending.slowedActive ? 0 : 1;
          }
          syncMemberFromCombatant(io, room, ending, { broadcast: false });
          if (ending.type === 'pc' && ending.ownerClientId) {
            const m = room.members[ending.ownerClientId];
            if (m?.socketId) {
              io.to(m.socketId).emit('character:condition-delta', {
                add: [],
                remove: ['受惊'],
                conditions: ending.conditions,
              });
            }
          }
        }
        if (ending.hasteLethargy) {
          ending.hasteLethargy = false;
        }
        if (ending.endOfTurnSaves && ending.endOfTurnSaves.length > 0) {
          const remainingSaves: NonNullable<Combatant['endOfTurnSaves']> = [];
          for (const sv of ending.endOfTurnSaves) {
            if (!ending.conditions.includes(sv.condition)) continue;
            if (ending.type === 'pc' && ending.ownerClientId) {
              const member = room.members[ending.ownerClientId];
              if (member?.socketId) {
                io.to(member.socketId).emit('check:requested', {
                  id: `eotsave-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  createdAt: Date.now(),
                  requestedBy: sv.sourceName,
                  targetClientIds: [ending.ownerClientId],
                  checkKind: 'save',
                  abilityKey: sv.saveAbility,
                  label: `回合末复豁免：摆脱【${sv.condition}】`,
                  dc: sv.saveDc,
                  hideDc: false,
                  reason: `你的回合结束，可再次进行豁免以摆脱【${sv.condition}】（来源：${sv.sourceName}）`,
                  onSuccessRemoveCondition: sv.condition,
                  combatantId: ending.id,
                });
              }
              remainingSaves.push(sv);
            } else {
              // Monster/NPC automatically rolls end-of-turn repeat saving throw!
              const sb = resolveMonsterStatBlock(ending);
              const abMod = Math.floor(((sb.abilities?.[sv.saveAbility] ?? 10) - 10) / 2);
              const saveBonus = sb.savingThrows?.[sv.saveAbility] ?? abMod;
              const roll = rollDiceExpression(
                `1d20${saveBonus >= 0 ? `+${saveBonus}` : saveBonus}`,
                'normal'
              );
              const passed = roll.total >= sv.saveDc;
              appendLog(io, room, {
                id: `eot-mon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timestamp: Date.now(),
                kind: 'roll',
                visibility: ending.isHidden ? 'dm' : 'public',
                senderName: ending.name,
                senderRole: 'DM',
                title: `回合末复豁免 · 摆脱【${sv.condition}】`,
                roll,
                meta: { dcTarget: sv.saveDc, dcSuccess: passed },
              });
              if (passed) {
                ending.conditions = ending.conditions.filter((t) => t !== sv.condition);
                appendLog(io, room, {
                  id: `eot-ok-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  timestamp: Date.now(),
                  kind: 'system',
                  visibility: ending.isHidden ? 'dm' : 'public',
                  senderName: '回合末豁免',
                  senderRole: 'DM',
                  content: `🔓【${ending.name}】回合末复豁免通过（${roll.total} ≥ DC ${sv.saveDc}），成功摆脱了【${sv.condition}】！`,
                });
              } else {
                remainingSaves.push(sv);
              }
            }
          }
          ending.endOfTurnSaves = remainingSaves;
        }
        // Trigger end-of-turn persistent hazard zones (e.g. Hunger of Hadar 2d6 Acid DEX save!)
        if ((room.battleMap.hazardZones || []).length > 0 && (ending.hp ?? 1) > 0) {
          triggerHazardZonesForCombatant(io, room, ending, 'turn_end');
        }
      }
    }

    const prevActiveInit =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]?.initiative ?? 0
        : 999;
    const prevRound = room.combat.round;

    let idx = room.combat.activeTurnIndex;
    let steps = 0;
    do {
      if (idx < 0) {
        idx = 0;
      } else {
        idx += 1;
        if (idx >= count) {
          idx = 0;
          room.combat.round += 1;
        }
      }
      steps += 1;
    } while (steps < count && isDeadMonster(room.combat.combatants[idx]));

    room.combat.activeTurnIndex = idx;

    // V26 Tier-3: Boss Lair Action trigger at Initiative 20 (losing ties) once per round!
    // Also handles all-initiative >= 20 rounds by firing when wrapping to the next round!
    const lair = room.combat.lairAction;
    if (lair?.enabled) {
      const nextInit = room.combat.combatants[idx]?.initiative ?? 0;
      if (room.combat.round > prevRound && lair.lastTriggeredRound !== prevRound) {
        lair.lastTriggeredRound = prevRound;
        appendLog(io, room, {
          id: `lair-trig-prev-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '🌋 巢穴动作（先攻 20）',
          senderRole: 'DM',
          content: `⚡ 第 ${prevRound} 轮先攻 20 到达！触发首领巢穴动作：【${lair.name}】${
            lair.description ? ` — ${lair.description}` : ''
          }`,
        });
      }
      if (lair.lastTriggeredRound !== room.combat.round) {
        const crossed20SameRound =
          room.combat.round === prevRound && prevActiveInit >= 20 && nextInit < 20;
        const wrappedRoundBelow20 =
          (room.combat.round > prevRound || prevActiveInit === 999) && nextInit < 20;
        if (crossed20SameRound || wrappedRoundBelow20) {
          lair.lastTriggeredRound = room.combat.round;
          appendLog(io, room, {
            id: `lair-trig-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '🌋 巢穴动作（先攻 20）',
            senderRole: 'DM',
            content: `⚡ 第 ${room.combat.round} 轮先攻 20 到达！触发首领巢穴动作：【${lair.name}】${
              lair.description ? ` — ${lair.description}` : ''
            }`,
          });
        }
      }
    }

    const active = room.combat.combatants[room.combat.activeTurnIndex];
    if (active && !isDeadMonster(active)) {
      resetCombatantTurnEconomy(io, room, active);

      // V26 Tier-3: Swallowed victims take start-of-turn acid damage at swallower's turn start!
      for (const victim of room.combat.combatants) {
        if (victim.swallowedBy?.combatantId === active.id && (victim.hp ?? 1) > 0) {
          victim.swallowedBy.damageDealtThisTurn = 0;
          const acidRes = tryRollDiceExpression(victim.swallowedBy.acidDamageExpr || '3d6');
          const acidRoll = acidRes.ok ? acidRes.result : rollDiceExpression('3d6');
          appendLog(io, room, {
            id: `sw-acid-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: victim.isHidden && active.isHidden ? 'dm' : 'public',
            senderName: active.name,
            senderRole: 'DM',
            title: `吞咽消化 · ${victim.name} 承受${victim.swallowedBy.acidDamageType}`,
            roll: acidRoll,
            meta: { damageType: victim.swallowedBy.acidDamageType },
          });
          applyHpDeltaToCombatant(
            io,
            room,
            victim,
            -acidRoll.total,
            `${active.name} 胃酸消化`,
            { damageType: victim.swallowedBy.acidDamageType }
          );
        }
      }

      // V21: Auto-decrement timed DM/Custom Buffs at the start of bearer's turn and expire at 0 rounds!
      if (active.customBuffs && active.customBuffs.length > 0) {
        const expiredNames: string[] = [];
        const remainingBuffs: CustomBuff[] = [];
        let changed = false;
        for (const b of active.customBuffs) {
          if (b.durationMode === 'rounds' && typeof b.durationRounds === 'number') {
            const nextRem = b.durationRounds - 1;
            changed = true;
            if (nextRem <= 0) {
              expiredNames.push(b.name);
            } else {
              remainingBuffs.push({ ...b, durationRounds: nextRem });
            }
          } else {
            remainingBuffs.push(b);
          }
        }
        if (changed) {
          active.customBuffs = remainingBuffs;
          syncMemberFromCombatant(io, room, active);
          if (active.type === 'pc' && active.ownerClientId) {
            const ownerMember = room.members[active.ownerClientId];
            if (ownerMember?.socketId) {
              io.to(ownerMember.socketId).emit('character:buffs-synced', {
                customBuffs: active.customBuffs,
              });
            }
          }
          if (expiredNames.length > 0) {
            appendLog(io, room, {
              id: `buff-exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: active.isHidden ? 'dm' : 'public',
              senderName: '增益持续时间',
              senderRole: 'DM',
              content: `⏳【${active.name}】身上的【${expiredNames.join('、')}】持续时间已尽，自动消散！`,
            });
          }
        }
      }

      // 5e Start-of-Turn Automatic Recharge Rolls (e.g. Dragon Breath Recharge 5-6, Web 5-6)
      if (active.rechargingActions && active.statBlock?.actions?.length) {
        for (const [actId, isExpended] of Object.entries(active.rechargingActions)) {
          if (!isExpended) continue;
          const act = active.statBlock.actions.find((a) => a.id === actId);
          if (!act?.rechargeMin) continue;
          const roll = rollDiceExpression('1d6');
          const ok = roll.total >= act.rechargeMin;
          if (ok) {
            active.rechargingActions[actId] = false;
          }
          appendLog(io, room, {
            id: `rech-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: active.isHidden ? 'dm' : 'public',
            senderName: '怪物充能检定',
            senderRole: 'DM',
            content: ok
              ? `⚡【${active.name}】的【${act.name}】充能掷出 ${roll.total}（需 ${act.rechargeMin}+）→ 充能完成，本回合可用！`
              : `⏳【${active.name}】的【${act.name}】充能掷出 ${roll.total}（需 ${act.rechargeMin}+）→ 尚未充能。`,
          });
        }
      }

      // 5e Start-of-Turn Automatic Regeneration (e.g. Troll +10 HP even from 0 HP per MM p.291, Vampire Spawn +10 HP when HP > 0)
      if (
        active.statBlock?.regeneration &&
        ((active.hp ?? 0) > 0 || Boolean(active.statBlock.regeneration.revivesAtZero))
      ) {
        const regen = active.statBlock.regeneration;
        if (active.regenSuppressed) {
          active.regenSuppressed = false;
          appendLog(io, room, {
            id: `regen-sup-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: active.isHidden ? 'dm' : 'public',
            senderName: '怪物特性自动结算',
            senderRole: 'DM',
            content: `🔥【${active.name}】因上轮受到克制伤害（${regen.suppressedBy.join('/')}），本回合【再生】被抑制！`,
          });
        } else {
          const curHp = active.hp ?? 0;
          const maxHp = active.maxHp ?? curHp;
          if (curHp < maxHp) {
            const wasZero = curHp <= 0;
            const healed = Math.min(regen.amount, maxHp - curHp);
            active.hp = curHp + healed;
            active.healthTier = computeHealthTier(active.hp, maxHp);
            appendLog(io, room, {
              id: `regen-${Date.now()}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: active.isHidden ? 'dm' : 'public',
              senderName: '怪物特性自动结算',
              senderRole: 'DM',
              content: wasZero
                ? `💚【${active.name}】倒地后断肢蠕动重连，触发【再生】从 0 HP 恢复 ${healed} 点生命值并重新站起！`
                : `💚【${active.name}】伤口迅速愈合，触发【再生】恢复 ${healed} 点生命值！`,
            });
          }
        }
      }

      // V28: Balor Fire Aura (烈焰灵光) — at start of Balor's turn, every creature within 5ft takes 3d6 Fire damage!
      if (
        (active.hp ?? 0) > 0 &&
        active.statBlock?.traits?.some((t) => /烈焰灵光|Fire Aura/i.test(t.name))
      ) {
        const aTok = findTokenForCombatant(active, room.battleMap.tokens);
        const auraVictims = room.combat.combatants.filter((other) => {
          if (other.id === active.id || (other.hp ?? 0) <= 0) return false;
          const oTok = findTokenForCombatant(other, room.battleMap.tokens);
          if (!aTok || !oTok) return false;
          return calcTokenDistanceFt(aTok, oTok, room.battleMap.gridSize) <= 5;
        });
        if (auraVictims.length > 0) {
          const auraRoll = rollDiceExpression('3d6');
          appendLog(io, room, {
            id: `fireaura-roll-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: active.isHidden ? 'dm' : 'public',
            senderName: active.name,
            senderRole: 'DM',
            title: `烈焰灵光 · 5 尺范围灼烧（波及 ${auraVictims.map((v) => v.name).join('、')}）`,
            roll: auraRoll,
            meta: { damageType: '火焰' },
          });
          for (const v of auraVictims) {
            applyHpDeltaToCombatant(io, room, v, -auraRoll.total, `${active.name} 烈焰灵光`, {
              damageType: '火焰',
            });
          }
        }
      }

      // V25: Trigger persistent MapHazardZones at start of combatant's turn (Spirit Guardians, Web, Grease, Wall of Fire, Silence)!
      if ((room.battleMap.hazardZones || []).length > 0) {
        triggerHazardZonesForCombatant(io, room, active, 'turn_start');
      }

      if (!active.isHidden) {
        const condHint =
          active.conditions.length > 0
            ? `（当前状态：${active.conditions.join('、')}）`
            : '';
        appendLog(io, room, {
          id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战斗追踪器',
          senderRole: 'DM',
          content: `第 ${room.combat.round} 轮 · 轮到【${active.name}】行动${condHint}`,
        });
      }
    }

    // Clear any stale Opportunity Attack window on turn change
    io.to(allChannel(room.roomCode)).emit('combat:oa-window', { window: null });
    broadcastCombat(io, room);
  };

  socket.on('combat:next-turn', () => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    advanceTurn(ctx.room);
  });

  // Allows the active PL (or DM) to end their own turn just like BG3's End Turn button
  socket.on('combat:end-my-turn', () => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const active =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]
        : undefined;
    if (!active) return;
    if (session.role !== 'DM' && active.ownerClientId !== session.clientId) {
      socket.emit('error:toast', { message: '当前不是你的行动回合' });
      return;
    }
    advanceTurn(room);
  });

  // Spend or adjust per-turn Action / Bonus Action / Reaction / Movement
  socket.on(
    'combat:spend-economy',
    (payload: {
      combatantId: string;
      kind: 'action' | 'bonus' | 'reaction' | 'movement' | 'reset';
      delta?: number;
      isDash?: boolean;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;

      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) return;
      const member = room.members[session.clientId];
      const ownsByName =
        c.type === 'pc' &&
        (c.name === member?.nickname || c.name === member?.characterSummary?.name);
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId && !ownsByName) return;

      if (!c.turnEconomy) {
        c.turnEconomy = createDefaultTurnEconomy(c.statBlock?.speed || 30);
      }

      const d = payload.delta ?? -1;
      if (payload.kind === 'reset') {
        resetCombatantTurnEconomy(io, room, c);
      } else if (payload.kind === 'action') {
        c.turnEconomy.actions = Math.max(0, Math.min(5, c.turnEconomy.actions + d));
        // V26.1: Slow spell (PHB p.277): creature can use EITHER an Action OR a Bonus Action on its turn, not both!
        if (d < 0 && c.slowedActive) {
          c.turnEconomy.bonusActions = 0;
        }
      } else if (payload.kind === 'bonus') {
        c.turnEconomy.bonusActions = Math.max(0, Math.min(5, c.turnEconomy.bonusActions + d));
        if (d < 0 && c.slowedActive) {
          c.turnEconomy.actions = 0;
        }
      } else if (payload.kind === 'reaction') {
        c.turnEconomy.reactions = Math.max(0, Math.min(3, c.turnEconomy.reactions + d));
      } else if (payload.kind === 'movement') {
        c.turnEconomy.movementRemaining = Math.max(
          0,
          Math.min(c.turnEconomy.maxMovement * 3, c.turnEconomy.movementRemaining + d)
        );
        if (payload.isDash && d > 0) {
          c.dashedThisTurn = true;
        }
      }

      broadcastCombat(io, room);
    }
  );

  socket.on('combat:reset', (payload?: { clearAll?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    room.combat.round = 1;
    room.combat.activeTurnIndex = -1;
    if (payload?.clearAll) {
      room.combat.combatants = [];
    } else {
      for (const c of room.combat.combatants) {
        c.initiative = null;
      }
    }

    broadcastCombat(io, room);
  });

  // DM 1-click: Pull all online PL members (not yet in initiative) into Combat & roll Initiative!
  socket.on(
    'combat:add-all-online-pcs',
    (
      payload?: { clientId?: string },
      ack?: (res: { ok: boolean; addedCount?: number; combatantId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const candidates = Object.values(room.members).filter((m) => {
        if (m.role !== 'PL' || !m.online) return false;
        if (payload?.clientId && m.clientId !== payload.clientId) return false;
        return !room.combat.combatants.some((c) => c.type === 'pc' && c.ownerClientId === m.clientId);
      });

      if (candidates.length === 0) {
        const existing = payload?.clientId
          ? room.combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === payload.clientId)
          : undefined;
        ack?.({ ok: true, addedCount: 0, combatantId: existing?.id });
        return;
      }

      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;
      let lastId: string | undefined;

      for (const m of candidates) {
        const sum = m.characterSummary;
        const name = sum?.name || m.nickname;
        const initBonus = sum?.initBonus ?? 0;
        const roll = rollDiceExpression(`1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`);
        applyPcHalflingLucky(room, roll, m.clientId, name, 'public');
        const maxHp = sum?.maxHp ?? 10;
        const hp = sum?.hp ?? maxHp;
        const wsForm = m.characterSheet?.wildShapeForm ? { ...m.characterSheet.wildShapeForm } : null;
        const speed = wsForm ? wsForm.speed : (sum?.speed ?? 30);
        const c: Combatant = {
          id: `cmb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          type: 'pc',
          ownerClientId: m.clientId,
          initiative: roll.total,
          initBonus,
          hp,
          maxHp,
          tempHp: sum?.tempHp ?? 0,
          ac: sum?.ac ?? 12,
          tempAcBonus: sum?.tempAcBonus ?? 0,
          hasEvasion: sum?.hasEvasion ?? false,
          meleeReachFt: sum?.meleeReachFt ?? 5,
          resistances: sum?.resistances,
          immunities: sum?.immunities,
          vulnerabilities: sum?.vulnerabilities,
          healthTier: computeHealthTier(hp, maxHp),
          conditions: (sum?.conditions as ConditionTag[] | undefined) || [],
          isHidden: false,
          turnEconomy: createDefaultTurnEconomy(speed),
          wildShapeForm: wsForm,
          customBuffs: sum?.customBuffs ? sum.customBuffs.map((b) => ({ ...b })) : [],
        };
        if (m.characterSheet) {
          syncCombatantSheetTraits(c, m.characterSheet);
        }
        lastId = c.id;
        room.combat.combatants.push(c);
        appendLog(io, room, {
          id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: name,
          senderRole: 'PL',
          title: '先攻检定（DM 拉入战斗）',
          roll,
        });
      }

      room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      broadcastCombat(io, room);
      ack?.({ ok: true, addedCount: candidates.length, combatantId: lastId });
    }
  );

  // Sync per-turn combat flags (Multiattack remaining, Bonus Action Leveled Spell flag, Shield temp AC, Disengaged)
  socket.on(
    'combat:set-turn-flags',
    (payload: {
      combatantId: string;
      multiattackRemaining?: number;
      bonusLeveledSpellCast?: boolean;
      actionLeveledSpellCast?: boolean;
      tempAcBonus?: number;
      disengaged?: boolean;
      recklessUntilNextTurn?: boolean;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) return;
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) return;

      if (payload.multiattackRemaining !== undefined) {
        c.multiattackRemaining = Math.max(0, payload.multiattackRemaining);
      }
      if (payload.bonusLeveledSpellCast !== undefined) {
        c.bonusLeveledSpellCast = payload.bonusLeveledSpellCast;
      }
      if (payload.actionLeveledSpellCast !== undefined) {
        c.actionLeveledSpellCast = payload.actionLeveledSpellCast;
      }
      if (payload.tempAcBonus !== undefined) {
        c.tempAcBonus = payload.tempAcBonus;
      }
      if (payload.disengaged !== undefined) {
        c.disengaged = payload.disengaged;
      }
      if (payload.recklessUntilNextTurn !== undefined) {
        c.recklessUntilNextTurn = payload.recklessUntilNextTurn;
      }
      broadcastCombat(io, room);
    }
  );

  // Unified 5e Stand Up from Prone helper (used by both combat:stand-up and legacy combat:stand-up-prone!)
  const handleStandUpFromProne = (
    payload: { combatantId: string },
    ack?: (res: { ok: boolean; costFt?: number; remainingFt?: number; error?: string }) => void
  ) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.combatantId) {
      ack?.({ ok: false, error: '参数无效' });
      return;
    }
    const { room, session } = ctx;
    const actor = room.combat.combatants.find((x) => x.id === payload.combatantId);
    if (!actor) {
      ack?.({ ok: false, error: '未找到战斗单位' });
      return;
    }
    if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) {
      ack?.({ ok: false, error: '无权操作该单位' });
      return;
    }
    if (!actor.conditions.includes('倒地')) {
      ack?.({ ok: false, error: '当前并未处于【倒地】状态' });
      return;
    }
    if (actor.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t))) {
      ack?.({ ok: false, error: '处于昏迷/麻痹/石化/眩晕状态，无法起身' });
      return;
    }
    if (actor.conditions.includes('被擒抱') || actor.conditions.includes('束缚')) {
      ack?.({ ok: false, error: '处于被擒抱/束缚状态（移动速度为 0），无法起身！请先挣脱' });
      return;
    }
    const exh = getExhaustionEffects5e(actor.exhaustion);
    const maxMove = actor.turnEconomy?.maxMovement ?? actor.statBlock?.speed ?? 30;
    if (exh.speedZero || maxMove <= 0) {
      ack?.({ ok: false, error: '当前移动速度为 0（如力竭 5 级），无法起身' });
      return;
    }
    const standCost = Math.ceil(maxMove / 2);
    const inCombat = room.combat.activeTurnIndex >= 0;

    if (inCombat && session.role !== 'DM') {
      const activeCmb = room.combat.combatants[room.combat.activeTurnIndex];
      if (!activeCmb || activeCmb.id !== actor.id) {
        ack?.({ ok: false, error: '仅可在自己的回合内消耗移动力起身' });
        return;
      }
    }

    if (inCombat && actor.turnEconomy) {
      if (actor.turnEconomy.movementRemaining < standCost) {
        const msg = `剩余移动力不足（起身需 ${standCost} 尺，当前仅剩 ${actor.turnEconomy.movementRemaining} 尺）`;
        if (!ack) socket.emit('error:toast', { message: msg });
        ack?.({ ok: false, error: msg });
        return;
      }
      actor.turnEconomy.movementRemaining = Math.max(
        0,
        actor.turnEconomy.movementRemaining - standCost
      );
    }

    actor.conditions = actor.conditions.filter((t) => t !== '倒地');
    syncMemberFromCombatant(io, room, actor);
    broadcastCombat(io, room);

    if (actor.type === 'pc' && actor.ownerClientId) {
      const member = room.members[actor.ownerClientId];
      if (member?.socketId) {
        io.to(member.socketId).emit('character:condition-delta', {
          add: [],
          remove: ['倒地'],
          conditions: actor.conditions,
        });
      }
    }

    const remainingFt = actor.turnEconomy?.movementRemaining ?? maxMove;
    appendLog(io, room, {
      id: `standup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: actor.isHidden ? 'dm' : 'public',
      senderName: '战斗移动',
      senderRole: session.role,
      content: `🧍【${actor.name}】消耗一半移动力（${standCost} 尺，剩余 ${remainingFt} 尺），从【倒地】状态站起身！`,
    });
    ack?.({ ok: true, costFt: standCost, remainingFt });
  };

  socket.on('combat:stand-up-prone', (payload: { combatantId: string }, ack?: (res: { ok: boolean; costFt?: number; remainingFt?: number; error?: string }) => void) => {
    handleStandUpFromProne(payload, ack);
  });

  // Grant Bardic Inspiration die (1d6/8/10/12) to an ally within 60ft (excluding self)
  socket.on(
    'combat:grant-bardic-inspiration',
    (
      payload: { targetCombatantId: string; die: number; fromName?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '请先锁定 1 名 60 尺内的盟友' });
        return;
      }
      const { room, session } = ctx;
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target) {
        ack?.({ ok: false, error: '未找到目标单位' });
        return;
      }
      const actor = room.combat.combatants.find(
        (x) => x.type === 'pc' && x.ownerClientId === session.clientId
      );
      if (actor) {
        if (actor.id === target.id) {
          ack?.({ ok: false, error: '诗人激励仅可赋予除自身以外的盟友' });
          return;
        }
        if (!isTargetAllyOf(actor, target)) {
          ack?.({ ok: false, error: `诗人激励仅可赋予盟友，不能对敌对单位【${target.name}】使用` });
          return;
        }
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 60) {
            ack?.({ ok: false, error: `目标【${target.name}】距离 ${dist} 尺，超出诗人激励 60 尺范围` });
            return;
          }
        }
      } else if (session.role !== 'DM' && target.type === 'monster') {
        ack?.({ ok: false, error: `诗人激励仅可赋予盟友，不能对敌对单位【${target.name}】使用` });
        return;
      }

      const die = Math.max(6, Math.min(12, payload.die || 6));
      target.bardicInspirationDie = die;
      broadcastCombat(io, room);

      if (target.type === 'pc' && target.ownerClientId) {
        const member = room.members[target.ownerClientId];
        if (member?.socketId) {
          io.to(member.socketId).emit('character:bardic-inspiration', {
            die,
            fromName: payload.fromName || session.nickname,
          });
        }
      }

      appendLog(io, room, {
        id: `bi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: payload.fromName || session.nickname,
        senderRole: session.role,
        content: `🎵【${payload.fromName || session.nickname}】向盟友【${target.name}】赋予了一枚诗人激励骰（1d${die}），对方可在 10 分钟内任一次攻击、属性检定或豁免中叠加使用！`,
      });
      ack?.({ ok: true });
    }
  );

  // Consume Bardic Inspiration die on self
  socket.on('combat:consume-bardic-inspiration', () => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const me = room.combat.combatants.find(
      (x) => x.type === 'pc' && x.ownerClientId === session.clientId
    );
    if (me && me.bardicInspirationDie) {
      me.bardicInspirationDie = undefined;
      broadcastCombat(io, room);
    }
  });

  // DM 1-click Clear Dead Monsters (0 HP) from initiative & optionally Battle Map tokens
  socket.on('combat:clear-dead-monsters', (payload?: { removeTokens?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    const deadMonsters = room.combat.combatants.filter(
      (c) => c.type === 'monster' && (c.hp ?? 0) <= 0
    );
    if (deadMonsters.length === 0) return;

    const oldActiveIdx = room.combat.activeTurnIndex;
    const activeId =
      oldActiveIdx >= 0 ? room.combat.combatants[oldActiveIdx]?.id : undefined;
    const deadIds = new Set(deadMonsters.map((m) => m.id));
    const deadTokens = new Set<string>();
    if (payload?.removeTokens !== false) {
      for (const m of deadMonsters) {
        const tok = findTokenForCombatant(m, room.battleMap.tokens);
        if (tok && tok.kind === 'Monster') deadTokens.add(tok.id);
      }
    }

    // If the currently active combatant is being cleared, locate the next surviving combatant AFTER oldActiveIdx!
    let nextSurvivingAfterActiveId: string | undefined;
    let wrappedToNewRound = false;
    if (activeId && deadIds.has(activeId)) {
      for (let i = oldActiveIdx + 1; i < room.combat.combatants.length; i++) {
        if (!deadIds.has(room.combat.combatants[i].id)) {
          nextSurvivingAfterActiveId = room.combat.combatants[i].id;
          break;
        }
      }
      if (!nextSurvivingAfterActiveId) {
        wrappedToNewRound = true;
        for (let i = 0; i < oldActiveIdx; i++) {
          if (!deadIds.has(room.combat.combatants[i].id)) {
            nextSurvivingAfterActiveId = room.combat.combatants[i].id;
            break;
          }
        }
      }
    }

    room.combat.combatants = room.combat.combatants.filter((c) => !deadIds.has(c.id));
    let advancedViaTurn = false;
    if (room.combat.combatants.length === 0) {
      room.combat.activeTurnIndex = -1;
    } else if (activeId) {
      const nextIdx = room.combat.combatants.findIndex((c) => c.id === activeId);
      if (nextIdx >= 0) {
        room.combat.activeTurnIndex = nextIdx;
      } else if (nextSurvivingAfterActiveId) {
        const targetIdx = room.combat.combatants.findIndex((c) => c.id === nextSurvivingAfterActiveId);
        if (wrappedToNewRound) {
          // Place pointer at end so advanceTurn wraps round++ & triggers start-of-turn cleanly!
          room.combat.activeTurnIndex = room.combat.combatants.length - 1;
        } else {
          room.combat.activeTurnIndex = targetIdx - 1;
        }
        advanceTurn(room, { skipEndingTurnLifecycle: true });
        advancedViaTurn = true;
      } else {
        room.combat.activeTurnIndex = 0;
      }
    }

    if (deadTokens.size > 0) {
      room.battleMap.tokens = room.battleMap.tokens.filter((t) => !deadTokens.has(t.id));
      broadcastMap(io, room);
    }

    if (!advancedViaTurn) {
      broadcastCombat(io, room);
    }
    appendLog(io, room, {
      id: `clear-dead-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '战斗追踪器',
      senderRole: 'DM',
      content: `🧹 已清理 ${deadMonsters.length} 具阵亡怪物尸体。`,
    });
  });

  // DM 1-click End Combat (exits combat mode cleanly, clears initiative while preserving map & PCs)
  socket.on('combat:end-combat', (payload?: { removeDeadTokens?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    if (payload?.removeDeadTokens) {
      const deadMonsters = room.combat.combatants.filter(
        (c) => c.type === 'monster' && (c.hp ?? 0) <= 0
      );
      const deadTokIds = new Set<string>();
      for (const m of deadMonsters) {
        const tok = findTokenForCombatant(m, room.battleMap.tokens);
        if (tok && tok.kind === 'Monster') deadTokIds.add(tok.id);
      }
      if (deadTokIds.size > 0) {
        room.battleMap.tokens = room.battleMap.tokens.filter((t) => !deadTokIds.has(t.id));
        broadcastMap(io, room);
      }
    }

    room.combat.round = 1;
    room.combat.activeTurnIndex = -1;
    room.combat.combatants = [];
    io.to(allChannel(room.roomCode)).emit('combat:oa-window', { window: null });
    broadcastCombat(io, room);
    appendLog(io, room, {
      id: `end-cmb-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '战斗追踪器',
      senderRole: 'DM',
      content: '🏁 战斗已结束！现在恢复自由探索模式。',
    });
  });

  // DM Atomic Batch Spawn from 5e Bestiary: places token(s) on Battle Map AND optionally adds to Initiative with full 5e statBlock!
  socket.on(
    'combat:spawn-from-bestiary',
    (
      payload: {
        name: string;
        kind: 'Monster' | 'NPC';
        statBlock?: MonsterStatBlock;
        count?: number;
        hp?: number;
        ac?: number;
        initBonus?: number;
        sizeInCells?: number;
        color?: string;
        isHidden?: boolean;
        addToMap?: boolean;
        addToInitiative?: boolean;
        rollInitiative?: boolean;
      },
      ack?: (res: { ok: boolean; spawnedCount: number }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.name?.trim()) {
        ack?.({ ok: false, spawnedCount: 0 });
        return;
      }
      const { room } = ctx;
      const count = Math.max(1, Math.min(10, Math.floor(payload.count || 1)));
      const baseName = payload.name.trim();
      const isMonster = payload.kind !== 'NPC';
      const gridSize = room.battleMap.gridSize || 64;
      const baseStatBlock = payload.statBlock
        ? cloneMonsterStatBlock({
            ...payload.statBlock,
            hp: payload.hp ?? payload.statBlock.hp,
            ac: payload.ac ?? payload.statBlock.ac,
            initBonus: payload.initBonus ?? payload.statBlock.initBonus,
          })
        : resolveMonsterStatBlock({
            id: `custom-${Date.now()}`,
            name: baseName,
            hp: payload.hp ?? 15,
            maxHp: payload.hp ?? 15,
            ac: payload.ac ?? 13,
            initBonus: payload.initBonus ?? 1,
          });
      const existingNames = [
        ...room.battleMap.tokens.map((t) => t.name),
        ...room.combat.combatants.map((c) => c.name),
      ];
      const allocatedNames = allocateMonsterInstanceNames(baseName, count, existingNames);
      const sizeInCells = inferMonsterSizeInCells(
        baseStatBlock.sizeAndType,
        payload.sizeInCells ?? baseStatBlock.sizeInCells
      );
      const tokenColor = payload.color || (isMonster ? '#b91c1c' : '#0284c7');
      const isHidden = Boolean(payload.isHidden);

      const isCellOccupied = (cx: number, cy: number) =>
        room.battleMap.tokens.some(
          (t) => Math.abs(t.x - cx) < gridSize * 0.65 && Math.abs(t.y - cy) < gridSize * 0.65
        );

      const pickSpawnPosition = (idx: number): { x: number; y: number } => {
        const startCol = 7;
        const startRow = 4;
        for (let ring = 0; ring < 36; ring++) {
          const col = startCol + ((idx + ring) % 9) * Math.max(1, sizeInCells);
          const row = startRow + Math.floor((idx + ring) / 9) * Math.max(1, sizeInCells);
          const x = Math.round(Math.min(1480, Math.max(80, col * gridSize + (sizeInCells * gridSize) / 2)));
          const y = Math.round(Math.min(940, Math.max(80, row * gridSize + (sizeInCells * gridSize) / 2)));
          if (!isCellOccupied(x, y)) return { x, y };
        }
        return {
          x: Math.round((7 + idx) * gridSize + gridSize / 2),
          y: Math.round(5 * gridSize + gridSize / 2),
        };
      };

      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;

      let mapChanged = false;
      let combatChanged = false;

      for (let i = 0; i < count; i++) {
        const instanceName = allocatedNames[i];
        const instanceEntityId = `inst-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
        const instanceStatBlock: MonsterStatBlock = cloneMonsterStatBlock({
          ...baseStatBlock,
          id: instanceEntityId,
          name: instanceName,
        });
        const numMatch = /#(\d+)$/.exec(instanceName);
        const tokenLabel = numMatch
          ? `${baseName.slice(0, 1)}#${numMatch[1]}`
          : baseName.slice(0, 2);

        if (payload.addToMap !== false) {
          const pos = pickSpawnPosition(i);
          const token: MapToken = {
            id: `tok-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            name: instanceName,
            kind: isMonster ? 'Monster' : 'NPC',
            faction: isMonster ? 'hostile' : 'neutral',
            entityId: instanceEntityId,
            monsterPresetId: payload.statBlock?.id,
            x: pos.x,
            y: pos.y,
            sizeInCells,
            color: tokenColor,
            isHidden,
            label: tokenLabel,
          };
          room.battleMap.tokens.push(token);
          mapChanged = true;
        }

        if (payload.addToInitiative !== false) {
          const initBonus = instanceStatBlock.initBonus;
          let initiative: number | null = null;
          if (payload.rollInitiative !== false) {
            const roll = rollDiceExpression(`1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`);
            initiative = roll.total;
            appendLog(io, room, {
              id: `init-sp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'roll',
              visibility: isHidden ? 'dm' : 'public',
              senderName: instanceName,
              senderRole: 'DM',
              title: '先攻检定',
              roll,
            });
          }

          const hp = instanceStatBlock.hp;
          const combatant: Combatant = {
            id: `cmb-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            name: instanceName,
            type: isMonster ? 'monster' : 'npc',
            faction: isMonster ? 'hostile' : 'neutral',
            entityId: instanceEntityId,
            initiative,
            initBonus,
            hp,
            maxHp: hp,
            tempHp: 0,
            ac: instanceStatBlock.ac,
            tempAcBonus: 0,
            hasEvasion: Boolean(instanceStatBlock.hasEvasion),
            meleeReachFt: inferMonsterMeleeReachFt(instanceStatBlock.actions),
            resistances: instanceStatBlock.resistances ? [...instanceStatBlock.resistances] : undefined,
            immunities: instanceStatBlock.immunities ? [...instanceStatBlock.immunities] : undefined,
            vulnerabilities: instanceStatBlock.vulnerabilities ? [...instanceStatBlock.vulnerabilities] : undefined,
            damageAbsorption: instanceStatBlock.damageAbsorption ? [...instanceStatBlock.damageAbsorption] : undefined,
            conditionImmunities: instanceStatBlock.conditionImmunities ? [...instanceStatBlock.conditionImmunities] : undefined,
            magicResistance: instanceStatBlock.magicResistance,
            legendaryResistances: instanceStatBlock.legendaryResistancesMax
              ? {
                  current: instanceStatBlock.legendaryResistancesMax,
                  max: instanceStatBlock.legendaryResistancesMax,
                }
              : undefined,
            legendaryActions: instanceStatBlock.legendaryActionsMax
              ? {
                  current: instanceStatBlock.legendaryActionsMax,
                  max: instanceStatBlock.legendaryActionsMax,
                }
              : undefined,
            cover: 'none',
            exhaustion: 0,
            healthTier: computeHealthTier(hp, hp),
            conditions: [],
            isHidden,
            turnEconomy: createDefaultTurnEconomy(instanceStatBlock.speed || 30),
            statBlock: instanceStatBlock,
            rechargingActions: {},
            monsterSpellSlots: initMonsterSpellSlots(instanceStatBlock),
            regenSuppressed: false,
          };
          room.combat.combatants.push(combatant);
          combatChanged = true;
        }
      }

      if (mapChanged) broadcastMap(io, room);
      if (combatChanged) {
        if (payload.rollInitiative !== false) {
          room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
        }
        broadcastCombat(io, room);
      }

      ack?.({ ok: true, spawnedCount: count });
    }
  );

  // DM Monster Recharge Action Expend (marks action expended until start-of-turn d6 recharge roll succeeds)
  socket.on(
    'combat:monster-use-recharge',
    (payload: { combatantId: string; actionId: string; expended?: boolean }) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.combatantId || !payload?.actionId) return;
      const { room } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) return;
      if (!c.rechargingActions) c.rechargingActions = {};
      c.rechargingActions[payload.actionId] = payload.expended !== false;
      broadcastCombat(io, room);
    }
  );

  // DM Monster Spell Slot Spend / Restore
  socket.on(
    'combat:monster-spend-slot',
    (
      payload: { combatantId: string; level: number; delta?: number },
      ack?: (res: { ok: boolean; remaining?: number; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.combatantId || !payload?.level) {
        ack?.({ ok: false, error: '参数无效' });
        return;
      }
      const { room } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) {
        ack?.({ ok: false, error: '未找到怪物' });
        return;
      }
      if (!c.monsterSpellSlots) {
        c.monsterSpellSlots = initMonsterSpellSlots(c.statBlock) || {};
      }
      const slot = c.monsterSpellSlots[payload.level];
      if (!slot) {
        ack?.({ ok: false, error: `该怪物没有 ${payload.level} 环法术位` });
        return;
      }
      const delta = payload.delta ?? 1; // +1 means spend 1 slot, -1 means restore 1 slot
      if (delta > 0 && slot.used + delta > slot.max) {
        ack?.({ ok: false, remaining: 0, error: `${payload.level} 环法术位已耗尽！` });
        return;
      }
      slot.used = Math.max(0, Math.min(slot.max, slot.used + delta));
      broadcastCombat(io, room);

      // 5e Reaction Spell Window: Enemy Monster casts leveled spell -> offer Counterspell to living PCs within 60ft who CAN SEE the caster (PHB p.228)!
      if (delta > 0 && !c.isHidden) {
        const casterTok = findTokenForCombatant(c, room.battleMap.tokens);
        for (const pc of room.combat.combatants) {
          if (pc.type !== 'pc' || !pc.ownerClientId || (pc.hp ?? 0) <= 0) continue;
          if (pc.surprised || pc.conditions.includes('受惊') || pc.slowedActive || pc.banished) continue;
          if (pc.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t))) continue;
          if ((pc.turnEconomy?.reactions ?? 1) <= 0) continue;
          let distFt: number | undefined;
          const pcTok = findTokenForCombatant(pc, room.battleMap.tokens);
          if (casterTok && pcTok) {
            distFt = calcTokenDistanceFt(casterTok, pcTok, room.battleMap.gridSize);
            if (distFt > 60) continue;
          }
          const member = room.members[pc.ownerClientId];
          const sight = canCreatureSeeTarget5e({
            observerId: pc.id,
            observerConditions: pc.conditions,
            observerSensesText: member?.characterSheet?.featuresAndNotes,
            targetId: c.id,
            targetConditions: c.conditions,
            distanceFt: distFt,
          });
          if (!sight.canSee) continue;
          if (member?.socketId) {
            const rxWin: ReactionSpellWindow = {
              id: `rx-cs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              triggerKind: 'enemy_spell',
              targetClientId: pc.ownerClientId,
              targetCombatantId: pc.id,
              attackerCombatantId: c.id,
              attackerName: c.name,
              spellLevel: payload.level,
              spellName: `${payload.level} 环法术`,
              eligibleSpells: ['counterspell'],
              createdAt: Date.now(),
            };
            io.to(member.socketId).emit('combat:reaction-window', { window: rxWin });
          }
        }
      }
      // PHB p.254: Casting a spell breaks regular Invisibility (but NOT Greater Invisibility!)
      if (delta > 0 && c.conditions.includes('隐形') && c.invisibilityKind !== 'greater') {
        c.conditions = c.conditions.filter((t) => t !== '隐形');
        c.invisibilityKind = undefined;
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `mon-unvis-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: c.isHidden ? 'dm' : 'public',
          senderName: '隐形解除',
          senderRole: 'DM',
          content: `👁️【${c.name}】施放了法术，常规【隐形】状态自动解除并现形！`,
        });
      }

      ack?.({ ok: true, remaining: slot.max - slot.used });
    }
  );

  // 5e Standard Combat Action: Escape Grapple / Restraint (Action -> Athletics or Acrobatics vs Escape DC)
  socket.on(
    'combat:escape-grapple',
    (
      payload: {
        combatantId: string;
        skill: 'athletics' | 'acrobatics';
        bonus: number;
        reliableMinRoll?: number;
      },
      ack?: (res: { ok: boolean; escaped?: boolean; total?: number; dc?: number; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false, error: '参数无效' });
        return;
      }
      const { room, session } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) {
        ack?.({ ok: false, error: '未找到单位' });
        return;
      }
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) {
        ack?.({ ok: false, error: '无权操作该单位' });
        return;
      }
      const hasGrapple = c.conditions.includes('被擒抱') || c.conditions.includes('束缚');
      if (!hasGrapple) {
        ack?.({ ok: false, error: '当前未处于被擒抱或束缚状态' });
        return;
      }

      const escapeDc = c.grappledBy?.escapeDc ?? 13;
      const skillLabel = payload.skill === 'acrobatics' ? '体操' : '运动';
      const expr = `1d20${payload.bonus >= 0 ? `+${payload.bonus}` : payload.bonus}`;
      const hasRageStrAdv = payload.skill !== 'acrobatics' && c.conditions.includes('狂暴');
      const hasCheckDisadv =
        (c.exhaustion || 0) >= 1 || c.conditions.includes('中毒') || c.conditions.includes('恐慌');
      const escAdv: 'normal' | 'advantage' | 'disadvantage' =
        hasRageStrAdv && hasCheckDisadv
          ? 'normal'
          : hasRageStrAdv
            ? 'advantage'
            : hasCheckDisadv
              ? 'disadvantage'
              : 'normal';
      const roll = rollDiceExpression(expr, escAdv);
      if (c.type === 'pc') {
        applyPcHalflingLucky(room, roll, c.ownerClientId, c.name, c.isHidden ? 'dm' : 'public');
      }
      if (payload.reliableMinRoll && payload.reliableMinRoll > 1) {
        const d20Term = roll.terms.find((t) => t.sides === 20 && t.kept.length === 1);
        if (d20Term && d20Term.kept[0] < payload.reliableMinRoll) {
          const diff = payload.reliableMinRoll - d20Term.kept[0];
          d20Term.kept[0] = payload.reliableMinRoll;
          roll.total += diff;
          roll.isCritFail = false;
        }
      }
      const escaped = roll.total >= escapeDc;

      appendLog(io, room, {
        id: `esc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: c.isHidden ? 'dm' : 'public',
        senderName: c.name,
        senderRole: session.role,
        title: `挣脱擒抱/束缚（${skillLabel}检定）`,
        roll,
        meta: { dcTarget: escapeDc, dcSuccess: escaped },
      });

      if (escaped) {
        const removed: ConditionTag[] = [];
        if (c.conditions.includes('被擒抱')) removed.push('被擒抱');
        if (c.conditions.includes('束缚')) removed.push('束缚');
        c.conditions = c.conditions.filter((t) => t !== '被擒抱' && t !== '束缚');
        c.grappledBy = undefined;
        // Restore normal turn movement if no other immobilizing condition remains
        if (c.turnEconomy && c.turnEconomy.movementRemaining === 0) {
          c.turnEconomy.movementRemaining = c.turnEconomy.maxMovement;
        }
        broadcastCombat(io, room);

        if (c.type === 'pc' && c.ownerClientId) {
          const member = room.members[c.ownerClientId];
          if (member?.characterSummary) member.characterSummary.conditions = c.conditions;
          if (member?.socketId) {
            io.to(member.socketId).emit('character:condition-delta', {
              add: [],
              remove: removed,
              conditions: c.conditions,
            });
          }
        }

        appendLog(io, room, {
          id: `esc-ok-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: c.isHidden ? 'dm' : 'public',
          senderName: '战斗动作',
          senderRole: session.role,
          content: `🔓【${c.name}】${skillLabel}检定 ${roll.total} ≥ DC ${escapeDc}，成功挣脱【${removed.join('、')}】恢复自由移动！`,
        });
      }

      ack?.({ ok: true, escaped, total: roll.total, dc: escapeDc });
    }
  );

  // 5e Standard Combat Action: Help (distract hostile within 5ft -> grants Advantage to next allied attack!)
  socket.on(
    'combat:help-action',
    (
      payload: { actorCombatantId: string; targetCombatantId?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.actorCombatantId) {
        ack?.({ ok: false, error: '参数无效' });
        return;
      }
      const { room, session } = ctx;
      const actor = room.combat.combatants.find((x) => x.id === payload.actorCombatantId);
      if (!actor) {
        ack?.({ ok: false, error: '未找到行动单位' });
        return;
      }
      if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) {
        ack?.({ ok: false, error: '无权操作该单位' });
        return;
      }

      const target = payload.targetCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.targetCombatantId)
        : undefined;

      if (target) {
        if (isTargetAllyOf(actor, target)) {
          // V25: Help an ally's next ability/skill check -> grants Advantage on next check!
          target.helpedCheckBy = { combatantId: actor.id, byName: actor.name };
          broadcastCombat(io, room);
          appendLog(io, room, {
            id: `help-ally-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: actor.isHidden ? 'dm' : 'public',
            senderName: '协助 (Help)',
            senderRole: session.role,
            content: `🤝【${actor.name}】协助了盟友【${target.name}】，赋予其下一次属性或技能检定自动【优势】！`,
          });
          ack?.({ ok: true });
          return;
        }
        if (target.type === 'monster' && isCombatantDead(target)) {
          ack?.({ ok: false, error: `目标【${target.name}】已阵亡` });
          return;
        }
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 5) {
            ack?.({ ok: false, error: `【${target.name}】距离 ${dist} 尺，超出协助干扰范围（5 尺）` });
            return;
          }
        }
        const bySide: 'party' | 'monster' = actor.type === 'monster' ? 'monster' : 'party';
        target.helpedBy = { combatantId: actor.id, byName: actor.name, bySide };
        broadcastCombat(io, room);
        appendLog(io, room, {
          id: `help-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: actor.isHidden ? 'dm' : 'public',
          senderName: '协助 (Help)',
          senderRole: session.role,
          content: `🤝【${actor.name}】干扰了 5 尺内的【${target.name}】，下回合前下一名盟友对其发动的攻击检定自动获得【优势】！`,
        });
        ack?.({ ok: true });
        return;
      }

      appendLog(io, room, {
        id: `help-gen-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: actor.isHidden ? 'dm' : 'public',
        senderName: '协助 (Help)',
        senderRole: session.role,
        content: `🤝【${actor.name}】消耗 1 动作协助盟友，赋予其下一次属性/技能检定优势。`,
      });
      ack?.({ ok: true });
    }
  );

  // 5e Standard Combat Action: Hide (rolls Stealth vs highest hostile Passive Perception -> grants Unseen Attacker Advantage!)
  socket.on(
    'combat:hide-action',
    (
      payload: {
        combatantId: string;
        stealthBonus: number;
        advantage?: AdvantageMode;
        reliableMinRoll?: number;
        label?: string;
      },
      ack?: (res: { ok: boolean; hidden?: boolean; total?: number; maxPP?: number; luckyRerolled?: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const actor = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!actor) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }

      const expr = `1d20${payload.stealthBonus >= 0 ? `+${payload.stealthBonus}` : payload.stealthBonus}`;
      const roll = rollDiceExpression(expr, payload.advantage ?? 'normal');
      let luckyRerolled = false;
      if (actor.type === 'pc') {
        const member = actor.ownerClientId ? room.members[actor.ownerClientId] : undefined;
        const race = member?.characterSheet?.race || member?.characterSummary?.race;
        const lucky = applyHalflingLuckyToRoll5e(roll, race, actor.name);
        if (lucky.rerolled && lucky.note) {
          luckyRerolled = true;
          appendLog(io, room, {
            id: `lucky-hide-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: actor.isHidden ? 'dm' : 'public',
            senderName: '种族被动',
            senderRole: 'PL',
            content: lucky.note,
          });
        }
      }
      if (payload.reliableMinRoll && payload.reliableMinRoll > 1) {
        const d20Term = roll.terms.find((t) => t.sides === 20 && t.kept.length === 1);
        if (d20Term && d20Term.kept[0] < payload.reliableMinRoll) {
          const diff = payload.reliableMinRoll - d20Term.kept[0];
          d20Term.kept[0] = payload.reliableMinRoll;
          roll.total += diff;
          roll.isCritFail = false;
        }
      }

      // Find highest Passive Perception among living hostile combatants
      let maxPP = 10;
      let observerName = '';
      let observerIsHidden = false;
      for (const other of room.combat.combatants) {
        if (other.id === actor.id) continue;
        if (isTargetAllyOf(actor, other)) continue;
        if (other.type === 'monster' && isCombatantDead(other)) continue;
        if (other.conditions.includes('昏迷') || other.conditions.includes('失明')) continue;
        const member = other.ownerClientId ? room.members[other.ownerClientId] : undefined;
        const pp = getCombatantPassivePerception5e(other, member?.characterSummary?.passivePerception);
        if (pp >= maxPP) {
          maxPP = pp;
          observerName = other.name;
          observerIsHidden = Boolean(other.isHidden);
        }
      }

      const hidden = roll.total >= maxPP;
      actor.hiddenStealth = hidden ? roll.total : undefined;
      broadcastCombat(io, room);

      appendLog(io, room, {
        id: `hide-roll-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: actor.isHidden ? 'dm' : 'public',
        senderName: actor.name,
        senderRole: session.role,
        title: payload.label || '躲藏 (隐匿检定)',
        roll,
        meta: { dcTarget: session.role === 'DM' ? maxPP : undefined, dcSuccess: hidden },
      });

      // Public log hides exact enemy Passive Perception & hidden enemy names to prevent spoilers!
      appendLog(io, room, {
        id: `hide-res-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: actor.isHidden ? 'dm' : 'public',
        senderName: '躲藏判定',
        senderRole: session.role,
        content: hidden
          ? `🥷【${actor.name}】隐匿检定 ${roll.total} 躲藏成功！下一次攻击自动获得【隐匿优势】（攻击后自动破隐）！`
          : `👀【${actor.name}】隐匿检定 ${roll.total} 未能避开敌方警戒，行踪暴露。`,
      });
      if (session.role !== 'DM' || observerIsHidden) {
        appendLog(io, room, {
          id: `hide-dm-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'dm',
          senderName: 'DM 躲藏详情',
          senderRole: 'DM',
          content: `👁️【${actor.name}】隐匿 ${roll.total} vs 敌方最高被动察觉 ${maxPP}${observerName ? `（${observerName}${observerIsHidden ? '·隐藏单位' : ''}）` : ''} → ${hidden ? '成功' : '失败'}`,
        });
      }

      ack?.({ ok: true, hidden, total: roll.total, ...(session.role === 'DM' ? { maxPP } : {}), luckyRerolled });
    }
  );

  // V23+V24: Unified 5e Stand Up from Prone
  socket.on(
    'combat:stand-up',
    (
      payload: { combatantId: string },
      ack?: (res: { ok: boolean; costFt?: number; remainingFt?: number; error?: string }) => void
    ) => {
      handleStandUpFromProne(payload, ack);
    }
  );

  // V24: 5e PHB p.276 Sleep Spell (5d8 + 2d8 per slot above 1st; ascending HP; skips Undead/Construct/Elf Fey Ancestry; wakes on damage!)
  socket.on(
    'combat:cast-sleep',
    (
      payload: {
        casterName: string;
        castLevel: number;
        targetCombatantIds: string[];
        aoeGeometry?: AoeTemplateGeometry;
        aoeExcludeCasterId?: string;
      },
      ack?: (res: { ok: boolean; poolTotal?: number; sleptNames?: string[]; skippedReasons?: string[]; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '未加入房间' });
        return;
      }
      const { room, session } = ctx;
      if (session.role !== 'DM') {
        const ownsPc = room.combat.combatants.some(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (!ownsPc) {
          ack?.({ ok: false, error: '你尚未在先攻表中拥有己方角色' });
          return;
        }
      }
      const lvl = Math.max(1, Math.min(9, Math.floor(payload.castLevel || 1)));
      const diceCount = 5 + (lvl - 1) * 2;
      const poolRoll = rollDiceExpression(`${diceCount}d8`, 'normal');
      let remainingPool = poolRoll.total;

      appendLog(io, room, {
        id: `sleep-roll-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: 'public',
        senderName: payload.casterName || session.nickname,
        senderRole: session.role,
        title: `睡眠术（${lvl} 环 · 催眠生命值池 ${diceCount}d8）`,
        roll: poolRoll,
      });

      const merged = collectAoeCombatantIds(
        room,
        payload.targetCombatantIds || [],
        payload.aoeGeometry,
        { excludeCasterId: payload.aoeExcludeCasterId }
      );
      const candidates = merged.targetIds
        .map((id) => room.combat.combatants.find((c) => c.id === id))
        .filter((c): c is Combatant => Boolean(c && (c.hp ?? 0) > 0 && !c.conditions.includes('昏迷')))
        .sort((a, b) => (a.hp ?? 999) - (b.hp ?? 999));

      const sleptNames: string[] = [];
      const sleptHiddenDmNames: string[] = [];
      const skippedReasons: string[] = [];

      for (const t of candidates) {
        // PHB p.276: Undead, Constructs, Charm-immune, and Elf/Half-Elf (Fey Ancestry) are immune to Sleep!
        const ownerMember = t.type === 'pc' && t.ownerClientId ? room.members[t.ownerClientId] : undefined;
        const pcRace = ownerMember?.characterSheet?.race || ownerMember?.characterSummary?.race;
        if (t.type === 'pc' && getRacialPassives5e(pcRace).feyAncestry) {
          skippedReasons.push(`${t.name}(精类血统免疫魔法睡眠)`);
          continue;
        }
        const typeStr = `${t.statBlock?.sizeAndType || ''} ${t.statBlock?.category || ''}`;
        if (isCreatureUndead5e(t) || /构装|construct|魔像|golem/i.test(typeStr)) {
          if (!t.isHidden) skippedReasons.push(`${t.name}(不死/构装免疫)`);
          continue;
        }
        const condImm = new Set([...(t.conditionImmunities || []), ...(t.statBlock?.conditionImmunities || [])]);
        if (condImm.has('魅惑') || condImm.has('昏迷')) {
          if (!t.isHidden) skippedReasons.push(`${t.name}(免疫魅惑/睡眠)`);
          continue;
        }
        const curHp = t.hp ?? 0;
        if (curHp <= remainingPool) {
          remainingPool -= curHp;
          const nextConds = new Set<ConditionTag>(t.conditions);
          nextConds.add('昏迷');
          nextConds.add('倒地');
          const brokeConc = nextConds.delete('专注');
          t.conditions = Array.from(nextConds);
          t.wakeOnDamage = true;
          if (brokeConc) clearConcentrationLinks(io, room, t, '陷入睡眠昏迷专注中断');
          syncMemberFromCombatant(io, room, t, { broadcast: false });
          if (t.type === 'pc' && t.ownerClientId) {
            const m = room.members[t.ownerClientId];
            if (m?.socketId) {
              io.to(m.socketId).emit('character:condition-delta', {
                add: ['昏迷', '倒地'],
                remove: brokeConc ? ['专注'] : [],
                conditions: t.conditions,
              });
            }
          }
          if (t.isHidden) {
            sleptHiddenDmNames.push(t.name);
            // NEVER leak hidden unit presence ("未知隐藏目标") into public logs or PL ack (prevents Sleep radar)!
          } else {
            sleptNames.push(t.name);
          }
        }
      }
      if (sleptHiddenDmNames.length > 0) {
        appendLog(io, room, {
          id: `sleep-hid-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'dm',
          senderName: '睡眠术盲打暗记',
          senderRole: 'DM',
          content: `💤【睡眠术】范围波及并催眠了隐藏单位：${sleptHiddenDmNames.join('、')}！`,
        });
      }

      broadcastCombat(io, room);
      broadcastMembers(io, room);
      appendLog(io, room, {
        id: `sleep-res-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '睡眠术结算',
        senderRole: session.role,
        content: `💤【${payload.casterName || session.nickname}】的【睡眠术】生命值池总计 ${poolRoll.total}：${
          sleptNames.length > 0
            ? `令 ${sleptNames.map((n) => `【${n}】`).join('、')} 陷入昏迷倒地（受击立即惊醒）！`
            : '未能令范围内任何目标陷入睡眠。'
        }${skippedReasons.length > 0 ? `（免疫跳过：${skippedReasons.join('、')}）` : ''}`,
      });
      ack?.({
        ok: true,
        poolTotal: poolRoll.total,
        sleptNames: session.role === 'DM' ? [...sleptNames, ...sleptHiddenDmNames] : sleptNames,
        skippedReasons,
      });
    }
  );

  // V24: 5e Cleric Channel Divinity: Turn Undead + Lv.5+ Destroy Undead!
  socket.on(
    'combat:turn-undead',
    (
      payload: {
        casterName: string;
        clericLevel: number;
        saveDc: number;
        targetCombatantIds: string[];
      },
      ack?: (res: { ok: boolean; turned?: string[]; destroyed?: string[]; ignored?: string[]; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '未加入房间' });
        return;
      }
      const { room, session } = ctx;
      let effectiveClericLevel = Math.max(1, Math.min(20, Math.floor(payload.clericLevel || 1)));
      let effectiveSaveDc = Math.max(8, Math.min(30, Math.floor(payload.saveDc || 13)));
      if (session.role !== 'DM') {
        const sheet = room.members[session.clientId]?.characterSheet;
        if (sheet) {
          const clericEntry = (sheet.multiclassLevels || []).find((m) => /牧师|cleric/i.test(m.className));
          const isPrimaryCleric = /牧师|cleric/i.test(sheet.className || '');
          effectiveClericLevel = isPrimaryCleric
            ? getPrimaryClassLevel5e(sheet)
            : clericEntry?.level ?? Math.max(1, sheet.level);
          const pb = Math.ceil(Math.max(1, sheet.level) / 4) + 1;
          const wisMod = Math.floor(((sheet.abilities?.wis ?? 10) - 10) / 2);
          effectiveSaveDc = 8 + pb + wisMod;
        }
      }
      const destroyMaxCr = getDestroyUndeadMaxCr5e(effectiveClericLevel);
      const turned: string[] = [];
      const destroyed: string[] = [];
      const ignored: string[] = [];

      for (const id of payload.targetCombatantIds || []) {
        const target = room.combat.combatants.find((c) => c.id === id);
        if (!target || (target.hp ?? 0) <= 0) continue;
        if (!isCreatureUndead5e(target)) {
          ignored.push(target.name);
          continue;
        }
        const sb = resolveMonsterStatBlock(target);
        const wisMod = Math.floor(((sb.abilities?.wis ?? 10) - 10) / 2);
        const wisSave = sb.savingThrows?.wis ?? wisMod;
        const roll = rollDiceExpression(`1d20${wisSave >= 0 ? `+${wisSave}` : wisSave}`, 'normal');
        const passed = roll.total >= effectiveSaveDc;
        appendLog(io, room, {
          id: `turn-sv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: target.name,
          senderRole: 'DM',
          title: `感知豁免（对抗驱散不死生物 DC ${effectiveSaveDc}）`,
          roll,
          meta: { dcTarget: effectiveSaveDc, dcSuccess: passed },
        });
        if (!passed) {
          const targetCr = parseCrNumber5e(sb.cr);
          if (destroyMaxCr >= 0 && targetCr <= destroyMaxCr) {
            target.hp = 0;
            target.healthTier = 'dead';
            target.conditions = Array.from(new Set([...target.conditions, '昏迷', '倒地']));
            destroyed.push(`${target.name}(CR ${sb.cr})`);
          } else {
            if (!target.conditions.includes('恐慌')) {
              target.conditions = [...target.conditions, '恐慌'];
            }
            turned.push(target.name);
          }
        }
      }

      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `turn-res-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '驱散不死生物',
        senderRole: session.role,
        content: `☀️【${payload.casterName}】高举圣徽施展【驱散不死生物】（DC ${effectiveSaveDc}）：${
          destroyed.length > 0 ? `💥 直接摧毁（Lv.${effectiveClericLevel} 摧毁不死）：${destroyed.join('、')}！` : ''
        }${turned.length > 0 ? `😱 成功驱散（陷入恐慌逃离）：${turned.join('、')}！` : ''}${
          destroyed.length === 0 && turned.length === 0 ? '范围内没有不死生物豁免失败。' : ''
        }${ignored.length > 0 ? `（非不死生物免疫跳过：${ignored.join('、')}）` : ''}`,
      });
      ack?.({ ok: true, turned, destroyed, ignored });
    }
  );

  // 5e Standard Combat Action: Ready (marks readiedAction + triggerNote + optional readied leveled spell!)
  socket.on(
    'combat:ready-action',
    (
      payload: {
        combatantId: string;
        triggerNote?: string;
        readiedSpellId?: string;
        readiedSpellName?: string;
        readiedSpellLevel?: number;
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const actor = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!actor) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      actor.readiedAction = true;
      actor.readiedTrigger = payload.triggerNote?.trim() || undefined;
      actor.readiedSpellId = payload.readiedSpellId;
      actor.readiedSpellLevel = payload.readiedSpellLevel;
      broadcastCombat(io, room);
      const triggerPart = actor.readiedTrigger ? `（触发条件：${actor.readiedTrigger}）` : '';
      const spellPart = payload.readiedSpellName
        ? `【预备法术：${payload.readiedSpellName}${payload.readiedSpellLevel ? ` ${payload.readiedSpellLevel}环` : ''} · 已消耗法术位并维持专注】`
        : '';
      appendLog(io, room, {
        id: `ready-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: actor.isHidden ? 'dm' : 'public',
        senderName: '预备动作 (Ready)',
        senderRole: session.role,
        content: `⏳【${actor.name}】进入【预备动作】状态${triggerPart}${spellPart}：触发时可消耗反应出招！`,
      });
      ack?.({ ok: true });
    }
  );

  // V25: 5e Standard Combat Action: Search (Perception / Investigation vs hidden enemy hiddenStealth!)
  socket.on(
    'combat:search-action',
    (
      payload: { combatantId: string; skill: 'perception' | 'investigation'; bonus: number },
      ack?: (res: { ok: boolean; total?: number; revealed?: string[] }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const actor = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!actor) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      const hasSearchAdv = Boolean(actor.helpedCheckBy);
      const hasSearchDisadv =
        (actor.exhaustion ?? 0) >= 1 ||
        actor.conditions.includes('中毒') ||
        actor.conditions.includes('恐慌');
      const adv: AdvantageMode =
        hasSearchAdv && !hasSearchDisadv
          ? 'advantage'
          : hasSearchDisadv && !hasSearchAdv
            ? 'disadvantage'
            : 'normal';
      if (actor.helpedCheckBy) actor.helpedCheckBy = undefined;
      const b = payload.bonus || 0;
      const roll = rollDiceExpression(`1d20${b >= 0 ? `+${b}` : b}`, adv);
      if (session.role === 'PL') {
        applyPcHalflingLucky(room, roll, session.clientId, actor.name, 'public');
      }
      const skillLbl = payload.skill === 'investigation' ? '调查' : '察觉';
      appendLog(io, room, {
        id: `search-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: 'public',
        senderName: actor.name,
        senderRole: session.role,
        title: `搜索动作 · ${skillLbl}检定`,
        roll,
      });

      const revealed: string[] = [];
      for (const other of room.combat.combatants) {
        if (other.id === actor.id || isTargetAllyOf(actor, other)) continue;
        if (other.hiddenStealth !== undefined && roll.total >= other.hiddenStealth) {
          other.hiddenStealth = undefined;
          if (other.isHidden && !other.conditions.includes('隐形')) {
            other.isHidden = false;
            const tok = findTokenForCombatant(other, room.battleMap.tokens);
            if (tok && tok.isHidden) {
              tok.isHidden = false;
              broadcastMap(io, room);
            }
          }
          revealed.push(other.name);
        }
      }
      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `search-res-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '搜索结果',
        senderRole: session.role,
        content:
          revealed.length > 0
            ? `🔍【${actor.name}】敏锐搜索（${skillLbl} ${roll.total}），成功识破并暴露了潜伏者：${revealed.join('、')}！`
            : `🔍【${actor.name}】仔细搜寻四周（${skillLbl} ${roll.total}），未发现潜藏在暗处的敌人。`,
      });
      ack?.({ ok: true, total: roll.total, revealed });
    }
  );

  // V25: Free action to release an active Grapple (PHB p.195)
  socket.on(
    'combat:release-grapple',
    (payload: { grapplerCombatantId: string }, ack?: (res: { ok: boolean; released?: string[] }) => void) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.grapplerCombatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const grappler = room.combat.combatants.find((x) => x.id === payload.grapplerCombatantId);
      if (!grappler || (session.role !== 'DM' && grappler.ownerClientId !== session.clientId)) {
        ack?.({ ok: false });
        return;
      }
      const released: string[] = [];
      for (const c of room.combat.combatants) {
        if (c.grappledBy?.combatantId === grappler.id) {
          c.grappledBy = undefined;
          c.conditions = c.conditions.filter((t) => t !== '被擒抱');
          syncMemberFromCombatant(io, room, c, { broadcast: false });
          released.push(c.name);
        }
      }
      if (released.length > 0) {
        broadcastCombat(io, room);
        broadcastMembers(io, room);
        appendLog(io, room, {
          id: `rel-grp-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '松开擒抱',
          senderRole: session.role,
          content: `✋【${grappler.name}】主动松开了对【${released.join('、')}】的擒抱。`,
        });
      }
      ack?.({ ok: true, released });
    }
  );

  // V25: 3rd-level Dispel Magic (auto-clears <= castLevel magical buffs/debuffs on target!)
  socket.on(
    'combat:cast-dispel-magic',
    (
      payload: {
        casterCombatantId?: string;
        casterName: string;
        targetCombatantId: string;
        castLevel: number;
        spellAbilityMod: number;
      },
      ack?: (res: { ok: boolean; dispelled?: string[] }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      if (session.role !== 'DM') {
        if (
          payload.casterCombatantId &&
          !canSessionControlCombatant(session, room, payload.casterCombatantId)
        ) {
          ack?.({ ok: false });
          return;
        }
        const ownsPc = room.combat.combatants.some(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (!ownsPc) {
          ack?.({ ok: false });
          return;
        }
      }
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target) {
        ack?.({ ok: false });
        return;
      }
      const dispelled: string[] = [];
      const failedDispel: string[] = [];
      const castLvl = Math.max(3, payload.castLevel || 3);
      const abMod = Math.floor(payload.spellAbilityMod || 0);
      const passesSpellCheck = (effectSpellLevel: number, effectLabel: string): boolean => {
        if (effectSpellLevel <= castLvl) return true;
        const dc = 10 + effectSpellLevel;
        const chk = rollDiceExpression(`1d20${abMod >= 0 ? `+${abMod}` : abMod}`);
        const ok = chk.total >= dc;
        appendLog(io, room, {
          id: `dispel-chk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: payload.casterName,
          senderRole: session.role,
          title: `解除魔法检定 · 驱散 ${effectSpellLevel} 环【${effectLabel}】(DC ${dc})`,
          roll: chk,
          meta: { dcTarget: dc, dcSuccess: ok },
        });
        if (!ok) failedDispel.push(`${effectLabel}(${effectSpellLevel}环未过DC ${dc})`);
        return ok;
      };

      const magicalConds: ConditionTag[] = ['妖火', '祝福', '灾祸', '曳光', '隐形', '麻痹', '魅惑', '失明', '束缚'];
      const keptConds: ConditionTag[] = [];
      for (const cond of target.conditions) {
        if (magicalConds.includes(cond)) {
          dispelled.push(`状态【${cond}】`);
          if (cond === '隐形') target.invisibilityKind = undefined;
        } else {
          keptConds.push(cond);
        }
      }
      target.conditions = keptConds;
      if (target.hasteActive && passesSpellCheck(3, '加速术')) {
        target.hasteActive = false;
        target.hasteLethargy = true;
        dispelled.push('加速术');
      }
      if (target.slowedActive && passesSpellCheck(3, '缓慢术')) {
        target.slowedActive = false;
        dispelled.push('缓慢术');
      }
      if (target.banished && passesSpellCheck(4, '放逐术')) {
        target.banished = false;
        target.conditions = target.conditions.filter((c) => c !== '失能');
        dispelled.push('放逐术');
      }
      if (target.wildShapeForm && passesSpellCheck(4, '变形术')) {
        const oldName = target.wildShapeForm.name;
        target.wildShapeForm = null;
        const tok = findTokenForCombatant(target, room.battleMap.tokens);
        if (tok && tok.sizeInCells !== 1) {
          tok.sizeInCells = 1;
          const g = Math.max(16, room.battleMap.gridSize || 64);
          tok.x = snapTokenCoordToGrid5e(tok.x, 1, g);
          tok.y = snapTokenCoordToGrid5e(tok.y, 1, g);
          broadcastMap(io, room);
        }
        if (target.type === 'pc' && target.ownerClientId) {
          const m = room.members[target.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:wild-shape-updated', { form: null });
          }
        }
        dispelled.push(`变形术(${oldName})`);
      }
      if (target.spiritualWeaponActive && passesSpellCheck(target.spiritualWeaponActive.castLevel || 2, '灵体武器')) {
        target.spiritualWeaponActive = undefined;
        dispelled.push('灵体武器');
      }
      if (target.armorOfAgathys) {
        target.armorOfAgathys = undefined;
        dispelled.push('艾嘉西斯之铠');
      }
      if (target.customBuffs && target.customBuffs.length > 0) {
        for (const b of target.customBuffs) dispelled.push(`增益【${b.name}】`);
        target.customBuffs = [];
      }
      // Also dispel any persistent Map Hazard Zone anchored to or cast by the target!
      const zones = room.battleMap.hazardZones || [];
      const matchingZones = zones.filter(
        (z) => z.attachedToCombatantId === target.id || z.casterCombatantId === target.id
      );
      if (matchingZones.length > 0) {
        const removedIds = new Set<string>();
        let removedSilence = false;
        for (const z of matchingZones) {
          const zLvl = z.kind === 'wall_of_fire' ? 4 : z.kind === 'spirit_guardians' || z.kind === 'hunger_of_hadar' ? 3 : 2;
          if (passesSpellCheck(zLvl, z.name)) {
            removedIds.add(z.id);
            if (z.silences) removedSilence = true;
            dispelled.push(`持续领域【${z.name}】`);
          }
        }
        if (removedIds.size > 0) {
          room.battleMap.hazardZones = zones.filter((z) => !removedIds.has(z.id));
          broadcastMap(io, room);
          if (removedSilence) resyncSilenceZones(io, room);
        }
      }
      syncMemberFromCombatant(io, room, target);
      if (target.type === 'pc' && target.ownerClientId) {
        const m = room.members[target.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:buffs-synced', { customBuffs: [] });
          io.to(m.socketId).emit('character:condition-delta', {
            add: [],
            remove: [...magicalConds, '失能'],
            conditions: target.conditions,
          });
        }
      }
      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `dispel-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '解除魔法',
        senderRole: session.role,
        content:
          dispelled.length > 0
            ? `✨【${payload.casterName}】以 ${castLvl} 环施放【解除魔法】，成功驱散了【${target.name}】身上的：${dispelled.join('、')}${
                failedDispel.length ? `（未驱散：${failedDispel.join('、')}）` : ''
              }！`
            : failedDispel.length > 0
              ? `✨【${payload.casterName}】以 ${castLvl} 环施放【解除魔法】，未能驱散高环法术：${failedDispel.join('、')}。`
              : `✨【${payload.casterName}】对【${target.name}】施放了【解除魔法】，目标身上当前没有可驱散的法术效果。`,
      });
      ack?.({ ok: true, dispelled });
    }
  );

  // V25: 4th-level Polymorph (transforms willing or failed-save target into Beast form linked to concentration!)
  socket.on(
    'combat:cast-polymorph',
    (
      payload: {
        casterCombatantId?: string;
        casterName: string;
        targetCombatantId: string;
        beastForm: WildShapeFormState;
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId || !payload?.beastForm) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      if (session.role !== 'DM') {
        if (
          payload.casterCombatantId &&
          !canSessionControlCombatant(session, room, payload.casterCombatantId)
        ) {
          ack?.({ ok: false });
          return;
        }
        const ownsPc = room.combat.combatants.some(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (!ownsPc) {
          ack?.({ ok: false });
          return;
        }
      }
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target) {
        ack?.({ ok: false });
        return;
      }
      target.wildShapeForm = { ...payload.beastForm };
      const tok = findTokenForCombatant(target, room.battleMap.tokens);
      if (tok && payload.beastForm.sizeInCells && tok.sizeInCells !== payload.beastForm.sizeInCells) {
        tok.sizeInCells = payload.beastForm.sizeInCells;
        const g = Math.max(16, room.battleMap.gridSize || 64);
        tok.x = snapTokenCoordToGrid5e(tok.x, tok.sizeInCells, g);
        tok.y = snapTokenCoordToGrid5e(tok.y, tok.sizeInCells, g);
        broadcastMap(io, room);
      }
      if (payload.casterCombatantId) {
        const caster = room.combat.combatants.find((x) => x.id === payload.casterCombatantId);
        if (caster) {
          clearConcentrationLinks(io, room, caster, '改施新专注法术【变形术】');
          if (!caster.conditions.includes('专注')) {
            caster.conditions = [...caster.conditions, '专注'];
          }
          caster.concentrationLinks = [{ targetCombatantId: target.id, condition: '变形' }];
        }
      }
      syncMemberFromCombatant(io, room, target);
      if (target.type === 'pc' && target.ownerClientId) {
        const m = room.members[target.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:wild-shape-updated', { form: target.wildShapeForm });
        }
      }
      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `poly-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: '变形术',
        senderRole: session.role,
        content: `🦖【${payload.casterName}】施放【变形术】，将【${target.name}】化身为【${payload.beastForm.name}】（独立野兽 HP ${payload.beastForm.hp}/${payload.beastForm.maxHp} · AC ${payload.beastForm.ac}）！`,
      });
      ack?.({ ok: true });
    }
  );

  socket.on('combat:trigger-ready', (payload: { combatantId: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.combatantId) return;
    const { room, session } = ctx;
    const actor = room.combat.combatants.find((x) => x.id === payload.combatantId);
    if (!actor) return;
    if (session.role !== 'DM' && actor.ownerClientId !== session.clientId) return;
    actor.readiedAction = false;
    if (actor.turnEconomy && actor.turnEconomy.reactions > 0) {
      actor.turnEconomy.reactions -= 1;
    }
    broadcastCombat(io, room);
  });

  // 5e Cover Toggle (Half Cover +2 AC/DEX save, Three-Quarters Cover +5 AC/DEX save)
  socket.on(
    'combat:set-cover',
    (
      payload: { combatantId: string; cover: CoverLevel },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      c.cover = payload.cover;
      if (c.type === 'pc' && c.ownerClientId && room.members[c.ownerClientId]?.characterSummary) {
        room.members[c.ownerClientId].characterSummary!.cover = payload.cover;
      }
      broadcastCombat(io, room);
      const label =
        payload.cover === 'half'
          ? '半掩体（+2 AC / 敏捷豁免）'
          : payload.cover === 'three_quarters'
            ? '四分之三掩体（+5 AC / 敏捷豁免）'
            : '无掩体';
      appendLog(io, room, {
        id: `cov-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: c.isHidden ? 'dm' : 'public',
        senderName: '掩体状态',
        senderRole: session.role,
        content: `🧱【${c.name}】当前掩体已设为【${label}】。`,
      });
      ack?.({ ok: true });
    }
  );

  // 5e Stabilize Dying Creature (Medicine DC 10 within 5ft, or auto-success with Healer's Kit)
  socket.on(
    'combat:stabilize',
    (
      payload: {
        actorCombatantId?: string;
        actorName?: string;
        targetCombatantId: string;
        medicineBonus?: number;
        autoSuccess?: boolean;
      },
      ack?: (res: { ok: boolean; stabilized?: boolean; total?: number; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '请选择一名濒死队友' });
        return;
      }
      const { room, session } = ctx;
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target || target.type !== 'pc') {
        ack?.({ ok: false, error: '仅能对濒死角色执行急救稳伤' });
        return;
      }
      if ((target.hp ?? 1) > 0) {
        ack?.({ ok: false, error: `【${target.name}】当前生命值高于 0，无需稳伤` });
        return;
      }
      if ((target.deathSaves?.failures ?? 0) >= 3) {
        ack?.({
          ok: false,
          error: `☠️【${target.name}】已累计 3 次死亡豁免失败（阵亡），普通急救稳伤无效，须使用 3 环【回生术 (Revivify)】复活！`,
        });
        return;
      }
      if (target.deathSaves?.stable) {
        ack?.({ ok: false, error: `🩹【${target.name}】伤势已经稳定，请使用治疗法术/药水使其苏醒` });
        return;
      }
      const actor = payload.actorCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.actorCombatantId)
        : undefined;
      if (actor) {
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 5) {
            ack?.({ ok: false, error: `【${target.name}】距离 ${dist} 尺，急救稳伤需在 5 尺内` });
            return;
          }
        }
      }

      const actorName = payload.actorName || actor?.name || session.nickname;
      let stabilized = Boolean(payload.autoSuccess);
      let total = 10;

      if (!payload.autoSuccess) {
        const bonus = payload.medicineBonus ?? 0;
        const roll = rollDiceExpression(`1d20${bonus >= 0 ? `+${bonus}` : bonus}`, 'normal');
        if (session.role === 'PL') {
          applyPcHalflingLucky(room, roll, session.clientId, actorName, 'public');
        }
        total = roll.total;
        stabilized = roll.total >= 10;
        appendLog(io, room, {
          id: `stab-roll-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: actorName,
          senderRole: session.role,
          title: `急救稳伤（医药检定 · 目标 ${target.name}）`,
          roll,
          meta: { dcTarget: 10, dcSuccess: stabilized },
        });
      }

      if (stabilized) {
        target.deathSaves = {
          successes: target.deathSaves?.successes ?? 0,
          failures: target.deathSaves?.failures ?? 0,
          stable: true,
        };
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.ownerClientId) {
          const member = room.members[target.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:stabilized', {
              byName: actorName,
              viaKit: Boolean(payload.autoSuccess),
            });
          }
        }
      }

      appendLog(io, room, {
        id: `stab-res-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '急救稳伤',
        senderRole: session.role,
        content: stabilized
          ? `🩹【${actorName}】${payload.autoSuccess ? '使用治疗包直接止血' : `医药检定 ${total} ≥ DC 10`}，成功稳定了【${target.name}】的伤势（不再进行死亡豁免）！`
          : `❌【${actorName}】急救检定失败（${total} < DC 10），未能止住【${target.name}】的伤势。`,
      });

      ack?.({ ok: true, stabilized, total });
    }
  );

  // V22: BG3 House Rule "Help Up" (5ft, 1 Action -> wakes 0 HP non-dead ally with 1 HP, still Prone)
  socket.on(
    'combat:help-up',
    (
      payload: {
        actorCombatantId?: string;
        actorName?: string;
        targetCombatantId: string;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '无效的扶起参数' });
        return;
      }
      const { room, session } = ctx;
      if (!room.houseRules?.bg3HelpUpEnabled && session.role !== 'DM') {
        ack?.({
          ok: false,
          error: '当前为严格 5e 规则（仅支持医药 DC 10 稳伤或治疗唤醒）；DM 可在⚙️房规设置开启「BG3 扶起」',
        });
        return;
      }
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target || target.type !== 'pc') {
        ack?.({ ok: false, error: '仅可扶起倒地的玩家队友' });
        return;
      }
      if ((target.hp ?? 1) > 0) {
        ack?.({ ok: false, error: `【${target.name}】当前生命值高于 0，无需扶起` });
        return;
      }
      if ((target.deathSaves?.failures ?? 0) >= 3) {
        ack?.({
          ok: false,
          error: `☠️【${target.name}】已阵亡（3 次死亡豁免失败），无法直接扶起，须施放【回生术 (Revivify)】！`,
        });
        return;
      }
      const actor = payload.actorCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.actorCombatantId)
        : undefined;
      if (actor) {
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 5) {
            ack?.({ ok: false, error: `【${target.name}】距离 ${dist} 尺，扶起队友需在 5 尺内！` });
            return;
          }
        }
      }

      const actorName = payload.actorName || actor?.name || session.nickname;
      applyHpDeltaToCombatant(io, room, target, 1, `${actorName} 扶起唤醒 (BG3 房规)`, {
        ignoreModifiers: true,
      });
      appendLog(io, room, {
        id: `helpup-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '扶起队友',
        senderRole: session.role,
        content: `🤝【${actorName}】上前扶起了濒死倒地的【${target.name}】，使其以 1 HP 恢复意识（仍处于【倒地】状态，下回合可半速起身）！`,
      });
      ack?.({ ok: true });
    }
  );

  // V22: 5e Revivify (3rd-level Necromancy, Touch 5ft, 1 Action -> revives dead/0 HP PC with 1 HP!)
  socket.on(
    'combat:revivify',
    (
      payload: {
        actorCombatantId?: string;
        actorName?: string;
        targetCombatantId: string;
        viaScroll?: boolean;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '无效的回生术参数' });
        return;
      }
      const { room, session } = ctx;
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target || target.type !== 'pc') {
        ack?.({ ok: false, error: '仅能对阵亡或濒死的角色施放回生术' });
        return;
      }
      if ((target.hp ?? 1) > 0) {
        ack?.({ ok: false, error: `【${target.name}】仍存活（HP ${target.hp}），无需回生术` });
        return;
      }
      const actor = payload.actorCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.actorCombatantId)
        : undefined;
      if (actor) {
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 5) {
            ack?.({ ok: false, error: `【${target.name}】距离 ${dist} 尺，【回生术】射程为触及 5 尺！` });
            return;
          }
        }
      }

      const actorName = payload.actorName || actor?.name || session.nickname;
      applyHpDeltaToCombatant(
        io,
        room,
        target,
        1,
        `${actorName} 施放【回生术${payload.viaScroll ? '（卷轴）' : ''}】复活`,
        { ignoreModifiers: true, isRevive: true }
      );
      appendLog(io, room, {
        id: `revivify-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '3环死灵 · 回生术',
        senderRole: session.role,
        content: `✨【${actorName}】触及倒下的【${target.name}】并施放【回生术${payload.viaScroll ? '（魔法卷轴）' : ''}】！圣洁的复活金光将魂魄召回躯壳，【${target.name}】以 1 HP 重获新生（清空全部死亡豁免，仍处于【倒地】状态）！`,
      });
      ack?.({ ok: true });
    }
  );

  // 5e Battle Consumables Engine (Potions, Thrown Potions, Antitoxin, Healer's Kit, Holy Water, Alchemist's Fire, Acid, Grease)
  socket.on(
    'combat:use-item',
    (
      payload: {
        actorCombatantId?: string;
        actorName: string;
        targetCombatantId?: string;
        itemName: string;
        effectType: 'heal' | 'cure_poison' | 'damage_throw' | 'stabilize' | 'temp_hp' | 'save_condition';
        diceExpr?: string;
        damageType?: string;
        rangeFt?: number;
        saveAbility?: AbilityKey;
        saveDc?: number;
        applyConditionOnFail?: ConditionTag;
        effectiveVsTypes?: string[];
      },
      ack?: (res: { ok: boolean; error?: string; amount?: number }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.itemName) {
        ack?.({ ok: false, error: '无效的道具参数' });
        return;
      }
      const { room, session } = ctx;
      if (
        session.role !== 'DM' &&
        payload.actorCombatantId &&
        !canSessionControlCombatant(session, room, payload.actorCombatantId)
      ) {
        ack?.({ ok: false, error: '无权代他人角色使用战斗消耗品' });
        return;
      }
      const actor = payload.actorCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.actorCombatantId)
        : undefined;
      const target = payload.targetCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.targetCombatantId)
        : actor;

      if (!target) {
        ack?.({ ok: false, error: '请先锁定目标单位（或将自己加入先攻表）' });
        return;
      }

      const isSelf = actor ? target.id === actor.id : false;
      const maxRange = payload.rangeFt ?? 20;
      if (!isSelf && actor) {
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > maxRange) {
            ack?.({
              ok: false,
              error: `【${target.name}】距离 ${dist} 尺，超出【${payload.itemName}】使用射程（${maxRange} 尺）`,
            });
            return;
          }
        }
      }

      const actorName = payload.actorName || actor?.name || session.nickname;
      const verb = isSelf
        ? '饮用/使用了'
        : maxRange <= 5
          ? `向【${target.name}】喂服/使用了`
          : `向【${target.name}】投掷了`;

      if (payload.effectType === 'heal') {
        if (target.type === 'pc' && (target.hp ?? 1) <= 0 && (target.deathSaves?.failures ?? 0) >= 3) {
          ack?.({
            ok: false,
            error: `☠️【${target.name}】已阵亡（3 次死亡豁免失败），治疗药水无法起死回生，须使用【回生术 (Revivify)】！`,
          });
          return;
        }
        const rollRes = tryRollDiceExpression(payload.diceExpr || '2d4+2', 'normal');
        if (!rollRes.ok) {
          ack?.({ ok: false, error: `道具治疗公式无效：${rollRes.error}` });
          return;
        }
        const roll = rollRes.result;
        appendLog(io, room, {
          id: `item-roll-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: actorName,
          senderRole: session.role,
          title: `${payload.itemName}（${isSelf ? '自饮回复' : `投掷/喂服 → ${target.name}`}）`,
          roll,
        });
        applyHpDeltaToCombatant(io, room, target, roll.total, `${payload.itemName}治疗`);
        if (room.houseRules?.narrativeLogEnabled !== false) {
          appendLog(io, room, {
            id: `item-nar-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: target.isHidden ? 'dm' : 'public',
            senderName: '道具效果',
            senderRole: session.role,
            content: isSelf
              ? `🧪 ${actorName} 仰头喝下【${payload.itemName}】，温热的红光迅速抚平了身上的伤口！`
              : `🧪 ${actorName} 精准抛出【${payload.itemName}】，药瓶在【${target.name}】身旁炸开化作治愈微光！`,
          });
        }
        ack?.({ ok: true, amount: roll.total });
        return;
      }

      if (payload.effectType === 'temp_hp') {
        const rollRes = tryRollDiceExpression(payload.diceExpr || '10', 'normal');
        if (!rollRes.ok) {
          ack?.({ ok: false, error: `临时生命值公式无效：${rollRes.error}` });
          return;
        }
        const roll = rollRes.result;
        const nextTemp = Math.max(target.tempHp || 0, roll.total);
        target.tempHp = nextTemp;
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          syncMemberFromCombatant(io, room, target);
          const member = room.members[target.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:hp-synced', {
              hp: target.hp ?? 0,
              tempHp: nextTemp,
              conditions: target.conditions,
              delta: 0,
              reason: `${payload.itemName} 赋予 ${roll.total} 点临时生命值`,
            });
          }
        }
        appendLog(io, room, {
          id: `item-thp-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '道具效果',
          senderRole: session.role,
          content: `🛡️ ${actorName} ${verb}【${payload.itemName}】，【${target.name}】获得 ${roll.total} 点临时生命值！`,
        });
        ack?.({ ok: true, amount: roll.total });
        return;
      }

      if (payload.effectType === 'cure_poison') {
        target.conditions = target.conditions.filter((c) => c !== '中毒');
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          syncMemberFromCombatant(io, room, target);
          const member = room.members[target.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:condition-delta', {
              add: [],
              remove: ['中毒'],
              conditions: target.conditions,
            });
          }
        }
        appendLog(io, room, {
          id: `item-cure-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '道具效果',
          senderRole: session.role,
          content: `🌿 ${actorName} ${verb}【${payload.itemName}】，清除了【${target.name}】的【中毒】状态！`,
        });
        ack?.({ ok: true });
        return;
      }

      if (payload.effectType === 'stabilize') {
        if (target.type !== 'pc' || (target.hp ?? 1) > 0) {
          ack?.({ ok: false, error: `【${target.name}】当前不处于 0 HP 濒死状态` });
          return;
        }
        if ((target.deathSaves?.failures ?? 0) >= 3) {
          ack?.({
            ok: false,
            error: `☠️【${target.name}】已阵亡（3 次死亡豁免失败），治疗包无法复活，须使用【回生术 (Revivify)】！`,
          });
          return;
        }
        target.deathSaves = {
          successes: target.deathSaves?.successes ?? 0,
          failures: target.deathSaves?.failures ?? 0,
          stable: true,
        };
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.ownerClientId) {
          const member = room.members[target.ownerClientId];
          if (member?.socketId) {
            io.to(member.socketId).emit('character:stabilized', {
              byName: actorName,
              viaKit: true,
            });
          }
        }
        appendLog(io, room, {
          id: `item-kit-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '治疗包急救',
          senderRole: session.role,
          content: `🩹 ${actorName} 使用【${payload.itemName}】为【${target.name}】迅速包扎止血，伤势已直接稳定！`,
        });
        ack?.({ ok: true });
        return;
      }

      if (payload.effectType === 'damage_throw') {
        if (payload.effectiveVsTypes && payload.effectiveVsTypes.length > 0) {
          const rawType = `${target.statBlock?.sizeAndType || ''} ${target.statBlock?.category || ''} ${target.name}`;
          const matched = payload.effectiveVsTypes.some((kw) => rawType.includes(kw));
          if (!matched) {
            appendLog(io, room, {
              id: `item-noeff-${Date.now()}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: target.isHidden ? 'dm' : 'public',
              senderName: '道具效果',
              senderRole: session.role,
              content: `💧 ${actorName} 向【${target.name}】泼洒了【${payload.itemName}】，但该目标并非不死生物或邪魔，未造成伤害！`,
            });
            ack?.({ ok: true, amount: 0 });
            return;
          }
        }
        const rollRes = tryRollDiceExpression(payload.diceExpr || '2d6', 'normal');
        if (!rollRes.ok) {
          ack?.({ ok: false, error: `投掷伤害公式无效：${rollRes.error}` });
          return;
        }
        const roll = rollRes.result;
        appendLog(io, room, {
          id: `item-dmg-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: actorName,
          senderRole: session.role,
          title: `投掷 ${payload.itemName} → ${target.name}`,
          roll,
        });
        applyHpDeltaToCombatant(
          io,
          room,
          target,
          -roll.total,
          `${payload.itemName}（${payload.damageType || '火焰'}伤害）`,
          { damageType: payload.damageType || '火焰' }
        );
        ack?.({ ok: true, amount: roll.total });
        return;
      }

      if (payload.effectType === 'save_condition' && payload.saveAbility && payload.saveDc) {
        resolveTargetSavingThrow(io, room, target, {
          sourceName: actorName,
          effectName: payload.itemName,
          saveAbility: payload.saveAbility,
          saveDc: payload.saveDc,
          applyConditionOnFail: payload.applyConditionOnFail,
        });
        ack?.({ ok: true });
        return;
      }

      ack?.({ ok: true });
    }
  );

  // 5e Boss Legendary Action Expenditure (DM-only off-turn boss actions!)
  socket.on(
    'combat:use-legendary-action',
    (
      payload: { combatantId: string; cost: number; actionName: string },
      ack?: (res: { ok: boolean; remaining?: number; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false, error: '仅 DM 可消耗传奇动作' });
        return;
      }
      const { room } = ctx;
      const boss = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!boss || !boss.legendaryActions) {
        ack?.({ ok: false, error: '该单位没有传奇动作池' });
        return;
      }
      const cost = Math.max(1, Math.min(3, payload.cost || 1));
      if (boss.legendaryActions.current < cost) {
        ack?.({ ok: false, error: `传奇动作点不足（剩余 ${boss.legendaryActions.current}/${boss.legendaryActions.max}）` });
        return;
      }
      boss.legendaryActions.current -= cost;
      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `la-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: boss.isHidden ? 'dm' : 'public',
        senderName: 'Boss 传奇动作',
        senderRole: 'DM',
        content: `👑【${boss.name}】在回合间隙消耗 ${cost} 点传奇动作，发动【${payload.actionName}】！（剩余 ${boss.legendaryActions.current}/${boss.legendaryActions.max}）`,
      });
      ack?.({ ok: true, remaining: boss.legendaryActions.current });
    }
  );

  // DM Omnipotent DIY / Free Override Handler (adjust ANY combatant stats, custom monster actions, or grant PL inspiration/items!)
  socket.on(
    'combat:dm-override',
    (
      payload: {
        combatantId: string;
        patch?: {
          name?: string;
          hp?: number;
          maxHp?: number;
          tempHp?: number;
          ac?: number;
          tempAcBonus?: number;
          initiative?: number;
          speed?: number;
          cover?: CoverLevel;
          exhaustion?: number;
          resistances?: string[];
          immunities?: string[];
          vulnerabilities?: string[];
          conditions?: ConditionTag[];
          hiddenStealth?: number | null;
          grappledBy?: { combatantId?: string; name: string; escapeDc: number } | null;
          frightenedBy?: { combatantId: string; name: string } | null;
          knockedOut?: boolean;
          customBuffs?: CustomBuff[];
          legendaryResistances?: { current: number; max: number };
          legendaryActions?: { current: number; max: number };
          turnEconomy?: Partial<{
            actions: number;
            bonusActions: number;
            reactions: number;
            movementRemaining: number;
          }>;
          customActions?: MonsterAction[];
        };
        grantInspiration?: boolean;
        giveItem?: InventoryItem;
        note?: string;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.combatantId) {
        ack?.({ ok: false, error: '仅 DM 可执行自由裁决修改' });
        return;
      }
      const { room } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) {
        ack?.({ ok: false, error: '未找到目标单位' });
        return;
      }

      const p = payload.patch || {};
      if (p.name !== undefined) c.name = p.name;
      if (p.maxHp !== undefined) c.maxHp = Math.max(1, Math.floor(p.maxHp));
      if (p.hp !== undefined) c.hp = Math.max(0, Math.floor(p.hp));
      if (p.tempHp !== undefined) c.tempHp = Math.max(0, Math.floor(p.tempHp));
      if (p.ac !== undefined) c.ac = Math.max(1, Math.floor(p.ac));
      if (p.tempAcBonus !== undefined) c.tempAcBonus = Math.floor(p.tempAcBonus);
      if (p.cover !== undefined) c.cover = p.cover;
      if (p.exhaustion !== undefined) {
        applyExhaustionLevelEffects(io, room, c, p.exhaustion);
      }
      if (p.resistances !== undefined) c.resistances = p.resistances;
      if (p.immunities !== undefined) c.immunities = p.immunities;
      if (p.vulnerabilities !== undefined) c.vulnerabilities = p.vulnerabilities;
      const wasConcentrating = c.conditions.includes('专注');
      if (p.conditions !== undefined) {
        c.conditions = p.conditions;
        if (wasConcentrating && !c.conditions.includes('专注')) {
          clearConcentrationLinks(io, room, c, 'DM 移除专注状态');
        }
      }
      if (p.hiddenStealth !== undefined) c.hiddenStealth = p.hiddenStealth ?? undefined;
      if (p.grappledBy !== undefined) c.grappledBy = p.grappledBy ?? undefined;
      if (p.frightenedBy !== undefined) c.frightenedBy = p.frightenedBy ?? undefined;
      if (p.knockedOut !== undefined) c.knockedOut = p.knockedOut;
      if (p.customBuffs !== undefined) c.customBuffs = p.customBuffs;
      if (p.legendaryResistances !== undefined) c.legendaryResistances = p.legendaryResistances;
      if (p.legendaryActions !== undefined) c.legendaryActions = p.legendaryActions;
      if (p.speed !== undefined) {
        if (!c.turnEconomy) c.turnEconomy = createDefaultTurnEconomy(p.speed);
        c.turnEconomy.maxMovement = Math.max(0, Math.floor(p.speed));
        if (c.statBlock) {
          c.statBlock = { ...cloneMonsterStatBlock(c.statBlock), speed: Math.max(0, Math.floor(p.speed)) };
        }
      }
      if (p.turnEconomy) {
        if (!c.turnEconomy) c.turnEconomy = createDefaultTurnEconomy(c.statBlock?.speed || 30);
        if (p.turnEconomy.actions !== undefined) c.turnEconomy.actions = Math.max(0, p.turnEconomy.actions);
        if (p.turnEconomy.bonusActions !== undefined) c.turnEconomy.bonusActions = Math.max(0, p.turnEconomy.bonusActions);
        if (p.turnEconomy.reactions !== undefined) c.turnEconomy.reactions = Math.max(0, p.turnEconomy.reactions);
        if (p.turnEconomy.movementRemaining !== undefined) {
          c.turnEconomy.movementRemaining = Math.max(0, p.turnEconomy.movementRemaining);
        }
      }
      if (p.customActions && (c.type === 'monster' || c.type === 'npc')) {
        const sb = resolveMonsterStatBlock(c);
        c.statBlock = { ...sb, actions: p.customActions };
      }
      if (p.initiative !== undefined) {
        c.initiative = p.initiative;
        const activeId =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }
      c.healthTier = computeHealthTier(c.hp, c.maxHp);
      broadcastCombat(io, room);

      // Sync direct overrides / Inspiration / Gifted Item back to the owning PL client!
      if (c.type === 'pc' && c.ownerClientId) {
        const member = room.members[c.ownerClientId];
        if (member?.characterSummary) {
          if (p.hp !== undefined) member.characterSummary.hp = c.hp!;
          if (p.maxHp !== undefined) member.characterSummary.maxHp = c.maxHp!;
          if (p.tempHp !== undefined) member.characterSummary.tempHp = c.tempHp!;
          if (p.ac !== undefined) member.characterSummary.ac = c.ac!;
          if (p.cover !== undefined) member.characterSummary.cover = c.cover;
          if (p.exhaustion !== undefined) member.characterSummary.exhaustion = c.exhaustion;
          if (p.conditions !== undefined) member.characterSummary.conditions = c.conditions;
          if (p.customBuffs !== undefined) member.characterSummary.customBuffs = c.customBuffs;
          if (member.characterSheet && p.customBuffs !== undefined) {
            member.characterSheet.customBuffs = c.customBuffs;
          }
          broadcastMembers(io, room);
        }
        if (member?.socketId) {
          if (p.customBuffs !== undefined) {
            io.to(member.socketId).emit('character:buffs-synced', {
              customBuffs: c.customBuffs || [],
            });
          }
          io.to(member.socketId).emit('character:dm-override', {
            hp: p.hp !== undefined ? c.hp : undefined,
            maxHp: p.maxHp !== undefined ? c.maxHp : undefined,
            tempHp: p.tempHp !== undefined ? c.tempHp : undefined,
            ac: p.ac !== undefined ? c.ac : undefined,
            speed: p.speed,
            exhaustion: p.exhaustion !== undefined ? c.exhaustion : undefined,
            conditions: p.conditions !== undefined || p.exhaustion !== undefined ? c.conditions : undefined,
            inspiration: payload.grantInspiration,
            giveItem: payload.giveItem,
            note: payload.note,
          });
        }
      }

      const logDetails: string[] = [];
      if (payload.grantInspiration) logDetails.push('授予【激励点】');
      if (payload.giveItem) logDetails.push(`发放道具【${payload.giveItem.name} ×${payload.giveItem.quantity}】`);
      if (p.cover !== undefined) logDetails.push(`掩体调整`);
      if (p.exhaustion !== undefined) logDetails.push(`力竭 → ${c.exhaustion} 级`);
      if (payload.note) logDetails.push(payload.note);
      if (logDetails.length > 0) {
        appendLog(io, room, {
          id: `dm-ov-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: c.type === 'monster' ? 'dm' : 'public',
          senderName: 'DM 裁决',
          senderRole: 'DM',
          content: `🎛️ DM 对【${c.name}】执行裁决：${logDetails.join(' · ')}`,
        });
      }

      ack?.({ ok: true });
    }
  );

  // 5e Death Save Wakeup (Nat 20 or House-Rule 3rd Success): restores 1 HP, removes 昏迷 (keeps 倒地!), restores turn movement on own turn!
  socket.on(
    'combat:death-save-wake',
    (
      payload: { combatantId?: string; reason?: string },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const c = payload?.combatantId
        ? room.combat.combatants.find((x) => x.id === payload.combatantId)
        : room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === session.clientId);
      if (!c) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      c.hp = Math.max(1, c.hp || 0);
      c.conditions = c.conditions.filter((t) => t !== '昏迷');
      if (!c.conditions.includes('倒地')) {
        c.conditions = [...c.conditions, '倒地'];
      }
      c.healthTier = computeHealthTier(c.hp, c.maxHp);
      const activeCmb =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]
          : undefined;
      if (activeCmb?.id === c.id) {
        const baseMove = c.turnEconomy?.maxMovement || room.members[c.ownerClientId || '']?.characterSummary?.speed || 30;
        const exh = getExhaustionEffects5e(c.exhaustion);
        const effMove = exh.speedZero ? 0 : exh.speedHalved ? Math.max(5, Math.floor(baseMove / 2)) : baseMove;
        if (!c.turnEconomy) {
          c.turnEconomy = createDefaultTurnEconomy(baseMove);
        }
        if (c.turnEconomy.movementRemaining === 0) {
          c.turnEconomy.movementRemaining = effMove;
        }
      }
      if (c.ownerClientId && room.members[c.ownerClientId]?.characterSummary) {
        c.deathSaves = { successes: 0, failures: 0, stable: false };
        syncMemberFromCombatant(io, room, c);
      }
      broadcastCombat(io, room);
      appendLog(io, room, {
        id: `dswake-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '濒死苏醒',
        senderRole: session.role,
        content: `✨【${c.name}】${payload.reason || '恢复 1 点生命值并苏醒'}！（仍处于【倒地】状态，本回合可消耗一半移速起身并正常行动）`,
      });
      ack?.({ ok: true });
    }
  );

  // 5e Automated Reaction Spell Resolution (Shield / Absorb Elements / Hellish Rebuke / Counterspell)
  socket.on(
    'combat:resolve-reaction-spell',
    (
      payload: {
        spellKind: ReactionSpellKind;
        casterCombatantId?: string;
        casterName: string;
        castLevel: number;
        spellSaveDc?: number;
        spellAbilityMod?: number;
        attackerCombatantId?: string;
        attackerName?: string;
        attackRollTotal?: number;
        attackBonus?: number;
        targetAcBefore?: number;
        damageAmount?: number;
        damageType?: string;
        enemySpellLevel?: number;
        dexMod?: number;
        characterLevel?: number;
        superiorityDie?: number;
      },
      ack?: (res: { ok: boolean; deflected?: boolean; countered?: boolean; refundedHp?: number; reducedBy?: number; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.spellKind) {
        ack?.({ ok: false, error: '无效的反应法术参数' });
        return;
      }
      const { room, session } = ctx;
      const caster = payload.casterCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.casterCombatantId)
        : room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === session.clientId);

      // Ownership check: PLs can only trigger reactions for their own PC combatant!
      if (session.role !== 'DM') {
        if (!caster || caster.type !== 'pc' || caster.ownerClientId !== session.clientId) {
          ack?.({ ok: false, error: '无权代他人或怪物触发反应' });
          return;
        }
      }

      if (caster?.turnEconomy && caster.turnEconomy.reactions > 0) {
        caster.turnEconomy.reactions -= 1;
      }

      if (payload.spellKind === 'shield') {
        const isDmMonsterShield =
          session.role === 'DM' &&
          caster &&
          (caster.type === 'monster' || caster.type === 'npc');
        if (caster) {
          caster.tempAcBonus = Math.max(caster.tempAcBonus || 0, 5);
          // Spend 1st+ level monster spell slot if monster is casting Shield
          if (isDmMonsterShield && caster.monsterSpellSlots) {
            const availLvl = Object.keys(caster.monsterSpellSlots)
              .map(Number)
              .sort((a, b) => a - b)
              .find((lvl) => {
                const sl = caster.monsterSpellSlots![lvl];
                return sl && sl.used < sl.max;
              });
            if (availLvl !== undefined) {
              caster.monsterSpellSlots[availLvl].used += 1;
            }
          }
          if (caster.ownerClientId && room.members[caster.ownerClientId]?.characterSummary) {
            room.members[caster.ownerClientId].characterSummary!.tempAcBonus = caster.tempAcBonus;
          }
          syncMemberFromCombatant(io, room, caster);
          broadcastCombat(io, room);
        }
        const newAc = caster ? getEffectiveAc(caster) : (payload.targetAcBefore || 12) + 5;
        const isMagicMissile = payload.damageType === 'magic_missile';
        const deflected = isMagicMissile
          ? true
          : payload.attackRollTotal !== undefined
            ? payload.attackRollTotal < newAc
            : false;

        let rolledBackDmg = 0;
        if (deflected && caster) {
          // V21: If attacker already rolled & applied damage within the last 20s before Shield clicked, auto-rollback!
          const rb = rollbackRecentDamageForShield(io, room, caster.id);
          if (rb.rolledBack) {
            rolledBackDmg = rb.refundedDamage;
          }
          io.to(dmChannel(room.roomCode)).emit('combat:shield-deflected', {
            casterName: payload.casterName,
            casterCombatantId: caster.id,
            newAc,
            attackRollTotal: payload.attackRollTotal,
            rolledBackDmg,
          });
          io.to(plChannel(room.roomCode)).emit('combat:shield-deflected', {
            casterName: payload.casterName,
            casterCombatantId: caster.id,
            ...(isDmMonsterShield ? {} : { newAc }),
            attackRollTotal: payload.attackRollTotal,
            rolledBackDmg,
          });
        }

        const rollbackNote =
          rolledBackDmg > 0 ? `（并自动退回已结算的 ${rolledBackDmg} 点伤害）` : '';
        const acDisplay = isDmMonsterShield ? '+5 AC' : `+5 AC → ${newAc}`;
        appendLog(io, room, {
          id: `rx-shield-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '反应法术 · 护盾术',
          senderRole: session.role,
          content: isMagicMissile
            ? `🛡️【${payload.casterName}】以反应施放【护盾术】(${acDisplay})，奥术力场彻底免疫了【魔法飞弹】${rollbackNote}！`
            : deflected
              ? `🛡️【${payload.casterName}】以反应施放【护盾术】(${acDisplay})，正面挡下了 ${payload.attackerName || '敌人'} 的攻击${rollbackNote}！`
              : `🛡️【${payload.casterName}】以反应施放【护盾术】，AC 临时提升 +5（持续至下回合开始）！`,
        });
        ack?.({ ok: true, deflected, refundedHp: rolledBackDmg });
        return;
      }

      if (payload.spellKind === 'absorb_elements') {
        let alreadyResistant = false;
        if (caster && payload.damageType) {
          const dtype = payload.damageType.trim();
          const ownerM =
            caster.type === 'pc' && caster.ownerClientId ? room.members[caster.ownerClientId] : undefined;
          const racialRes = ownerM
            ? getRacialResistances5e(
                ownerM.characterSheet?.race || ownerM.characterSummary?.race,
                ownerM.characterSheet?.featuresAndNotes
              )
            : [];
          const existingRes = [
            ...(caster.resistances || []),
            ...racialRes,
            ...((caster.customBuffs || []).flatMap((b) => b.resistances || [])),
            ...(caster.absorbElementsResistance ? [caster.absorbElementsResistance] : []),
          ];
          alreadyResistant = existingRes.some((r) => dtype.includes(r) || r.includes(dtype));
        }
        // V26.1: PHB p.197 Resistance does NOT stack! Only refund half if caster did NOT already have resistance to this element.
        const refund = alreadyResistant ? 0 : Math.floor((payload.damageAmount || 0) / 2);
        if (caster) {
          if (payload.damageType) {
            caster.absorbElementsResistance = payload.damageType;
          }
          if (refund > 0) {
            applyHpDeltaToCombatant(
              io,
              room,
              caster,
              refund,
              `吸收元素减半抵消（${payload.damageType || '元素'}）`
            );
          } else {
            broadcastCombat(io, room);
          }
        }
        const extraDice = `${Math.max(1, payload.castLevel || 1)}d6`;
        appendLog(io, room, {
          id: `rx-abs-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '反应法术 · 吸收元素',
          senderRole: session.role,
          content: `🌊【${payload.casterName}】以反应施放【吸收元素】，获得持续至下回合开始的【${payload.damageType || '元素'}伤害抗性】${
            alreadyResistant
              ? '（已有同类抗性不叠加，仅蓄能元素伤害）'
              : `（立即退血 +${refund} HP）`
          }，下回合首次近战命中将额外造成独立 +${extraDice} ${payload.damageType || '元素'}伤害！`,
        });
        ack?.({ ok: true, refundedHp: refund });
        return;
      }

      if (payload.spellKind === 'hellish_rebuke') {
        if (caster) broadcastCombat(io, room);
        const attacker =
          (payload.attackerCombatantId
            ? room.combat.combatants.find((x) => x.id === payload.attackerCombatantId)
            : undefined) ||
          (payload.attackerName
            ? room.combat.combatants.find(
                (x) => x.id !== caster?.id && x.name === payload.attackerName
              )
            : undefined);
        const diceCount = 1 + Math.max(1, payload.castLevel || 1);
        const dmgRoll = rollDiceExpression(`${diceCount}d10`, 'normal');
        appendLog(io, room, {
          id: `rx-hr-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: payload.casterName,
          senderRole: session.role,
          title: `反应法术 · 炼狱叱喝 (${payload.castLevel || 1}环火焰反击${attacker ? ` → ${attacker.name}` : ''})`,
          roll: dmgRoll,
        });
        if (attacker) {
          resolveTargetSavingThrow(io, room, attacker, {
            sourceName: payload.casterName,
            effectName: '炼狱叱喝',
            saveAbility: 'dex',
            saveDc: payload.spellSaveDc || 13,
            pendingDamage: dmgRoll.total,
            damageType: '火焰',
            saveHalfOnSuccess: true,
          });
        } else {
          appendLog(io, room, {
            id: `rx-hr-miss-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '反应法术 · 炼狱叱喝',
            senderRole: session.role,
            content: `🔥【${payload.casterName}】释放【炼狱叱喝】（火焰伤害 ${dmgRoll.total}，敏捷豁免 DC ${payload.spellSaveDc || 13} 减半），未匹配到在场攻击者单位，请 DM 手动结算。`,
          });
        }
        ack?.({ ok: true });
        return;
      }

      if (payload.spellKind === 'counterspell') {
        if (caster) broadcastCombat(io, room);
        const enemyLvl = payload.enemySpellLevel || 3;
        const castLvl = Math.max(3, payload.castLevel || 3);
        let countered = castLvl >= enemyLvl;
        if (!countered) {
          const mod = payload.spellAbilityMod ?? 3;
          const dc = 10 + enemyLvl;
          const chk = rollDiceExpression(`1d20${mod >= 0 ? `+${mod}` : mod}`, 'normal');
          if (session.role === 'PL') {
            applyPcHalflingLucky(room, chk, session.clientId, payload.casterName, 'public');
          }
          countered = chk.total >= dc;
          appendLog(io, room, {
            id: `rx-cs-chk-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: 'public',
            senderName: payload.casterName,
            senderRole: session.role,
            title: `法术反制检定（对抗 ${enemyLvl} 环法术）`,
            roll: chk,
            meta: { dcTarget: dc, dcSuccess: countered },
          });
        }
        let cancelledBatches = 0;
        if (countered) {
          // V25: Actually cancel any pending SaveBatch initiated by the countered enemy caster!
          cancelledBatches = cancelRecentSaveBatchesByCaster(io, room, payload.attackerName);
        }
        appendLog(io, room, {
          id: `rx-cs-res-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '反应法术 · 法术反制',
          senderRole: session.role,
          content: countered
            ? `🚫【${payload.casterName}】以 ${castLvl} 环施放【法术反制】，成功彻底打断了【${payload.attackerName || '敌人'}】的 ${enemyLvl} 环法术${cancelledBatches > 0 ? '（并自动中止其待结算豁免批次）' : ''}！`
            : `❌【${payload.casterName}】的【法术反制】未能压制【${payload.attackerName || '敌人'}】的 ${enemyLvl} 环法术，敌方法术照常生效！`,
        });
        ack?.({ ok: true, countered });
        return;
      }

      if (payload.spellKind === 'uncanny_dodge') {
        const refund = Math.floor((payload.damageAmount || 0) / 2);
        if (caster && refund > 0) {
          applyHpDeltaToCombatant(io, room, caster, refund, '直觉闪避减半退血');
        } else if (caster) {
          broadcastCombat(io, room);
        }
        appendLog(io, room, {
          id: `rx-ud-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '职业反应 · 直觉闪避',
          senderRole: session.role,
          content: `💨【${payload.casterName}】消耗 1 反应发动游荡者【直觉闪避】，将本次攻击伤害减半（立即回复 +${refund} HP）！`,
        });
        ack?.({ ok: true, refundedHp: refund });
        return;
      }

      if (payload.spellKind === 'deflect_missiles') {
        const bonus =
          (payload.dexMod ?? (payload as { abilityMod?: number }).abilityMod ?? 0) +
          (payload.characterLevel ?? (payload as { monkLevel?: number }).monkLevel ?? 1);
        const roll = rollDiceExpression(`1d10${bonus >= 0 ? `+${bonus}` : bonus}`, 'normal');
        const refund = Math.min(payload.damageAmount || 0, Math.max(0, roll.total));
        appendLog(io, room, {
          id: `rx-dm-roll-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: payload.casterName,
          senderRole: session.role,
          title: '职业反应 · 拨挡飞箭减伤',
          roll,
        });
        if (caster && refund > 0) {
          applyHpDeltaToCombatant(io, room, caster, refund, '拨挡飞箭减伤退血');
        } else if (caster) {
          broadcastCombat(io, room);
        }
        appendLog(io, room, {
          id: `rx-dm-res-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '职业反应 · 拨挡飞箭',
          senderRole: session.role,
          content: `🥋【${payload.casterName}】徒手格挡远程箭矢，减伤 ${roll.total} 点（回复 +${refund} HP）${
            roll.total >= (payload.damageAmount || 0) ? '，并将箭矢稳稳接在手中！' : '！'
          }`,
        });
        ack?.({ ok: true, refundedHp: refund, reducedBy: roll.total });
        return;
      }

      if (payload.spellKind === 'bm_parry') {
        const die = payload.superiorityDie || 8;
        const dexMod = payload.dexMod ?? (payload as { abilityMod?: number }).abilityMod ?? 0;
        const roll = rollDiceExpression(`1d${die}${dexMod >= 0 ? `+${dexMod}` : dexMod}`, 'normal');
        const refund = Math.min(payload.damageAmount || 0, Math.max(0, roll.total));
        appendLog(io, room, {
          id: `rx-parry-roll-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: payload.casterName,
          senderRole: session.role,
          title: '战技反应 · 招架减伤',
          roll,
        });
        if (caster && refund > 0) {
          applyHpDeltaToCombatant(io, room, caster, refund, '战技招架减伤退血');
        } else if (caster) {
          broadcastCombat(io, room);
        }
        ack?.({ ok: true, refundedHp: refund, reducedBy: roll.total });
        return;
      }

      if (payload.spellKind === 'bm_riposte') {
        if (caster) broadcastCombat(io, room);
        appendLog(io, room, {
          id: `rx-rip-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战技反应 · 反击',
          senderRole: session.role,
          content: `⚔️【${payload.casterName}】抓住【${payload.attackerName || '敌人'}】近战落空的破绽，消耗 1 反应与 1 枚卓越骰发动【反击 (Riposte)】！`,
        });
        ack?.({ ok: true });
        return;
      }

      if (payload.spellKind === 'protection') {
        if (caster) broadcastCombat(io, room);
        // Use real attacker hit bonus (from payload or monster statBlock) instead of bare 1d20!
        const attackerCmb = payload.attackerCombatantId
          ? room.combat.combatants.find((x) => x.id === payload.attackerCombatantId)
          : undefined;
        const atkBonus =
          typeof payload.attackBonus === 'number' && Number.isFinite(payload.attackBonus)
            ? payload.attackBonus
            : attackerCmb?.statBlock?.actions?.find((a) => typeof a.attackBonus === 'number')?.attackBonus ?? 0;
        const rerollExpr = atkBonus === 0 ? '1d20' : `1d20${atkBonus > 0 ? `+${atkBonus}` : atkBonus}`;
        const reroll = rollDiceExpression(rerollExpr, 'normal');
        const origTotal = payload.attackRollTotal ?? 15;
        const targetAc = payload.targetAcBefore ?? 15;
        const effectiveTotal = Math.min(origTotal, reroll.total);
        const deflected = effectiveTotal < targetAc && origTotal >= targetAc;
        appendLog(io, room, {
          id: `rx-prot-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: payload.casterName,
          senderRole: session.role,
          title: `战斗风格 · 护卫（举盾施加劣势重骰 ${rerollExpr} → 对抗 AC ${targetAc}）`,
          roll: reroll,
        });
        appendLog(io, room, {
          id: `rx-prot-res-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战斗风格 · 护卫',
          senderRole: session.role,
          content: deflected
            ? `🛡️【${payload.casterName}】以反应举盾掩护 5 尺内盟友，迫使【${payload.attackerName || '敌人'}】劣势重掷出 ${reroll.total}（< AC ${targetAc}），成功偏折了这次攻击！`
            : `🛡️【${payload.casterName}】举盾施展【护卫】迫使敌人劣势重掷（${reroll.total}，取低值 ${effectiveTotal} ≥ AC ${targetAc}），攻击仍穿透了防线！`,
        });
        ack?.({ ok: true, deflected });
        return;
      }

      if (payload.spellKind === 'sentinel_strike') {
        if (caster) broadcastCombat(io, room);
        appendLog(io, room, {
          id: `rx-sent-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '专长反应 · 哨兵',
          senderRole: session.role,
          content: `⚔️【${payload.casterName}】触发【哨兵】专长，抓住【${payload.attackerName || '敌人'}】攻击盟友的瞬间，消耗 1 反应发动近战反击！`,
        });
        ack?.({ ok: true });
        return;
      }

      if (payload.spellKind === 'feather_fall') {
        // V26.1: Actually refund fall damage & clear Prone on the falling ally!
        const fallenTarget = payload.attackerCombatantId
          ? room.combat.combatants.find((x) => x.id === payload.attackerCombatantId)
          : caster;
        const refunded = Math.max(0, Math.floor(payload.damageAmount || 0));
        if (fallenTarget) {
          if (refunded > 0) {
            applyHpDeltaToCombatant(io, room, fallenTarget, refunded, '羽落术免除坠落伤害');
          }
          if (fallenTarget.conditions.includes('倒地')) {
            fallenTarget.conditions = fallenTarget.conditions.filter((c) => c !== '倒地');
            syncMemberFromCombatant(io, room, fallenTarget);
            if (fallenTarget.type === 'pc' && fallenTarget.ownerClientId) {
              const m = room.members[fallenTarget.ownerClientId];
              if (m?.socketId) {
                io.to(m.socketId).emit('character:condition-delta', {
                  add: [],
                  remove: ['倒地'],
                  conditions: fallenTarget.conditions,
                });
              }
            }
          }
        }
        if (caster || fallenTarget) broadcastCombat(io, room);
        appendLog(io, room, {
          id: `rx-ff-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '反应法术 · 羽落术',
          senderRole: session.role,
          content: `🪶【${payload.casterName}】以反应施放【羽落术】，接住【${fallenTarget?.name || payload.attackerName || '坠落盟友'}】安全缓降${
            refunded > 0 ? `（退回 ${refunded} 点坠落伤害并免除倒地）` : '（免受全部坠落伤害）'
          }！`,
        });
        ack?.({ ok: true, refundedHp: refunded });
        return;
      }

      if (payload.spellKind === 'monster_parry') {
        if (caster) {
          caster.tempAcBonus = Math.max(caster.tempAcBonus || 0, 2);
          broadcastCombat(io, room);
        }
        const newAc = caster ? getEffectiveAc(caster) : (payload.targetAcBefore || 15) + 2;
        const deflected =
          payload.attackRollTotal !== undefined ? payload.attackRollTotal < newAc : false;
        let rolledBackDmg = 0;
        if (deflected && caster) {
          const rb = rollbackRecentDamageForShield(io, room, caster.id);
          if (rb.rolledBack) rolledBackDmg = rb.refundedDamage;
          io.to(dmChannel(room.roomCode)).emit('combat:shield-deflected', {
            casterName: payload.casterName,
            casterCombatantId: caster.id,
            newAc,
            attackRollTotal: payload.attackRollTotal,
            rolledBackDmg,
          });
          io.to(plChannel(room.roomCode)).emit('combat:shield-deflected', {
            casterName: payload.casterName,
            casterCombatantId: caster.id,
            attackRollTotal: payload.attackRollTotal,
            rolledBackDmg,
          });
        }
        const rollbackNote =
          rolledBackDmg > 0 ? `（并自动退回已结算的 ${rolledBackDmg} 点伤害）` : '';
        appendLog(io, room, {
          id: `rx-mparry-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '怪物反应 · 格挡/招架',
          senderRole: session.role,
          content: deflected
            ? `⚔️【${payload.casterName}】举刃【格挡】(+2 AC)，险险架开了 ${payload.attackerName || '攻击者'} 的近战斩击${rollbackNote}！`
            : `⚔️【${payload.casterName}】举刃【格挡】(+2 AC)，但仍未能架住这次近战攻击！`,
        });
        ack?.({ ok: true, deflected, refundedHp: rolledBackDmg });
        return;
      }

      if (payload.spellKind === 'shield_master_evade') {
        const refund = Math.max(0, Math.floor(payload.damageAmount || 0));
        if (caster && refund > 0) {
          applyHpDeltaToCombatant(io, room, caster, refund, '盾牌大师完全免伤');
        } else if (caster) {
          broadcastCombat(io, room);
        }
        appendLog(io, room, {
          id: `rx-sm-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '专长反应 · 盾牌大师',
          senderRole: session.role,
          content: `🛡️【${payload.casterName}】敏捷豁免成功后消耗反应举盾护身，触发【盾牌大师】完全免除了【${payload.attackerName || '范围法术'}】的减半伤害（退血 +${refund} HP → 0 伤）！`,
        });
        ack?.({ ok: true, refundedHp: refund });
        return;
      }

      ack?.({ ok: true });
    }
  );

  // V28: Basilisk (DC 12) / Medusa (DC 14) 2-Stage Petrifying Gaze!
  socket.on(
    'combat:petrifying-gaze',
    (
      payload: {
        sourceName?: string;
        targetCombatantId: string;
        saveDc?: number;
        failByFiveInstant?: boolean;
      },
      ack?: (res: { ok: boolean; stage?: number; passed?: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '仅 DM 可触发石化凝视' });
        return;
      }
      const { room } = ctx;
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target) {
        ack?.({ ok: false, error: '未找到目标单位' });
        return;
      }
      const dc = payload.saveDc || 12;
      const srcName = payload.sourceName || '石化怪物';
      let conBonus = 0;
      if (target.type === 'pc' && target.ownerClientId) {
        const sheet = room.members[target.ownerClientId]?.characterSheet;
        if (sheet) {
          const conMod = Math.floor((sheet.abilities.con - 10) / 2);
          const pb = Math.ceil(sheet.level / 4) + 1;
          conBonus = conMod + (sheet.savingThrows?.con ? pb : 0);
        }
      } else {
        const sb = resolveMonsterStatBlock(target);
        conBonus = sb.savingThrows?.con ?? Math.floor(((sb.abilities?.con ?? 10) - 10) / 2);
      }
      const roll = rollDiceExpression(`1d20${conBonus >= 0 ? `+${conBonus}` : conBonus}`);
      const passed = roll.total >= dc;
      appendLog(io, room, {
        id: `petr-roll-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: target.isHidden ? 'dm' : 'public',
        senderName: target.name,
        senderRole: 'DM',
        title: `石化凝视 · 体质豁免（对抗 ${srcName} DC ${dc}）`,
        roll,
        meta: { dcTarget: dc, dcSuccess: passed },
      });

      if (passed) {
        if (target.petrificationStage === 1) {
          target.petrificationStage = 0;
          target.conditions = target.conditions.filter((c) => c !== '束缚');
          syncMemberFromCombatant(io, room, target);
          broadcastCombat(io, room);
        }
        appendLog(io, room, {
          id: `petr-ok-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '石化凝视',
          senderRole: 'DM',
          content: `✨【${target.name}】体质豁免成功（${roll.total} ≥ DC ${dc}），摆脱了【${srcName}】的石化凝视！`,
        });
        ack?.({ ok: true, stage: 0, passed: true });
        return;
      }

      const failByFive = Boolean(payload.failByFiveInstant) && dc - roll.total >= 5;
      const curStage = target.petrificationStage || 0;
      if (curStage >= 1 || failByFive) {
        target.petrificationStage = 2;
        const condSet = new Set<ConditionTag>(target.conditions);
        condSet.delete('束缚');
        condSet.add('石化');
        const brokeConc = condSet.delete('专注');
        target.conditions = Array.from(condSet);
        if (brokeConc) clearConcentrationLinks(io, room, target, '陷入【石化】专注中断');
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const m = room.members[target.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:condition-delta', {
              add: ['石化'],
              remove: brokeConc ? ['束缚', '专注'] : ['束缚'],
              conditions: target.conditions,
            });
          }
        }
        appendLog(io, room, {
          id: `petr-s2-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '石化凝视 · 完全石化',
          senderRole: 'DM',
          content: `🗿【${target.name}】${
            failByFive ? `体质豁免大败（低于 DC ${dc} 达 5 点以上）` : '第二次体质豁免失败'
          }，彻底化作冰冷石像陷入【石化】状态！`,
        });
        ack?.({ ok: true, stage: 2, passed: false });
      } else {
        target.petrificationStage = 1;
        if (!target.conditions.includes('束缚')) {
          target.conditions = [...target.conditions, '束缚'];
        }
        syncMemberFromCombatant(io, room, target);
        broadcastCombat(io, room);
        if (target.type === 'pc' && target.ownerClientId) {
          const m = room.members[target.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:condition-delta', {
              add: ['束缚'],
              remove: [],
              conditions: target.conditions,
            });
          }
        }
        appendLog(io, room, {
          id: `petr-s1-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: target.isHidden ? 'dm' : 'public',
          senderName: '石化凝视 · 1 阶段',
          senderRole: 'DM',
          content: `🪨【${target.name}】首次体质豁免失败（${roll.total} < DC ${dc}），躯体开始石化陷入【束缚】！下回合结束须再过一次 DC ${dc} 体质豁免，再败将彻底【石化】！`,
        });
        ack?.({ ok: true, stage: 1, passed: false });
      }
    }
  );

  // V20: Authoritative PC Death Save Progress Sync (visible to DM in Initiative & Online Members!)
  socket.on(
    'combat:record-death-save',
    (
      payload: {
        combatantId?: string;
        deathSaves: DeathSavesState;
        naturalRoll?: number;
        outcome?: 'crit_wake' | 'success' | 'stable' | 'fail' | 'crit_fail' | 'dead';
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.deathSaves) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const c = payload.combatantId
        ? room.combat.combatants.find((x) => x.id === payload.combatantId)
        : room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === session.clientId);
      if (session.role !== 'DM' && c && (c.type !== 'pc' || c.ownerClientId !== session.clientId)) {
        ack?.({ ok: false });
        return;
      }
      const cleanDs: DeathSavesState = {
        successes: Math.max(0, Math.min(3, Math.floor(payload.deathSaves.successes || 0))),
        failures: Math.max(0, Math.min(3, Math.floor(payload.deathSaves.failures || 0))),
        stable: Boolean(payload.deathSaves.stable),
      };
      const member = room.members[session.clientId];
      if (member?.characterSummary) {
        member.characterSummary.deathSaves = { ...cleanDs };
      }
      if (member?.characterSheet) {
        member.characterSheet.deathSaves = { ...cleanDs };
      }
      if (c) {
        c.deathSaves = { ...cleanDs };
        if (cleanDs.failures >= 3) {
          c.healthTier = 'dead';
          c.conditions = Array.from(new Set([...c.conditions, '昏迷', '倒地']));
        }
        syncMemberFromCombatant(io, room, c);
        broadcastCombat(io, room);
      } else {
        broadcastMembers(io, room);
      }
      if (payload.outcome === 'dead' || cleanDs.failures >= 3) {
        const who = c?.name || member?.characterSummary?.name || session.nickname;
        appendLog(io, room, {
          id: `ds-dead-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '死亡豁免结算',
          senderRole: session.role,
          content: `☠️【${who}】死亡豁免累计 3 次失败，生命之火彻底熄灭（阵亡）……`,
        });
      } else if (payload.outcome === 'stable') {
        const who = c?.name || member?.characterSummary?.name || session.nickname;
        appendLog(io, room, {
          id: `ds-stb-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '死亡豁免结算',
          senderRole: session.role,
          content: `🩹【${who}】累计 3 次死亡豁免成功，伤势已稳定（保持 0 HP 昏迷，等待治疗或休整苏醒）！`,
        });
      }
      ack?.({ ok: true });
    }
  );

  // V20: Druid Wild Shape Enter / Revert (Beast HP Pool, AC, Speed & Map Token Size Sync!)
  socket.on(
    'combat:wild-shape',
    (
      payload: {
        action: 'enter' | 'revert';
        combatantId?: string;
        form?: WildShapeFormState;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.action) {
        ack?.({ ok: false, error: '无效的荒野形态参数' });
        return;
      }
      const { room, session } = ctx;
      const c = payload.combatantId
        ? room.combat.combatants.find((x) => x.id === payload.combatantId)
        : room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === session.clientId);
      if (session.role !== 'DM' && c && (c.type !== 'pc' || c.ownerClientId !== session.clientId)) {
        ack?.({ ok: false });
        return;
      }
      // V24 Security: Verify ownership on combat:wild-shape!
      if (c && session.role !== 'DM' && c.ownerClientId !== session.clientId) {
        ack?.({ ok: false, error: '无权操作他人角色的荒野形态' });
        return;
      }
      const ownerClientId = c?.ownerClientId || session.clientId;
      const member = room.members[ownerClientId];
      const actorName = c?.name || member?.characterSummary?.name || session.nickname;

      if (payload.action === 'enter' && payload.form) {
        const ws: WildShapeFormState = { ...payload.form };
        if (c) {
          c.wildShapeForm = ws;
          if (c.turnEconomy) {
            const deltaSpd = ws.speed - c.turnEconomy.maxMovement;
            c.turnEconomy.maxMovement = ws.speed;
            c.turnEconomy.movementRemaining = Math.max(0, c.turnEconomy.movementRemaining + deltaSpd);
          }
          const tok = findTokenForCombatant(c, room.battleMap.tokens);
          if (tok && tok.sizeInCells !== ws.sizeInCells) {
            tok.sizeInCells = ws.sizeInCells;
            const g = Math.max(16, room.battleMap.gridSize || 64);
            tok.x = snapTokenCoordToGrid5e(tok.x, tok.sizeInCells, g);
            tok.y = snapTokenCoordToGrid5e(tok.y, tok.sizeInCells, g);
            broadcastMap(io, room);
          }
          syncMemberFromCombatant(io, room, c);
          broadcastCombat(io, room);
        } else if (member) {
          if (member.characterSummary) {
            member.characterSummary.wildShapeName = ws.name;
            member.characterSummary.wildShapeHp = ws.hp;
            member.characterSummary.wildShapeMaxHp = ws.maxHp;
          }
          if (member.characterSheet) {
            member.characterSheet.wildShapeForm = { ...ws };
          }
          const pcTok = room.battleMap.tokens.find(
            (t) => t.kind === 'PC' && t.ownerClientId === ownerClientId
          );
          if (pcTok && pcTok.sizeInCells !== ws.sizeInCells) {
            pcTok.sizeInCells = ws.sizeInCells;
            const g = Math.max(16, room.battleMap.gridSize || 64);
            pcTok.x = snapTokenCoordToGrid5e(pcTok.x, pcTok.sizeInCells, g);
            pcTok.y = snapTokenCoordToGrid5e(pcTok.y, pcTok.sizeInCells, g);
            broadcastMap(io, room);
          }
          broadcastMembers(io, room);
        }
        appendLog(io, room, {
          id: `ws-enter-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '荒野形态',
          senderRole: session.role,
          content: `🐺【${actorName}】发动【荒野形态】，化身为【${ws.name}（CR ${ws.cr}）】！野兽 HP ${ws.hp}/${ws.maxHp} · AC ${ws.ac} · 移速 ${ws.speed} 尺（归 0 时溢出伤害转扣本体，期间保留专注但无法施法）。`,
        });
        ack?.({ ok: true });
        return;
      }

      if (payload.action === 'revert') {
        const prevName =
          c?.wildShapeForm?.name ||
          member?.characterSheet?.wildShapeForm?.name ||
          member?.characterSummary?.wildShapeName ||
          '野兽';
        if (c) {
          c.wildShapeForm = null;
          const baseSpeed = member?.characterSummary?.speed || 30;
          if (c.turnEconomy) {
            c.turnEconomy.maxMovement = baseSpeed;
            c.turnEconomy.movementRemaining = Math.min(c.turnEconomy.movementRemaining, baseSpeed);
          }
          const tok = findTokenForCombatant(c, room.battleMap.tokens);
          if (tok && tok.sizeInCells !== 1) {
            tok.sizeInCells = 1;
            const g = Math.max(16, room.battleMap.gridSize || 64);
            tok.x = snapTokenCoordToGrid5e(tok.x, 1, g);
            tok.y = snapTokenCoordToGrid5e(tok.y, 1, g);
            broadcastMap(io, room);
          }
          syncMemberFromCombatant(io, room, c);
          broadcastCombat(io, room);
        } else if (member) {
          if (member.characterSummary) {
            member.characterSummary.wildShapeName = undefined;
            member.characterSummary.wildShapeHp = undefined;
            member.characterSummary.wildShapeMaxHp = undefined;
          }
          if (member.characterSheet) {
            member.characterSheet.wildShapeForm = null;
          }
          const pcTok = room.battleMap.tokens.find(
            (t) => t.kind === 'PC' && t.ownerClientId === session.clientId
          );
          if (pcTok && pcTok.sizeInCells !== 1) {
            pcTok.sizeInCells = 1;
            const g = Math.max(16, room.battleMap.gridSize || 64);
            pcTok.x = snapTokenCoordToGrid5e(pcTok.x, 1, g);
            pcTok.y = snapTokenCoordToGrid5e(pcTok.y, 1, g);
            broadcastMap(io, room);
          }
          broadcastMembers(io, room);
        }
        appendLog(io, room, {
          id: `ws-rev-man-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '荒野形态',
          senderRole: session.role,
          content: `🌿【${actorName}】解除了【${prevName}】形态，恢复本体样貌。`,
        });
        ack?.({ ok: true });
        return;
      }

      ack?.({ ok: false, error: '未知操作' });
    }
  );

  // V20+V24: Concentration-Linked Spell Effects (Bless / Invisibility / Greater Invisibility / Haste / Faerie Fire / Bane auto-cleanup!)
  socket.on(
    'combat:apply-concentration-links',
    (
      payload: {
        casterCombatantId?: string;
        spellName: string;
        links: Array<{ targetCombatantId: string; condition: ConditionTag | '加速' | '信仰护盾' }>;
        applyConditionsNow?: boolean;
        invisibilityKind?: 'normal' | 'greater';
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const caster = payload.casterCombatantId
        ? room.combat.combatants.find((x) => x.id === payload.casterCombatantId)
        : room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === session.clientId);
      if (!caster) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && caster.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      // Replace any previous concentration spell's linked effects first (PHB p.203)!
      clearConcentrationLinks(io, room, caster, `改施新专注法术【${payload.spellName}】`);
      caster.concentrationLinks = [...(payload.links || [])];
      if (!caster.conditions.includes('专注')) {
        caster.conditions = [...caster.conditions, '专注'];
      }
      caster.concentrationSpell = payload.spellName;
      syncMemberFromCombatant(io, room, caster, { broadcast: false });

      if (payload.applyConditionsNow) {
        for (const link of payload.links || []) {
          const tgt = room.combat.combatants.find((c) => c.id === link.targetCombatantId);
          if (!tgt) continue;
          if (link.condition === '加速' || link.condition === '信仰护盾') continue;
          if (!tgt.conditions.includes(link.condition)) {
            tgt.conditions = [...tgt.conditions, link.condition];
          }
          if (link.condition === '隐形') {
            tgt.invisibilityKind = payload.invisibilityKind || (/高等/.test(payload.spellName) ? 'greater' : 'normal');
          }
          if (link.condition === '妖火') {
            tgt.conditions = tgt.conditions.filter((x) => x !== '隐形');
            tgt.invisibilityKind = undefined;
          }
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          if (tgt.type === 'pc' && tgt.ownerClientId) {
            const m = room.members[tgt.ownerClientId];
            if (m?.socketId) {
              io.to(m.socketId).emit('character:condition-delta', {
                add: [link.condition],
                remove: [],
                conditions: tgt.conditions,
              });
            }
          }
        }
      }
      broadcastCombat(io, room);
      broadcastMembers(io, room);
      ack?.({ ok: true });
    }
  );

  // V21: DM Free Custom / Preset Buff Management (with round countdown or permanent duration!)
  socket.on(
    'combat:manage-buff',
    (
      payload: {
        action: 'add' | 'remove' | 'clear';
        combatantId?: string;
        targetClientId?: string;
        buff?: Omit<CustomBuff, 'id'> & { id?: string };
        buffId?: string;
      },
      ack?: (res: { ok: boolean; customBuffs?: CustomBuff[]; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.action) {
        ack?.({ ok: false, error: '仅 DM 可自由施加/移除自定义 Buff' });
        return;
      }
      const { room } = ctx;
      const combatant = payload.combatantId
        ? room.combat.combatants.find((x) => x.id === payload.combatantId)
        : payload.targetClientId
          ? room.combat.combatants.find((x) => x.type === 'pc' && x.ownerClientId === payload.targetClientId)
          : undefined;
      const member = payload.targetClientId
        ? room.members[payload.targetClientId]
        : combatant?.ownerClientId
          ? room.members[combatant.ownerClientId]
          : undefined;

      if (!combatant && !member) {
        ack?.({ ok: false, error: '未找到目标角色或战斗单位' });
        return;
      }

      const curBuffs: CustomBuff[] = [
        ...(combatant?.customBuffs || member?.characterSummary?.customBuffs || []),
      ];
      let nextBuffs = curBuffs;
      let logContent = '';
      const targetName = combatant?.name || member?.characterSummary?.name || member?.nickname || '目标';

      if (payload.action === 'add' && payload.buff) {
        const cleanBuff: CustomBuff = {
          id: payload.buff.id || `buff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: payload.buff.name.trim() || '自定义增益',
          polarity: payload.buff.polarity || 'buff',
          attackBonusExpr: payload.buff.attackBonusExpr?.trim() || undefined,
          saveBonusExpr: payload.buff.saveBonusExpr?.trim() || undefined,
          checkBonusExpr: payload.buff.checkBonusExpr?.trim() || undefined,
          acBonus:
            typeof payload.buff.acBonus === 'number' && payload.buff.acBonus !== 0
              ? Math.floor(payload.buff.acBonus)
              : undefined,
          resistances:
            payload.buff.resistances && payload.buff.resistances.length > 0
              ? payload.buff.resistances.filter(Boolean)
              : undefined,
          vulnerabilities:
            payload.buff.vulnerabilities && payload.buff.vulnerabilities.length > 0
              ? payload.buff.vulnerabilities.filter(Boolean)
              : undefined,
          attackAdvantage: payload.buff.attackAdvantage || undefined,
          saveAdvantage: payload.buff.saveAdvantage || undefined,
          durationMode: payload.buff.durationMode || 'permanent',
          durationRounds:
            payload.buff.durationMode === 'rounds'
              ? Math.max(1, Math.floor(payload.buff.durationRounds || 1))
              : null,
          note: payload.buff.note?.trim() || undefined,
          sourceName: payload.buff.sourceName || 'DM',
        };
        nextBuffs = [...curBuffs.filter((b) => b.id !== cleanBuff.id), cleanBuff];
        const parts: string[] = [];
        if (cleanBuff.attackBonusExpr) parts.push(`攻击${cleanBuff.attackBonusExpr}`);
        if (cleanBuff.saveBonusExpr) parts.push(`豁免${cleanBuff.saveBonusExpr}`);
        if (cleanBuff.checkBonusExpr) parts.push(`检定${cleanBuff.checkBonusExpr}`);
        if (cleanBuff.acBonus) parts.push(`AC ${cleanBuff.acBonus > 0 ? `+${cleanBuff.acBonus}` : cleanBuff.acBonus}`);
        if (cleanBuff.resistances?.length) parts.push(`抗性:${cleanBuff.resistances.join('/')}`);
        if (cleanBuff.vulnerabilities?.length) parts.push(`易伤:${cleanBuff.vulnerabilities.join('/')}`);
        if (cleanBuff.attackAdvantage) parts.push(cleanBuff.attackAdvantage === 'advantage' ? '攻击优势' : '攻击劣势');
        if (cleanBuff.saveAdvantage) parts.push(cleanBuff.saveAdvantage === 'advantage' ? '豁免优势' : '豁免劣势');
        const durText =
          cleanBuff.durationMode === 'rounds'
            ? `持续 ${cleanBuff.durationRounds} 轮`
            : cleanBuff.durationMode === 'concentration'
              ? '专注维持'
              : '永久/手动移除';
        logContent = `${cleanBuff.polarity === 'debuff' ? '🟣' : '✨'} DM 为【${targetName}】施加了【${cleanBuff.name}】（${durText}${parts.length ? ` · ${parts.join(' / ')}` : ''}${cleanBuff.note ? ` · ${cleanBuff.note}` : ''}）！`;
      } else if (payload.action === 'remove' && payload.buffId) {
        const removed = curBuffs.find((b) => b.id === payload.buffId);
        nextBuffs = curBuffs.filter((b) => b.id !== payload.buffId);
        if (removed) {
          logContent = `🧹 DM 移除了【${targetName}】身上的【${removed.name}】。`;
        }
      } else if (payload.action === 'clear') {
        nextBuffs = [];
        logContent = `🧹 DM 清空了【${targetName}】身上的全部自定义 Buff。`;
      }

      if (combatant) {
        combatant.customBuffs = nextBuffs;
        syncMemberFromCombatant(io, room, combatant);
        broadcastCombat(io, room);
      } else if (member) {
        if (member.characterSummary) member.characterSummary.customBuffs = nextBuffs;
        if (member.characterSheet) member.characterSheet.customBuffs = nextBuffs;
        broadcastMembers(io, room);
      }

      if (member?.socketId) {
        io.to(member.socketId).emit('character:buffs-synced', { customBuffs: nextBuffs });
      }

      if (logContent) {
        appendLog(io, room, {
          id: `dm-buff-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: combatant?.isHidden ? 'dm' : 'public',
          senderName: 'DM 增益裁决',
          senderRole: 'DM',
          content: logContent,
        });
      }

      ack?.({ ok: true, customBuffs: nextBuffs });
    }
  );

  // V21: Trigger Reaction Shield Window when targeted by Magic Missile (PHB p.275)!
  socket.on(
    'combat:magic-missile-target',
    (payload: { targetCombatantId: string; attackerName: string; damageAmount?: number }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) return;
      const { room } = ctx;
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target) return;
      if (
        (target.hp ?? 0) <= 0 ||
        target.surprised ||
        target.conditions.includes('受惊') ||
        target.slowedActive ||
        target.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t)) ||
        (target.turnEconomy?.reactions ?? 1) <= 0 ||
        (target.tempAcBonus || 0) >= 5
      ) {
        return;
      }

      if (target.type === 'pc' && target.ownerClientId) {
        const pcMember = room.members[target.ownerClientId];
        if (pcMember?.socketId) {
          const rxWin: ReactionSpellWindow = {
            id: `rx-mm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            triggerKind: 'magic_missile',
            targetRole: 'PL',
            targetClientId: target.ownerClientId,
            targetCombatantId: target.id,
            targetName: target.name,
            attackerName: payload.attackerName || '施法者',
            damageAmount: payload.damageAmount,
            damageType: 'magic_missile',
            spellName: '魔法飞弹',
            eligibleSpells: ['shield'],
            createdAt: Date.now(),
          };
          io.to(pcMember.socketId).emit('combat:reaction-window', { window: rxWin });
        }
      } else if (target.type === 'monster' || target.type === 'npc') {
        const monHasShield = Boolean(
          target.statBlock?.actions?.some(
            (a) => a.actionCost === 'reaction' && /护盾术|shield/i.test(a.name)
          )
        );
        if (monHasShield) {
          const rxWin: ReactionSpellWindow = {
            id: `rx-mon-mm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            triggerKind: 'magic_missile',
            targetRole: 'DM',
            targetCombatantId: target.id,
            targetName: target.name,
            attackerName: payload.attackerName || '施法者',
            damageAmount: payload.damageAmount,
            damageType: 'magic_missile',
            spellName: '魔法飞弹',
            eligibleSpells: ['shield'],
            createdAt: Date.now(),
          };
          io.to(dmChannel(room.roomCode)).emit('combat:reaction-window', { window: rxWin });
        }
      }
    }
  );

  // =========================================================================
  // V27: Dynamic Faction / Attitude Switcher (with Group Turn-Hostile & Auto-Join Initiative!)
  // =========================================================================
  socket.on(
    'combat:set-faction',
    (
      payload: {
        combatantId?: string;
        tokenId?: string;
        faction: FactionType;
        factionGroup?: string;
        applyToGroup?: boolean;
        joinInitiative?: boolean;
      },
      ack?: (res: { ok: boolean; affectedCount?: number; joinedId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.faction) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      let targetCmb = payload.combatantId
        ? room.combat.combatants.find((c) => c.id === payload.combatantId)
        : undefined;
      let targetTok = payload.tokenId
        ? room.battleMap.tokens.find((t) => t.id === payload.tokenId)
        : targetCmb
          ? findTokenForCombatant(targetCmb, room.battleMap.tokens)
          : undefined;

      if (!targetCmb && targetTok) {
        targetCmb = room.combat.combatants.find(
          (c) =>
            (targetTok!.ownerClientId && c.ownerClientId === targetTok!.ownerClientId) ||
            (targetTok!.entityId && c.entityId === targetTok!.entityId) ||
            c.name === targetTok!.name
        );
      }

      if (!targetCmb && !targetTok) {
        ack?.({ ok: false });
        return;
      }

      const nextGroup =
        payload.factionGroup !== undefined
          ? payload.factionGroup.trim() || undefined
          : targetCmb?.factionGroup || targetTok?.factionGroup;

      const updatedNames: string[] = [];
      let joinedId: string | undefined;

      const ensureTokenJoinedInitiative = (tok: MapToken): Combatant => {
        const existing = room.combat.combatants.find(
          (c) =>
            (tok.entityId && c.entityId === tok.entityId) ||
            c.name === tok.name
        );
        if (existing) return existing;
        const preset = tok.monsterPresetId ? findSrdMonsterById(tok.monsterPresetId) : undefined;
        const hp = preset?.hp ?? 16;
        const ac = preset?.ac ?? 12;
        const initBonus = preset?.initBonus ?? 1;
        const rolled = rollDiceExpression(`1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`).total;
        const sb = preset
          ? resolveMonsterStatBlock({
              id: tok.id,
              name: tok.name,
              hp,
              ac,
              initBonus,
              statBlock: preset,
            })
          : resolveMonsterStatBlock({ id: tok.id, name: tok.name, hp, ac, initBonus });
        const created: Combatant = {
          id: `cmb-fac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: tok.name,
          type: tok.kind === 'Monster' ? 'monster' : 'npc',
          faction: payload.faction,
          factionGroup: nextGroup,
          entityId: tok.entityId,
          initiative: rolled,
          initBonus,
          hp,
          maxHp: hp,
          ac,
          healthTier: computeHealthTier(hp, hp),
          conditions: [],
          isHidden: tok.isHidden,
          meleeReachFt: inferMonsterMeleeReachFt(sb.actions || []),
          resistances: sb.resistances ? [...sb.resistances] : undefined,
          immunities: sb.immunities ? [...sb.immunities] : undefined,
          vulnerabilities: sb.vulnerabilities ? [...sb.vulnerabilities] : undefined,
          damageAbsorption: sb.damageAbsorption ? [...sb.damageAbsorption] : undefined,
          conditionImmunities: sb.conditionImmunities ? [...sb.conditionImmunities] : undefined,
          magicResistance: sb.magicResistance,
          statBlock: sb,
          turnEconomy: createDefaultTurnEconomy(sb.speed || 30),
        };
        const activeIdBefore =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.combatants.push(created);
        sortCombatantsDesc(room.combat.combatants);
        if (activeIdBefore) {
          room.combat.activeTurnIndex = room.combat.combatants.findIndex((c) => c.id === activeIdBefore);
        }
        joinedId = created.id;
        return created;
      };

      if (payload.applyToGroup && nextGroup) {
        for (const c of room.combat.combatants) {
          if (c.factionGroup === nextGroup) {
            c.faction = payload.faction;
            updatedNames.push(c.name);
          }
        }
        for (const t of room.battleMap.tokens) {
          if (t.factionGroup === nextGroup) {
            t.faction = payload.faction;
            if (!updatedNames.includes(t.name)) updatedNames.push(t.name);
            if (payload.joinInitiative && t.kind !== 'PC' && t.kind !== 'Companion') {
              ensureTokenJoinedInitiative(t);
            }
          }
        }
      } else {
        if (targetCmb) {
          targetCmb.faction = payload.faction;
          if (payload.factionGroup !== undefined) targetCmb.factionGroup = nextGroup;
          updatedNames.push(targetCmb.name);
        }
        if (targetTok) {
          targetTok.faction = payload.faction;
          if (payload.factionGroup !== undefined) targetTok.factionGroup = nextGroup;
          if (!updatedNames.includes(targetTok.name)) updatedNames.push(targetTok.name);
          if (payload.joinInitiative && !targetCmb && targetTok.kind !== 'PC' && targetTok.kind !== 'Companion') {
            ensureTokenJoinedInitiative(targetTok);
          }
        }
      }

      // Sync attitude into Known NPC Directory if matching name/group exists
      let npcsChanged = false;
      for (const npc of room.knownNpcs || []) {
        if (
          updatedNames.includes(npc.name) ||
          (payload.applyToGroup && nextGroup && npc.factionGroup === nextGroup)
        ) {
          npc.faction = payload.faction;
          npcsChanged = true;
        }
      }
      if (npcsChanged) broadcastKnownNpcs(io, room);

      broadcastCombat(io, room);
      broadcastMap(io, room);
      const fMeta = FACTION_META[payload.faction];
      const allHidden =
        (targetCmb ? Boolean(targetCmb.isHidden) : true) &&
        (targetTok ? Boolean(targetTok.isHidden) : true) &&
        !payload.applyToGroup;
      appendLog(io, room, {
        id: `fac-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: allHidden ? 'dm' : 'public',
        senderName: '阵营变动',
        senderRole: 'DM',
        content: `${fMeta.emoji}【${updatedNames.join('、')}】的立场已转变为【${fMeta.label}】${
          nextGroup ? `（所属阵营：${nextGroup}）` : ''
        }${joinedId ? '，并已投掷先攻加入战斗！' : '！'}`,
      });
      ack?.({ ok: true, affectedCount: updatedNames.length, joinedId });
    }
  );

  // DM 1-Click Batch Reveal ALL Hidden Monsters & Tokens (great for ambush openings!)
  socket.on(
    'combat:reveal-all-hidden',
    (arg1?: unknown, arg2?: (res: { ok: boolean; revealedCount: number }) => void) => {
      const ack = (typeof arg1 === 'function' ? arg1 : arg2) as
        | ((res: { ok: boolean; revealedCount: number }) => void)
        | undefined;
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false, revealedCount: 0 });
        return;
      }
      const { room } = ctx;
      const revealedNames = new Set<string>();
      let mapChanged = false;
      let combatChanged = false;

      for (const tok of room.battleMap.tokens) {
        if (tok.isHidden) {
          tok.isHidden = false;
          revealedNames.add(tok.name);
          mapChanged = true;
        }
      }
      for (const cmb of room.combat.combatants) {
        if (cmb.isHidden) {
          cmb.isHidden = false;
          revealedNames.add(cmb.name);
          combatChanged = true;
        }
      }

      if (mapChanged) broadcastMap(io, room);
      if (combatChanged) broadcastCombat(io, room);
      if (revealedNames.size > 0) {
        appendLog(io, room, {
          id: `rev-all-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '遭遇现形',
          senderRole: 'DM',
          content: `👁️ 埋伏现形！${Array.from(revealedNames)
            .map((n) => `【${n}】`)
            .join('、')} 现身于战场！`,
        });
      }
      ack?.({ ok: true, revealedCount: revealedNames.size });
    }
  );
}
