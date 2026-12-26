import {
  computeHealthTier,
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
  return {
    ...map,
    tokens: map.tokens
      .filter((t) => !t.isHidden)
      .map((t) => ({ ...t, monsterPresetId: undefined })),
  };
}

export function sanitizeCombatantForRole(combatant: Combatant, role: MemberRole): Combatant {
  const healthTier = computeHealthTier(combatant.hp, combatant.maxHp);
  if (role === 'DM') {
    return { ...combatant, healthTier };
  }
  if (combatant.type === 'monster') {
    return {
      id: combatant.id,
      name: combatant.name,
      type: combatant.type,
      entityId: combatant.entityId,
      initiative: combatant.initiative,
      initBonus: combatant.initBonus,
      // Explicitly omit exact HP, AC, and statBlock for monsters on PL side
      hp: undefined,
      maxHp: undefined,
      tempHp: undefined,
      ac: undefined,
      statBlock: undefined,
      healthTier,
      conditions: combatant.conditions,
      turnEconomy: combatant.turnEconomy,
      grappledBy: combatant.grappledBy,
      helpedBy: combatant.helpedBy,
      readiedAction: combatant.readiedAction,
      cover: combatant.cover,
      exhaustion: combatant.exhaustion,
      customBuffs: combatant.customBuffs,
      isHidden: false,
    };
  }
  return { ...combatant, healthTier };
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
  };
}

export function sanitizeRoomForRole(room: ServerRoomState, role: MemberRole): ClientRoomState {
  const base: ClientRoomState = {
    roomCode: room.roomCode,
    createdAt: room.createdAt,
    members: sanitizeMembersForRole(Object.values(room.members), role),
    battleMap: sanitizeMapForRole(room.battleMap, role),
    combat: sanitizeCombatForRole(room.combat, role),
    logs: role === 'DM' ? room.logs : room.logs.filter((l) => l.visibility === 'public'),
    publishedHandouts: room.publishedHandouts,
    houseRules: room.houseRules,
  };

  if (role === 'DM') {
    base.module = room.module;
    base.activeSceneId = room.activeSceneId;
  }

  return base;
}
