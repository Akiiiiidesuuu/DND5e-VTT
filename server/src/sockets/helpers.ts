import type { Server, Socket } from 'socket.io';
import {
  calcTokenDistanceFt,
  computeHealthTier,
  findTokenForCombatant,
  getCharacterFeatsAndInvocations5e,
  getCharacterFightingStyles5e,
  getPaladinAuraBonus5e,
  INCAPACITATING_CONDITIONS,
  isTokenInsideHazardZone5e,
  snapTokenCoordToGrid5e,
  type CharacterSheet,
  type Combatant,
  type ConditionTag,
  type LogEntry,
  type MemberRole,
  type NeutralProvocationPrompt,
  type ServerRoomState,
} from '@dnd-vtt/shared';
import {
  sanitizeCombatForRole,
  sanitizeLogEntryForRole,
  sanitizeMapForRole,
  sanitizeMembersForRole,
  sanitizeRoomForRole,
  sanitizeSessionStatsForRole,
} from '../utils/sanitizer.js';
import { roomManager } from '../store/roomManager.js';

export interface SocketSessionData {
  roomCode?: string;
  clientId?: string;
  nickname?: string;
  role?: MemberRole;
}

export function dmChannel(roomCode: string): string {
  return `room:${roomCode}:dm`;
}

export function plChannel(roomCode: string): string {
  return `room:${roomCode}:pl`;
}

export function allChannel(roomCode: string): string {
  return `room:${roomCode}`;
}

export function getAuthorizedRoom(socket: Socket): {
  room: ServerRoomState;
  session: Required<SocketSessionData>;
} | null {
  const data = socket.data as SocketSessionData;
  if (!data.roomCode || !data.clientId || !data.nickname || !data.role) {
    socket.emit('error:toast', { message: '尚未加入房间，请重新进入' });
    return null;
  }
  const room = roomManager.getRoom(data.roomCode);
  if (!room) {
    socket.emit('error:toast', { message: '房间已失效或不存在' });
    return null;
  }
  return {
    room,
    session: {
      roomCode: data.roomCode,
      clientId: data.clientId,
      nickname: data.nickname,
      role: data.role,
    },
  };
}

export function requireDm(socket: Socket): {
  room: ServerRoomState;
  session: Required<SocketSessionData>;
} | null {
  const ctx = getAuthorizedRoom(socket);
  if (!ctx) return null;
  if (ctx.session.role !== 'DM') {
    socket.emit('error:toast', { message: '此操作仅限地下城主（DM）执行' });
    return null;
  }
  return ctx;
}

export function appendLog(io: Server, room: ServerRoomState, entry: LogEntry): void {
  room.logs.push(entry);
  if (room.logs.length > 300) {
    room.logs.splice(0, room.logs.length - 300);
  }
  roomManager.markDirty(room.roomCode);
  if (entry.visibility === 'dm') {
    io.to(dmChannel(room.roomCode)).emit('log:append', { entry });
  } else if (entry.visibility === 'private') {
    if (!entry.meta?.isBlindReceipt) {
      io.to(dmChannel(room.roomCode)).emit('log:append', { entry });
    }
    const recipients = new Set(entry.visibleToClientIds || []);
    const plEntry = sanitizeLogEntryForRole(entry, 'PL');
    for (const cid of recipients) {
      const m = room.members[cid];
      if (m && m.role !== 'DM' && m.socketId) {
        io.to(m.socketId).emit('log:append', { entry: plEntry });
      }
    }
  } else {
    io.to(dmChannel(room.roomCode)).emit('log:append', { entry });
    io.to(plChannel(room.roomCode)).emit('log:append', {
      entry: sanitizeLogEntryForRole(entry, 'PL'),
    });
  }
}

export function canSessionControlCombatant(
  session: SocketSessionData,
  room: ServerRoomState,
  combatantId?: string | null
): boolean {
  if (session.role === 'DM') return true;
  if (!combatantId) return false;
  const c = room.combat.combatants.find((x) => x.id === combatantId);
  return Boolean(c && c.type === 'pc' && c.ownerClientId === session.clientId);
}

/**
 * Broadcasts incremental BattleMap updates WITHOUT re-sending multi-MB base64 imageUrl!
 * Falls back cleanly to sanitized per-role fields for fog/traps/walls/tokens/lighting/terrain/drawings/config.
 */
export function broadcastMapPatch(
  io: Server,
  room: ServerRoomState,
  opts?: { includeTokens?: boolean }
): void {
  roomManager.markDirty(room.roomCode);
  const dmMap = sanitizeMapForRole(room.battleMap, 'DM');
  const plMap = sanitizeMapForRole(room.battleMap, 'PL');
  const makePatch = (m: typeof dmMap) => {
    const { imageUrl: _omit, tokens, ...rest } = m;
    return opts?.includeTokens ? { ...rest, tokens } : rest;
  };
  io.to(dmChannel(room.roomCode)).emit('map:patched', { patch: makePatch(dmMap) });
  io.to(plChannel(room.roomCode)).emit('map:patched', { patch: makePatch(plMap) });
}

export function broadcastMap(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  io.to(dmChannel(room.roomCode)).emit('map:updated', {
    map: sanitizeMapForRole(room.battleMap, 'DM'),
  });
  io.to(plChannel(room.roomCode)).emit('map:updated', {
    map: sanitizeMapForRole(room.battleMap, 'PL'),
  });
}

export function broadcastCombat(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  io.to(dmChannel(room.roomCode)).emit('combat:updated', {
    combat: sanitizeCombatForRole(room.combat, 'DM', room.battleMap),
  });
  io.to(plChannel(room.roomCode)).emit('combat:updated', {
    combat: sanitizeCombatForRole(room.combat, 'PL', room.battleMap),
  });
}

export function broadcastMembers(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  const allMembers = Object.values(room.members);
  io.to(dmChannel(room.roomCode)).emit('room:members-updated', {
    members: sanitizeMembersForRole(allMembers, 'DM'),
  });
  io.to(plChannel(room.roomCode)).emit('room:members-updated', {
    members: sanitizeMembersForRole(allMembers, 'PL'),
  });
}

export function broadcastFullState(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  io.to(dmChannel(room.roomCode)).emit('room:state', sanitizeRoomForRole(room, 'DM'));
  const hasPrivateLogs = room.logs.some((l) => l.visibility === 'private');
  if (!hasPrivateLogs) {
    io.to(plChannel(room.roomCode)).emit('room:state', sanitizeRoomForRole(room, 'PL'));
  } else {
    for (const m of Object.values(room.members)) {
      if (m.role !== 'DM' && m.socketId) {
        io.to(m.socketId).emit('room:state', sanitizeRoomForRole(room, 'PL', m.clientId));
      }
    }
  }
}

/**
 * Authoritatively synchronizes a PC Combatant's live HP/MaxHP/TempHP/AC/Conditions/DeathSaves/WildShape
 * back to `room.members[ownerClientId].characterSummary` (and `characterSheet` if present) and
 * broadcasts `room:members-updated` so LeftSidebar Online Members ALWAYS matches InitiativeTracker!
 */
export function syncMemberFromCombatant(
  io: Server,
  room: ServerRoomState,
  combatant: Combatant,
  opts?: { broadcast?: boolean }
): void {
  if (combatant.type !== 'pc' || !combatant.ownerClientId) return;
  const member = room.members[combatant.ownerClientId];
  if (!member) return;

  if (member.characterSummary) {
    if (combatant.name) member.characterSummary.name = combatant.name;
    if (combatant.hp !== undefined) member.characterSummary.hp = combatant.hp;
    if (combatant.maxHp !== undefined) member.characterSummary.maxHp = combatant.maxHp;
    if (combatant.tempHp !== undefined) member.characterSummary.tempHp = combatant.tempHp;
    if (combatant.ac !== undefined) member.characterSummary.ac = combatant.ac;
    if (combatant.tempAcBonus !== undefined) {
      member.characterSummary.tempAcBonus = combatant.tempAcBonus;
    }
    member.characterSummary.conditions = [...combatant.conditions];
    member.characterSummary.concentrating = combatant.conditions.includes('专注');
    if (combatant.cover !== undefined) member.characterSummary.cover = combatant.cover;
    if (combatant.exhaustion !== undefined) member.characterSummary.exhaustion = combatant.exhaustion;
    if (combatant.deathSaves !== undefined) {
      member.characterSummary.deathSaves = { ...combatant.deathSaves };
    }
    if (combatant.wildShapeForm) {
      member.characterSummary.wildShapeName = combatant.wildShapeForm.name;
      member.characterSummary.wildShapeHp = combatant.wildShapeForm.hp;
      member.characterSummary.wildShapeMaxHp = combatant.wildShapeForm.maxHp;
    } else {
      member.characterSummary.wildShapeName = undefined;
      member.characterSummary.wildShapeHp = undefined;
      member.characterSummary.wildShapeMaxHp = undefined;
    }
    member.characterSummary.customBuffs = combatant.customBuffs
      ? combatant.customBuffs.map((b) => ({ ...b }))
      : [];
  }

  if (member.characterSheet) {
    if (combatant.hp !== undefined) member.characterSheet.hp.current = combatant.hp;
    if (combatant.maxHp !== undefined) member.characterSheet.hp.max = combatant.maxHp;
    if (combatant.tempHp !== undefined) member.characterSheet.hp.temp = combatant.tempHp;
    if (combatant.ac !== undefined) member.characterSheet.ac = combatant.ac;
    if (combatant.tempAcBonus !== undefined) member.characterSheet.tempAcBonus = combatant.tempAcBonus;
    if (combatant.exhaustion !== undefined) member.characterSheet.exhaustion = combatant.exhaustion;
    member.characterSheet.conditions = [...combatant.conditions];
    member.characterSheet.concentrating = combatant.conditions.includes('专注');
    member.characterSheet.wildShapeForm = combatant.wildShapeForm
      ? { ...combatant.wildShapeForm }
      : null;
    member.characterSheet.customBuffs = combatant.customBuffs
      ? combatant.customBuffs.map((b) => ({ ...b }))
      : [];
    if (combatant.deathSaves !== undefined) {
      member.characterSheet.deathSaves = { ...combatant.deathSaves };
    }
  }

  if (opts?.broadcast !== false) {
    broadcastMembers(io, room);
  }
}

/**
 * Automatically removes all concentration-linked conditions (e.g. 妖火, 祝福, 灾祸, 隐形)
 * applied by `caster` when `caster` breaks or drops Concentration!
 */
export function clearConcentrationLinks(
  io: Server,
  room: ServerRoomState,
  caster: Combatant,
  reason?: string
): void {
  const links = caster.concentrationLinks;
  if (!links || links.length === 0) return;
  caster.concentrationLinks = [];

  const clearedDescriptions: string[] = [];
  let membersTouched = false;

  for (const link of links) {
    // V28: Wall of Force linked to concentration -> remove force wall segments from map!
    if (link.condition === '力墙' && link.wallIds?.length) {
      const idSet = new Set(link.wallIds);
      const before = (room.battleMap.walls || []).length;
      room.battleMap.walls = (room.battleMap.walls || []).filter((w) => !idSet.has(w.id));
      if (room.battleMap.walls.length !== before) {
        broadcastMapPatch(io, room);
        clearedDescriptions.push('【力墙术】力场屏障消散');
      }
      continue;
    }
    // Summoned creatures linked to concentration (e.g. Conjure Animals) -> remove tokens from map!
    if (link.condition === '召唤' && link.summonedTokenIds?.length) {
      const idSet = new Set(link.summonedTokenIds);
      const before = (room.battleMap.tokens || []).length;
      room.battleMap.tokens = (room.battleMap.tokens || []).filter((t) => !idSet.has(t.id));
      if (room.battleMap.tokens.length !== before) {
        broadcastMapPatch(io, room, { includeTokens: true });
        clearedDescriptions.push('【召唤生物】回归原位面消散');
      }
      continue;
    }
    const tgt = room.combat.combatants.find((c) => c.id === link.targetCombatantId);
    if (!tgt) continue;
    // Fly spell concentration break -> strip Fly buff & warn if airborne!
    if (link.condition === '飞行术') {
      const before = (tgt.customBuffs || []).length;
      tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/飞行术/.test(b.name));
      const tok = findTokenForCombatant(tgt, room.battleMap.tokens);
      const airborne = tok && (tok.elevationFt || 0) > 0;
      if (tgt.customBuffs.length !== before || airborne) {
        clearedDescriptions.push(
          `${tgt.name}【飞行术结束${airborne ? `（当前高度 ${tok!.elevationFt} 尺，面临坠落！）` : ''}】`
        );
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
          const m = room.members[tgt.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:buffs-synced', { customBuffs: tgt.customBuffs });
          }
        }
      }
      continue;
    }
    // V28: Pass without Trace concentration break -> strip +10 Stealth buff!
    if (link.condition === '行动无踪') {
      const before = (tgt.customBuffs || []).length;
      tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/行动无踪/.test(b.name));
      if (tgt.customBuffs.length !== before) {
        clearedDescriptions.push(`${tgt.name}【行动无踪 (+10 隐匿) 消散】`);
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
          const m = room.members[tgt.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:buffs-synced', { customBuffs: tgt.customBuffs });
          }
        }
      }
      continue;
    }
    // V24: Haste concentration break -> remove hasteActive & trigger 1-turn Lethargy (PHB p.250)!
    if (link.condition === '加速' && tgt.hasteActive) {
      tgt.hasteActive = false;
      tgt.hasteLethargy = true;
      tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/加速术/.test(b.name));
      clearedDescriptions.push(`${tgt.name}【加速术结束→陷入1回合加速虚弱】`);
      if (tgt.type === 'pc' && tgt.ownerClientId) {
        syncMemberFromCombatant(io, room, tgt, { broadcast: false });
        membersTouched = true;
        const m = room.members[tgt.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:buffs-synced', { customBuffs: tgt.customBuffs });
        }
      }
      continue;
    }
    // V25: Shield of Faith concentration break -> remove +2 AC customBuff!
    if (link.condition === '信仰护盾') {
      const before = (tgt.customBuffs || []).length;
      tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/信仰护盾/.test(b.name));
      if (tgt.customBuffs.length !== before) {
        clearedDescriptions.push(`${tgt.name}【信仰护盾 (AC +2) 消散】`);
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
          const m = room.members[tgt.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:buffs-synced', { customBuffs: tgt.customBuffs });
          }
        }
      }
      continue;
    }
    // V25: Slow concentration break -> clear slowedActive & buff
    if (link.condition === '缓慢') {
      if (tgt.slowedActive) {
        tgt.slowedActive = false;
        tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/缓慢术/.test(b.name));
        clearedDescriptions.push(`${tgt.name}【缓慢术结束】`);
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
          const m = room.members[tgt.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:buffs-synced', { customBuffs: tgt.customBuffs });
          }
        }
      }
      continue;
    }
    // V25: Banishment concentration break -> return from demiplane
    if (link.condition === '放逐') {
      if (tgt.banished) {
        tgt.banished = false;
        tgt.conditions = tgt.conditions.filter((c) => c !== '失能');
        clearedDescriptions.push(`${tgt.name}【从异位面回归战场】`);
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
        }
      }
      continue;
    }
    // V25: Polymorph concentration break -> revert beast form
    if (link.condition === '变形') {
      if (tgt.wildShapeForm) {
        const oldName = tgt.wildShapeForm.name;
        tgt.wildShapeForm = null;
        const tok = findTokenForCombatant(tgt, room.battleMap.tokens);
        if (tok && tok.sizeInCells !== 1) {
          tok.sizeInCells = 1;
          const g = Math.max(16, room.battleMap.gridSize || 64);
          tok.x = snapTokenCoordToGrid5e(tok.x, 1, g);
          tok.y = snapTokenCoordToGrid5e(tok.y, 1, g);
          broadcastMap(io, room);
        }
        clearedDescriptions.push(`${tgt.name}【解除变形术（${oldName}）】`);
        if (tgt.type === 'pc' && tgt.ownerClientId) {
          syncMemberFromCombatant(io, room, tgt, { broadcast: false });
          membersTouched = true;
          const m = room.members[tgt.ownerClientId];
          if (m?.socketId) {
            io.to(m.socketId).emit('character:wild-shape-updated', { form: null });
          }
        }
      }
      continue;
    }
    // V25+V26.1: Persistent Hazard Zone linked to concentration -> remove from map & resync Silence!
    if (link.condition === '场地' && link.hazardZoneId) {
      const zones = room.battleMap.hazardZones || [];
      const found = zones.find((z) => z.id === link.hazardZoneId);
      if (found) {
        room.battleMap.hazardZones = zones.filter((z) => z.id !== link.hazardZoneId);
        broadcastMap(io, room);
        if (found.silences) {
          resyncSilenceZones(io, room);
        }
        clearedDescriptions.push(`场地领域【${found.name}】消散`);
      }
      continue;
    }
    if (!tgt.conditions.includes(link.condition as ConditionTag)) continue;
    tgt.conditions = tgt.conditions.filter((c) => c !== link.condition);
    if (link.condition === '隐形') tgt.invisibilityKind = undefined;
    if (link.condition === '魅惑' || link.condition === '昏迷') tgt.wakeOnDamage = false;
    clearedDescriptions.push(`${tgt.name}【${link.condition}】`);
    if (tgt.type === 'pc' && tgt.ownerClientId) {
      syncMemberFromCombatant(io, room, tgt, { broadcast: false });
      membersTouched = true;
      const m = room.members[tgt.ownerClientId];
      if (m?.socketId) {
        io.to(m.socketId).emit('character:condition-delta', {
          add: [],
          remove: [link.condition as ConditionTag],
          conditions: tgt.conditions,
        });
      }
    }
  }

  if (clearedDescriptions.length > 0) {
    broadcastCombat(io, room);
    if (membersTouched) broadcastMembers(io, room);
    appendLog(io, room, {
      id: `conc-clr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '专注法术结束',
      senderRole: 'DM',
      content: `💨【${caster.name}】${reason || '专注中断'}，已自动解除关联效果：${clearedDescriptions.join('、')}！`,
    });
  }
}

/**
 * V25: Enforces 5e Exhaustion Lv.4 (Max HP halved) and Lv.6 (Immediate Death) on a combatant
 * and restores base maxHp when exhaustion drops below 4!
 */
export function applyExhaustionLevelEffects(
  io: Server,
  room: ServerRoomState,
  c: Combatant,
  nextLevel: number
): void {
  const clamped = Math.max(0, Math.min(6, Math.floor(nextLevel)));
  c.exhaustion = clamped;
  if (clamped > 0 && !c.conditions.includes('力竭')) {
    c.conditions = [...c.conditions, '力竭'];
  } else if (clamped === 0) {
    c.conditions = c.conditions.filter((t) => t !== '力竭');
  }

  // Lv.4+: Max HP halved (PHB p.291)
  if (clamped >= 4 && c.maxHp !== undefined) {
    if (c.baseMaxHpBeforeExhaustion === undefined) {
      c.baseMaxHpBeforeExhaustion = c.maxHp;
    }
    const halvedMax = Math.max(1, Math.floor(c.baseMaxHpBeforeExhaustion / 2));
    c.maxHp = halvedMax;
    if (c.hp !== undefined && c.hp > halvedMax) {
      c.hp = halvedMax;
    }
    c.healthTier = computeHealthTier(c.hp ?? halvedMax, halvedMax);
  } else if (clamped < 4 && c.baseMaxHpBeforeExhaustion !== undefined) {
    c.maxHp = c.baseMaxHpBeforeExhaustion;
    c.baseMaxHpBeforeExhaustion = undefined;
    c.healthTier = computeHealthTier(c.hp ?? c.maxHp, c.maxHp);
  }

  // Lv.6: Immediate Death (PHB p.291)
  if (clamped >= 6) {
    c.hp = 0;
    c.healthTier = 'dead';
    if (c.type === 'pc') {
      c.deathSaves = { successes: 0, failures: 3, stable: false };
      if (!c.conditions.includes('昏迷')) c.conditions = [...c.conditions, '昏迷'];
      if (!c.conditions.includes('倒地')) c.conditions = [...c.conditions, '倒地'];
    }
    clearConcentrationLinks(io, room, c, '因 6 级力竭身亡');
    appendLog(io, room, {
      id: `exh6-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: c.isHidden ? 'dm' : 'public',
      senderName: '力竭结算',
      senderRole: 'DM',
      content: `☠️【${c.name}】承受 6 级【力竭】，体力彻底耗尽当场身亡！`,
    });
  }

  syncMemberFromCombatant(io, room, c, { broadcast: false });
  if (c.type === 'pc' && c.ownerClientId) {
    const m = room.members[c.ownerClientId];
    if (m?.socketId) {
      io.to(m.socketId).emit('character:hp-synced', {
        hp: c.hp ?? 0,
        maxHp: c.maxHp,
        tempHp: c.tempHp ?? 0,
        conditions: c.conditions,
        exhaustion: c.exhaustion,
        delta: 0,
        reason: clamped >= 6 ? '6 级力竭身亡' : clamped >= 4 ? '4 级力竭：最大 HP 减半' : '力竭等级同步',
      });
    }
  }
}

/**
 * V25: Computes highest conscious Paladin Aura of Protection (+CHA saves) &
 * Aura of Courage (immune to Frightened) covering `target` within 10ft (30ft at Lv.18)!
 */
export function getNearbyPaladinAura(
  room: ServerRoomState,
  target: Combatant
): { saveBonus: number; courageImmuneFear: boolean; sourceName?: string } {
  const targetIsParty = target.type !== 'monster';
  const tTok = findTokenForCombatant(target, room.battleMap.tokens);
  let bestBonus = 0;
  let courageImmuneFear = false;
  let sourceName: string | undefined;

  for (const c of room.combat.combatants) {
    if (!c.paladinAura || c.paladinAura.saveBonus <= 0) continue;
    const palIsParty = c.type !== 'monster';
    if (palIsParty !== targetIsParty) continue;
    if ((c.hp ?? 0) <= 0 || c.banished) continue;
    if (c.conditions.some((cond) => INCAPACITATING_CONDITIONS.includes(cond))) continue;

    let inRange = c.id === target.id;
    if (!inRange && tTok) {
      const pTok = findTokenForCombatant(c, room.battleMap.tokens);
      if (pTok) {
        const dist = calcTokenDistanceFt(pTok, tTok, room.battleMap.gridSize);
        inRange = dist <= c.paladinAura.radiusFt;
      }
    }
    if (!inRange) continue;

    if (c.paladinAura.saveBonus > bestBonus) {
      bestBonus = c.paladinAura.saveBonus;
      sourceName = c.name;
    }
    if (c.paladinAura.courageImmuneFear) {
      courageImmuneFear = true;
    }
  }
  return { saveBonus: bestBonus, courageImmuneFear, sourceName };
}

/**
 * V25: Automatically releases any grapple where forced movement / teleport separated
 * the grappled target outside the grappler's melee reach (PHB p.195).
 */
export function releaseOutOfReachGrapples(
  io: Server,
  room: ServerRoomState,
  movedCombatantId: string
): void {
  const g = Math.max(16, room.battleMap.gridSize || 50);
  let changed = false;
  for (const c of room.combat.combatants) {
    if (!c.grappledBy?.combatantId) continue;
    if (c.id !== movedCombatantId && c.grappledBy.combatantId !== movedCombatantId) continue;
    const grappler = room.combat.combatants.find((x) => x.id === c.grappledBy?.combatantId);
    if (!grappler) continue;
    const cTok = findTokenForCombatant(c, room.battleMap.tokens);
    const gTok = findTokenForCombatant(grappler, room.battleMap.tokens);
    if (!cTok || !gTok) continue;
    const reach = grappler.meleeReachFt || 5;
    const dist = calcTokenDistanceFt(cTok, gTok, g);
    if (dist > reach) {
      c.grappledBy = undefined;
      c.conditions = c.conditions.filter((t) => t !== '被擒抱');
      syncMemberFromCombatant(io, room, c, { broadcast: false });
      if (c.type === 'pc' && c.ownerClientId) {
        const m = room.members[c.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:condition-delta', {
            add: [],
            remove: ['被擒抱'],
            conditions: c.conditions,
          });
        }
      }
      appendLog(io, room, {
        id: `grp-brk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: c.isHidden ? 'dm' : 'public',
        senderName: '擒抱解除',
        senderRole: 'DM',
        content: `🔓【${c.name}】脱离了【${grappler.name}】的触及范围（${dist} 尺 > ${reach} 尺），【被擒抱】自动解除！`,
      });
      changed = true;
    }
  }
  if (changed) {
    broadcastCombat(io, room);
    broadcastMembers(io, room);
  }
}

/**
 * V25: Populates Tier-2 passive/reaction flags (Paladin Aura, Sentinel, PAM,
 * Protection Fighting Style, Heavy Armor Master, Barbarian Lv.11 Relentless Rage)
 * onto a PC Combatant from its CharacterSheet (used both on sync-sheet AND on combat entry).
 */
export function syncCombatantSheetTraits(c: Combatant, sheet?: CharacterSheet): void {
  if (!sheet || c.type !== 'pc') return;
  const feats = getCharacterFeatsAndInvocations5e(sheet);
  const styles = getCharacterFightingStyles5e(sheet);
  const hasShield = (sheet.inventory || []).some((i) => i.equipped && i.kind === 'shield');
  const hasHeavyArmor = (sheet.inventory || []).some(
    (i) => i.equipped && i.kind === 'armor' && i.armorCategory === 'heavy'
  );
  const palAuraBonus = getPaladinAuraBonus5e(sheet);
  c.paladinAura =
    palAuraBonus > 0
      ? {
          saveBonus: palAuraBonus,
          radiusFt: sheet.level >= 18 ? 30 : 10,
          courageImmuneFear: sheet.level >= 10,
        }
      : undefined;
  c.hasSentinelFeat = feats.sentinel;
  c.hasPamFeat = feats.pam;
  c.hasMobileFeat = feats.mobile;
  c.hasShieldMasterFeat = feats.shieldMaster && hasShield;
  c.hasProtectionStyle = styles.protection && hasShield;
  c.hasHeavyArmorMaster =
    feats.heavyArmorMaster && (hasHeavyArmor || (sheet.inventory || []).length === 0);
  c.isBarbarian11Plus = /野蛮人|barbarian/i.test(sheet.className || '') && sheet.level >= 11;
}

/**
 * V26.1: Re-evaluates '沉默' condition across all combatants whenever a Silence Hazard Zone
 * is added or removed so creatures are never left permanently silenced!
 */
export function resyncSilenceZones(io: Server, room: ServerRoomState): void {
  const silenceZones = (room.battleMap.hazardZones || []).filter((z) => z.silences);
  let changed = false;
  for (const c of room.combat.combatants) {
    const cTok = findTokenForCombatant(c, room.battleMap.tokens);
    const inSilence =
      Boolean(cTok) &&
      silenceZones.some((z) =>
        isTokenInsideHazardZone5e(cTok!, z, room.battleMap, room.combat.combatants)
      );
    const hasSilence = c.conditions.includes('沉默');
    if (inSilence && !hasSilence) {
      c.conditions = [...c.conditions, '沉默'];
      syncMemberFromCombatant(io, room, c, { broadcast: false });
      changed = true;
      if (c.type === 'pc' && c.ownerClientId) {
        const m = room.members[c.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:condition-delta', {
            add: ['沉默'],
            remove: [],
            conditions: c.conditions,
          });
        }
      }
    } else if (!inSilence && hasSilence) {
      c.conditions = c.conditions.filter((t) => t !== '沉默');
      syncMemberFromCombatant(io, room, c, { broadcast: false });
      changed = true;
      if (c.type === 'pc' && c.ownerClientId) {
        const m = room.members[c.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:condition-delta', {
            add: [],
            remove: ['沉默'],
            conditions: c.conditions,
          });
        }
      }
    }
  }
  if (changed) {
    broadcastCombat(io, room);
    broadcastMembers(io, room);
  }
}

/**
 * Starts a new concentration spell for `caster`, automatically clearing any previously held concentration links!
 */
export function startConcentration(
  io: Server,
  room: ServerRoomState,
  caster: Combatant,
  spellName: string
): void {
  if (caster.concentrationLinks && caster.concentrationLinks.length > 0) {
    clearConcentrationLinks(io, room, caster, `改施新专注法术【${spellName}】`);
  }
  if (!caster.conditions.includes('专注')) {
    caster.conditions = [...caster.conditions, '专注'];
  }
  caster.concentrationSpell = spellName;
}

/** V27: Broadcast role-filtered containers (shops/chests), quests, known NPCs, and session recap stats */
export function broadcastContainers(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  const all = room.containers || [];
  io.to(dmChannel(room.roomCode)).emit('room:containers-updated', { containers: all });
  io.to(plChannel(room.roomCode)).emit('room:containers-updated', {
    containers: all.filter((c) => c.openToPlayers),
  });
}

export function broadcastQuests(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  io.to(allChannel(room.roomCode)).emit('room:quests-updated', {
    quests: room.quests || [],
  });
}

export function broadcastKnownNpcs(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  const all = room.knownNpcs || [];
  io.to(dmChannel(room.roomCode)).emit('room:known-npcs-updated', { knownNpcs: all });
  io.to(plChannel(room.roomCode)).emit('room:known-npcs-updated', {
    knownNpcs: all.filter((n) => n.revealed),
  });
}

export function broadcastSessionStats(io: Server, room: ServerRoomState): void {
  roomManager.markDirty(room.roomCode);
  if (!room.sessionStats) {
    room.sessionStats = { startedAt: Date.now(), byActor: {}, highlights: [] };
  }
  io.to(dmChannel(room.roomCode)).emit('room:stats-updated', {
    sessionStats: room.sessionStats,
  });
  io.to(plChannel(room.roomCode)).emit('room:stats-updated', {
    sessionStats: sanitizeSessionStatsForRole(room.sessionStats, 'PL'),
  });
}

export function recordSessionStat(
  io: Server,
  room: ServerRoomState,
  opts: {
    actorName?: string;
    isPc?: boolean;
    hidden?: boolean;
    damageDealt?: number;
    damageTaken?: number;
    healingDone?: number;
    kills?: number;
    nat20s?: number;
    nat1s?: number;
    highlight?: string;
  }
): void {
  if (!room.sessionStats) {
    room.sessionStats = { startedAt: Date.now(), byActor: {}, highlights: [] };
  }
  const cleanName = (opts.actorName || '').trim();
  if (cleanName) {
    const key = cleanName;
    if (!room.sessionStats.byActor[key]) {
      room.sessionStats.byActor[key] = {
        name: cleanName,
        isPc: Boolean(opts.isPc),
        damageDealt: 0,
        damageTaken: 0,
        healingDone: 0,
        kills: 0,
        nat20s: 0,
        nat1s: 0,
      };
    }
    const row = room.sessionStats.byActor[key];
    if (opts.isPc) row.isPc = true;
    if (opts.damageDealt) row.damageDealt += Math.max(0, Math.floor(opts.damageDealt));
    if (opts.damageTaken) row.damageTaken += Math.max(0, Math.floor(opts.damageTaken));
    if (opts.healingDone) row.healingDone += Math.max(0, Math.floor(opts.healingDone));
    if (opts.kills) row.kills += Math.max(0, Math.floor(opts.kills));
    if (opts.nat20s) row.nat20s += Math.max(0, Math.floor(opts.nat20s));
    if (opts.nat1s) row.nat1s += Math.max(0, Math.floor(opts.nat1s));
  }
  if (opts.highlight) {
    room.sessionStats.highlights.push({
      timestamp: Date.now(),
      text: opts.highlight,
      ...(opts.hidden ? { dmOnly: true } : {}),
    });
    if (room.sessionStats.highlights.length > 80) {
      room.sessionStats.highlights = room.sessionStats.highlights.slice(-80);
    }
  }
  broadcastSessionStats(io, room);
}

export function emitNeutralProvocation(
  io: Server,
  room: ServerRoomState,
  prompt: Omit<NeutralProvocationPrompt, 'id' | 'createdAt'>
): void {
  const full: NeutralProvocationPrompt = {
    ...prompt,
    id: `prov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    createdAt: Date.now(),
  };
  io.to(dmChannel(room.roomCode)).emit('dm:neutral-provoked', { prompt: full });
}
