import type { Server, Socket } from 'socket.io';
import type { Combatant, ConditionTag, LogEntry, MemberRole, ServerRoomState } from '@dnd-vtt/shared';
import {
  sanitizeCombatForRole,
  sanitizeMapForRole,
  sanitizeMembersForRole,
  sanitizeRoomForRole,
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
  if (entry.visibility === 'dm') {
    io.to(dmChannel(room.roomCode)).emit('log:append', { entry });
  } else {
    io.to(allChannel(room.roomCode)).emit('log:append', { entry });
  }
}

export function broadcastMap(io: Server, room: ServerRoomState): void {
  io.to(dmChannel(room.roomCode)).emit('map:updated', {
    map: sanitizeMapForRole(room.battleMap, 'DM'),
  });
  io.to(plChannel(room.roomCode)).emit('map:updated', {
    map: sanitizeMapForRole(room.battleMap, 'PL'),
  });
}

export function broadcastCombat(io: Server, room: ServerRoomState): void {
  io.to(dmChannel(room.roomCode)).emit('combat:updated', {
    combat: sanitizeCombatForRole(room.combat, 'DM'),
  });
  io.to(plChannel(room.roomCode)).emit('combat:updated', {
    combat: sanitizeCombatForRole(room.combat, 'PL'),
  });
}

export function broadcastMembers(io: Server, room: ServerRoomState): void {
  const allMembers = Object.values(room.members);
  io.to(dmChannel(room.roomCode)).emit('room:members-updated', {
    members: sanitizeMembersForRole(allMembers, 'DM'),
  });
  io.to(plChannel(room.roomCode)).emit('room:members-updated', {
    members: sanitizeMembersForRole(allMembers, 'PL'),
  });
}

export function broadcastFullState(io: Server, room: ServerRoomState): void {
  io.to(dmChannel(room.roomCode)).emit('room:state', sanitizeRoomForRole(room, 'DM'));
  io.to(plChannel(room.roomCode)).emit('room:state', sanitizeRoomForRole(room, 'PL'));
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
    const tgt = room.combat.combatants.find((c) => c.id === link.targetCombatantId);
    if (!tgt) continue;
    // V24: Haste concentration break -> remove hasteActive & trigger 1-turn Lethargy (PHB p.250)!
    if (link.condition === '加速' && tgt.hasteActive) {
      tgt.hasteActive = false;
      tgt.hasteLethargy = true;
      tgt.customBuffs = (tgt.customBuffs || []).filter((b) => !/加速术/.test(b.name));
      clearedDescriptions.push(`${tgt.name}【加速术结束→陷入1回合加速虚弱】`);
      if (tgt.type === 'pc' && tgt.ownerClientId) {
        syncMemberFromCombatant(io, room, tgt, { broadcast: false });
        membersTouched = true;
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
