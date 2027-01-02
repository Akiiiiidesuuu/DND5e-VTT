import {
  computeHealthTier,
  getEffectiveFaction,
  isCombatantHostileToParty,
  type BattleMapState,
  type ClientRoomState,
  type Combatant,
  type CombatState,
  type MemberRole,
  type RoomMember,
  type ServerRoomState,
} from '@dnd-vtt/shared';

export function sanitizeMembersForRole(members: RoomMember[], role: MemberRole): RoomMember[] {
  if (role === 'DM') return members;
  return members.map((m) => ({
    ...m,
    characterSheet: undefined,
  }));
}

export function sanitizeMapForRole(map: BattleMapState, role: MemberRole): BattleMapState {
  if (role === 'DM') {
    return map;
  }
  const fogOn = Boolean(map.fog?.enabled);
  const revealedSet = fogOn ? new Set(map.fog?.revealedCells || []) : null;
  const g = Math.max(16, map.gridSize || 64);

  return {
    ...map,
    // V27: Strip unrevealed traps & closed secret doors from PL views!
    traps: (map.traps || []).filter((tr) => tr.revealed),
    walls: (map.walls || []).filter((w) => !(w.kind === 'secret_door' && !w.isOpen)),
    tokens: map.tokens
      .filter((t) => {
        if (t.isHidden) return false;
        // V26 Tier-3: Fog of War hides Monster/NPC tokens inside unrevealed grid cells from PLs!
        if (fogOn && revealedSet && (t.kind === 'Monster' || t.kind === 'NPC')) {
          const gx = Math.floor(t.x / g);
          const gy = Math.floor(t.y / g);
          if (!revealedSet.has(`${gx},${gy}`)) return false;
        }
        return true;
      })
      .map((t) => ({ ...t, monsterPresetId: undefined })),
  };
}

export function sanitizeCombatantForRole(combatant: Combatant, role: MemberRole): Combatant {
  const healthTier =
    (combatant.hp ?? 0) <= 0 && combatant.knockedOut
      ? 'critical'
      : computeHealthTier(combatant.hp, combatant.maxHp);
  if (role === 'DM') {
    return { ...combatant, healthTier };
  }
  if (isCombatantHostileToParty(combatant)) {
    return {
      id: combatant.id,
      name: combatant.name,
      type: combatant.type,
      faction: getEffectiveFaction(combatant),
      factionGroup: combatant.factionGroup,
      entityId: combatant.entityId,
      initiative: combatant.initiative,
      initBonus: combatant.initBonus,
      // Explicitly omit exact HP, AC, and statBlock for hostile enemies on PL side
      hp: undefined,
      maxHp: undefined,
      tempHp: undefined,
      ac: undefined,
      statBlock: undefined,
      healthTier,
      knockedOut: combatant.knockedOut,
      surprised: combatant.surprised,
      slowedActive: combatant.slowedActive,
      banished: combatant.banished,
      conditions: combatant.conditions,
      turnEconomy: combatant.turnEconomy,
      grappledBy: combatant.grappledBy,
      helpedBy: combatant.helpedBy,
      readiedAction: combatant.readiedAction,
      cover: combatant.cover,
      exhaustion: combatant.exhaustion,
      customBuffs: combatant.customBuffs,
      swallowedBy: combatant.swallowedBy,
      isHidden: false,
    };
  }
  return { ...combatant, faction: getEffectiveFaction(combatant), healthTier };
}

export function sanitizeCombatForRole(combat: CombatState, role: MemberRole): CombatState {
  if (role === 'DM') {
    return {
      ...combat,
      combatants: combat.combatants.map((c) => sanitizeCombatantForRole(c, 'DM')),
    };
  }

  const visibleCombatants: Combatant[] = [];
  let adjustedTurnIndex = -1;
  combat.combatants.forEach((c, idx) => {
    if (c.isHidden) return;
    if (idx === combat.activeTurnIndex) {
      adjustedTurnIndex = visibleCombatants.length;
    }
    visibleCombatants.push(sanitizeCombatantForRole(c, 'PL'));
  });

  return {
    round: combat.round,
    activeTurnIndex: adjustedTurnIndex,
    combatants: visibleCombatants,
    lairAction: combat.lairAction?.enabled
      ? { enabled: true, name: combat.lairAction.name, lastTriggeredRound: combat.lairAction.lastTriggeredRound }
      : undefined,
  };
}

export function sanitizeRoomForRole(room: ServerRoomState, role: MemberRole): ClientRoomState {
  const base: ClientRoomState = {
    roomCode: room.roomCode,
    createdAt: room.createdAt,
    security: {
      dmLocked: Boolean(room.dmClientId),
      hasRoomPasscode: Boolean(room.roomPasscode),
      hasDmPasscode: Boolean(room.dmPasscode),
      ...(role === 'DM'
        ? { roomPasscode: room.roomPasscode, dmPasscode: room.dmPasscode }
        : {}),
    },
    members: sanitizeMembersForRole(Object.values(room.members), role),
    battleMap: sanitizeMapForRole(room.battleMap, role),
    combat: sanitizeCombatForRole(room.combat, role),
    logs: role === 'DM' ? room.logs : room.logs.filter((l) => l.visibility === 'public'),
    publishedHandouts: room.publishedHandouts,
    houseRules: room.houseRules,
    gameClock: room.gameClock,
    ambientAudio: room.ambientAudio,
    activeGroupCheck: room.activeGroupCheck ?? null,
    containers:
      role === 'DM'
        ? room.containers || []
        : (room.containers || []).filter((c) => c.openToPlayers),
    quests: room.quests || [],
    knownNpcs:
      role === 'DM'
        ? room.knownNpcs || []
        : (room.knownNpcs || []).filter((n) => n.revealed),
    sessionStats: room.sessionStats,
  };

  if (role === 'DM') {
    base.module = room.module;
    base.activeSceneId = room.activeSceneId;
  }

  return base;
}
