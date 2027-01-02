import {
  computeHealthTier,
  findTokenForCombatant,
  getEffectiveFaction,
  getTokenOccupiedGridCells5e,
  type BattleMapState,
  type ClientRoomState,
  type Combatant,
  type CombatState,
  type GroupCheckState,
  type LogEntry,
  type MapToken,
  type MemberRole,
  type RoomMember,
  type ServerRoomState,
  type SessionRecapStats,
} from '@dnd-vtt/shared';

export function sanitizeMembersForRole(members: RoomMember[], role: MemberRole): RoomMember[] {
  if (role === 'DM') return members;
  return members.map((m) => ({
    ...m,
    socketId: '',
    characterSheet: undefined,
  }));
}

export function isTokenVisibleToPl(token: MapToken, map: BattleMapState): boolean {
  if (token.isHidden) return false;
  if (map.fog?.enabled && (token.kind === 'Monster' || token.kind === 'NPC')) {
    const g = Math.max(16, map.gridSize || 64);
    const revealed = map.fog.revealedCells || [];
    if (revealed.length === 0) return false;
    const revealedSet = new Set(revealed);
    const occupiedCells = getTokenOccupiedGridCells5e(token, g);
    if (!occupiedCells.some((cell) => revealedSet.has(cell))) return false;
  }
  return true;
}

export function sanitizeTokenForPl(token: MapToken): MapToken {
  return { ...token, monsterPresetId: undefined };
}

export function sanitizeGroupCheckForRole(
  gc: GroupCheckState | null | undefined,
  role: MemberRole
): GroupCheckState | null {
  if (!gc) return null;
  if (role === 'DM' || !gc.hideDc || gc.resolved) return gc;
  const maskedResults: GroupCheckState['results'] = {};
  for (const [k, v] of Object.entries(gc.results || {})) {
    maskedResults[k] = { ...v, passed: false };
  }
  return { ...gc, dc: 0, results: maskedResults };
}

export function sanitizeSessionStatsForRole(
  stats: SessionRecapStats | undefined,
  role: MemberRole
): SessionRecapStats | undefined {
  if (!stats || role === 'DM') return stats;
  const pcByActor: SessionRecapStats['byActor'] = {};
  for (const [k, v] of Object.entries(stats.byActor || {})) {
    if (v.isPc) {
      pcByActor[k] = v;
    }
  }
  return {
    startedAt: stats.startedAt,
    byActor: pcByActor,
    highlights: (stats.highlights || []).filter((h) => !h.dmOnly),
  };
}

export function sanitizeMapForRole(map: BattleMapState, role: MemberRole): BattleMapState {
  if (role === 'DM') {
    return map;
  }
  const fogOn = Boolean(map.fog?.enabled);
  const revealedSet = fogOn ? new Set(map.fog?.revealedCells || []) : null;
  const g = Math.max(16, map.gridSize || 64);

  const visibleTokens = (map.tokens || [])
    .filter((t) => {
      if (t.isHidden) return false;
      // V26 Tier-3: Fog of War hides Monster/NPC tokens unless ANY occupied footprint cell is revealed!
      if (fogOn && revealedSet && (t.kind === 'Monster' || t.kind === 'NPC')) {
        const occupiedCells = getTokenOccupiedGridCells5e(t, g);
        if (!occupiedCells.some((cell) => revealedSet.has(cell))) return false;
      }
      return true;
    })
    .map((t) => sanitizeTokenForPl(t));

  const visibleTokenIds = new Set(visibleTokens.map((t) => t.id));
  const sanitizedLighting = map.lighting
    ? {
        ...map.lighting,
        sources: (map.lighting.sources || []).filter(
          (src) => !src.attachedTokenId || visibleTokenIds.has(src.attachedTokenId)
        ),
      }
    : undefined;

  return {
    ...map,
    lighting: sanitizedLighting,
    // V27: Strip unrevealed traps; disguise closed secret doors as solid walls (avoid leaving visible wall gaps!)
    traps: (map.traps || []).filter((tr) => tr.revealed),
    walls: (map.walls || []).map((w) =>
      w.kind === 'secret_door' && !w.isOpen ? { ...w, kind: 'wall' as const } : w
    ),
    tokens: visibleTokens,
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
  // Strip exact HP, AC, statBlock, entityId, initBonus, turnEconomy & DM buff internals for ALL non-PC combatants!
  if (combatant.type !== 'pc') {
    return {
      id: combatant.id,
      name: combatant.name,
      type: combatant.type,
      faction: getEffectiveFaction(combatant),
      factionGroup: combatant.factionGroup,
      entityId: undefined,
      initiative: combatant.initiative,
      initBonus: 0,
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
      turnEconomy: undefined,
      grappledBy: combatant.grappledBy,
      helpedBy: combatant.helpedBy,
      readiedAction: combatant.readiedAction,
      cover: combatant.cover,
      exhaustion: combatant.exhaustion,
      customBuffs: combatant.customBuffs
        ? combatant.customBuffs.map((b) => ({
            id: b.id,
            name: b.name,
            polarity: b.polarity,
            durationMode: b.durationMode,
            durationRounds: b.durationRounds,
          }))
        : undefined,
      swallowedBy: combatant.swallowedBy,
      isHidden: false,
    };
  }
  return { ...combatant, faction: getEffectiveFaction(combatant), healthTier };
}

export function sanitizeCombatForRole(
  combat: CombatState,
  role: MemberRole,
  battleMap?: BattleMapState
): CombatState {
  const inCombat = combat.activeTurnIndex >= 0;
  if (role === 'DM') {
    return {
      ...combat,
      inCombat,
      combatants: (combat.combatants || []).map((c) => sanitizeCombatantForRole(c, 'DM')),
    };
  }

  const fogOn = Boolean(battleMap?.fog?.enabled);
  const visibleCombatants: Combatant[] = [];
  let adjustedTurnIndex = -1;
  (combat.combatants || []).forEach((c, idx) => {
    if (c.isHidden) return;
    if (fogOn && battleMap && c.type !== 'pc') {
      const linkedTok = findTokenForCombatant(c, battleMap.tokens || []);
      if (linkedTok && !isTokenVisibleToPl(linkedTok, battleMap)) {
        return;
      }
    }
    if (idx === combat.activeTurnIndex) {
      adjustedTurnIndex = visibleCombatants.length;
    }
    visibleCombatants.push(sanitizeCombatantForRole(c, 'PL'));
  });

  return {
    round: combat.round,
    activeTurnIndex: adjustedTurnIndex,
    inCombat,
    combatants: visibleCombatants,
    lairAction:
      combat.lairAction?.enabled && combat.lairAction.lastTriggeredRound !== undefined
        ? {
            enabled: true,
            name: combat.lairAction.name,
            lastTriggeredRound: combat.lairAction.lastTriggeredRound,
          }
        : undefined,
  };
}

export function sanitizeLogEntryForRole(entry: LogEntry, role: MemberRole): LogEntry {
  if (role === 'DM') return entry;
  if (entry.meta?.hideDc && entry.meta.dcTarget !== undefined) {
    return {
      ...entry,
      meta: {
        ...entry.meta,
        dcTarget: undefined,
      },
    };
  }
  return entry;
}

export function isLogVisibleToRole(
  entry: LogEntry,
  role: MemberRole,
  clientId?: string
): boolean {
  if (role === 'DM') {
    // DM already receives the real blind roll entry; omit roller-only blind receipt duplicates
    return !entry.meta?.isBlindReceipt;
  }
  if (entry.visibility === 'public') return true;
  if (entry.visibility === 'private') {
    return Boolean(clientId && entry.visibleToClientIds?.includes(clientId));
  }
  return false;
}

export function sanitizeRoomForRole(
  room: ServerRoomState,
  role: MemberRole,
  clientId?: string
): ClientRoomState {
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
    combat: sanitizeCombatForRole(room.combat, role, room.battleMap),
    logs: room.logs
      .filter((l) => isLogVisibleToRole(l, role, clientId))
      .map((l) => sanitizeLogEntryForRole(l, role)),
    publishedHandouts: room.publishedHandouts,
    houseRules: room.houseRules,
    gameClock: room.gameClock,
    ambientAudio: room.ambientAudio,
    activeGroupCheck: sanitizeGroupCheckForRole(room.activeGroupCheck, role),
    containers:
      role === 'DM'
        ? room.containers || []
        : (room.containers || []).filter((c) => c.openToPlayers),
    quests: room.quests || [],
    knownNpcs:
      role === 'DM'
        ? room.knownNpcs || []
        : (room.knownNpcs || []).filter((n) => n.revealed),
    sessionStats: sanitizeSessionStatsForRole(room.sessionStats, role),
  };

  if (role === 'DM') {
    base.module = room.module;
    base.activeSceneId = room.activeSceneId;
  }

  return base;
}
