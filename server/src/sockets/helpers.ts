import type { Server, Socket } from 'socket.io';
import type { LogEntry, MemberRole, ServerRoomState } from '@dnd-vtt/shared';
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
