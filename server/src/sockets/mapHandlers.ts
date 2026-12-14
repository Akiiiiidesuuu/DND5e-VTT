import type { Server, Socket } from 'socket.io';
import type { BattleMapState, MapToken } from '@dnd-vtt/shared';
import {
  allChannel,
  broadcastMap,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  requireDm,
} from './helpers.js';

export function registerMapHandlers(io: Server, socket: Socket): void {
  socket.on(
    'map:update-config',
    (patch: Partial<Pick<BattleMapState, 'name' | 'imageUrl' | 'gridSize' | 'showGrid' | 'gridOpacity'>>) => {
      const ctx = requireDm(socket);
      if (!ctx || !patch) return;
      const { room } = ctx;

      if (patch.name !== undefined) room.battleMap.name = patch.name;
      if (patch.imageUrl !== undefined) room.battleMap.imageUrl = patch.imageUrl;
      if (patch.gridSize !== undefined) {
        room.battleMap.gridSize = Math.max(24, Math.min(160, Math.round(patch.gridSize)));
      }
      if (patch.showGrid !== undefined) room.battleMap.showGrid = Boolean(patch.showGrid);
      if (patch.gridOpacity !== undefined) {
        room.battleMap.gridOpacity = Math.max(0, Math.min(1, patch.gridOpacity));
      }

      broadcastMap(io, room);
    }
  );

  socket.on('token:add', (payload: { token: Omit<MapToken, 'id'> }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.token) return;
    const { room, session } = ctx;

    const isDm = session.role === 'DM';
    const token: MapToken = {
      id: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: payload.token.name || session.nickname,
      kind: isDm ? payload.token.kind : 'PC',
      ownerClientId: isDm ? payload.token.ownerClientId : session.clientId,
      entityId: isDm ? payload.token.entityId : undefined,
      x: Number.isFinite(payload.token.x) ? payload.token.x : 192,
      y: Number.isFinite(payload.token.y) ? payload.token.y : 192,
      sizeInCells: Math.max(1, Math.min(4, payload.token.sizeInCells || 1)),
      color: payload.token.color || (isDm ? '#b91c1c' : '#d97706'),
      avatarUrl: payload.token.avatarUrl || undefined,
      isHidden: isDm ? Boolean(payload.token.isHidden) : false,
      label: payload.token.label || undefined,
    };

    room.battleMap.tokens.push(token);

    if (token.isHidden) {
      io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });
    } else {
      io.to(allChannel(room.roomCode)).emit('token:upserted', { token });
    }
  });

  socket.on('token:move', (payload: { tokenId: string; x: number; y: number }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.tokenId) return;
    const { room, session } = ctx;

    const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
    if (!token) return;

    // PL may only move their own PC tokens (or unowned PC tokens)
    if (session.role !== 'DM') {
      if (token.kind !== 'PC' || (token.ownerClientId && token.ownerClientId !== session.clientId)) {
        return;
      }
      if (token.isHidden) return;
    }

    token.x = Math.round(payload.x);
    token.y = Math.round(payload.y);

    if (token.isHidden) {
      io.to(dmChannel(room.roomCode)).emit('token:moved', {
        tokenId: token.id,
        x: token.x,
        y: token.y,
      });
    } else {
      io.to(allChannel(room.roomCode)).emit('token:moved', {
        tokenId: token.id,
        x: token.x,
        y: token.y,
      });
    }
  });

  socket.on(
    'token:update',
    (payload: { tokenId: string; patch: Partial<Omit<MapToken, 'id' | 'isHidden'>> }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.tokenId) return;
      const { room, session } = ctx;

      const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
      if (!token) return;

      if (session.role !== 'DM' && token.ownerClientId !== session.clientId) {
        socket.emit('error:toast', { message: '无权编辑他人棋子' });
        return;
      }

      Object.assign(token, payload.patch);
      if (token.isHidden) {
        io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });
      } else {
        io.to(allChannel(room.roomCode)).emit('token:upserted', { token });
      }
    }
  );

  socket.on('token:toggle-visibility', (payload: { tokenId: string; isHidden: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload?.tokenId) return;
    const { room } = ctx;

    const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
    if (!token) return;

    token.isHidden = Boolean(payload.isHidden);
    io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });

    if (token.isHidden) {
      // Completely remove hidden token from PL clients
      io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
    } else {
      // Reveal token to PL clients
      io.to(plChannel(room.roomCode)).emit('token:upserted', { token });
    }
  });

  socket.on('token:remove', (payload: { tokenId: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.tokenId) return;
    const { room, session } = ctx;

    const idx = room.battleMap.tokens.findIndex((t) => t.id === payload.tokenId);
    if (idx === -1) return;
    const token = room.battleMap.tokens[idx];

    if (session.role !== 'DM' && token.ownerClientId !== session.clientId) {
      socket.emit('error:toast', { message: '无权移除他人棋子' });
      return;
    }

    room.battleMap.tokens.splice(idx, 1);
    io.to(allChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
  });
}
