import type { Server, Socket } from 'socket.io';
import {
  computeConcentrationDc,
  computeHealthTier,
  type CharacterSummary,
  type ConditionTag,
  type MemberRole,
  type RoomHouseRules,
  type RoomSnapshotExport,
} from '@dnd-vtt/shared';
import { roomManager } from '../store/roomManager.js';
import { sanitizeRoomForRole } from '../utils/sanitizer.js';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastFullState,
  broadcastMembers,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  requireDm,
  type SocketSessionData,
} from './helpers.js';

function joinSocketRoomChannels(
  socket: Socket,
  roomCode: string,
  role: MemberRole,
  clientId: string,
  nickname: string
): void {
  const prev = socket.data as SocketSessionData;
  if (prev.roomCode) {
    socket.leave(allChannel(prev.roomCode));
    socket.leave(dmChannel(prev.roomCode));
    socket.leave(plChannel(prev.roomCode));
  }
  socket.join(allChannel(roomCode));
  socket.join(role === 'DM' ? dmChannel(roomCode) : plChannel(roomCode));
  socket.data = { roomCode, clientId, nickname, role } satisfies SocketSessionData;
}

export function registerRoomHandlers(io: Server, socket: Socket): void {
  socket.on(
    'room:create',
    (
      payload: { nickname: string; role: MemberRole; clientId: string },
      ack?: (res: { ok: boolean; error?: string; state?: unknown }) => void
    ) => {
      const nickname = (payload?.nickname || '').trim() || '地下城主';
      const role: MemberRole = payload?.role === 'PL' ? 'PL' : 'DM';
      const clientId = (payload?.clientId || '').trim() || socket.id;

      const room = roomManager.createRoom();
      room.members[clientId] = {
        clientId,
        socketId: socket.id,
        nickname,
        role,
        online: true,
      };

      joinSocketRoomChannels(socket, room.roomCode, role, clientId, nickname);
      const state = sanitizeRoomForRole(room, role);
      ack?.({ ok: true, state });
      broadcastMembers(io, room);
    }
  );

  socket.on(
    'room:join',
    (
      payload: { roomCode: string; nickname: string; role: MemberRole; clientId: string },
      ack?: (res: { ok: boolean; error?: string; state?: unknown }) => void
    ) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      const nickname = (payload?.nickname || '').trim() || '冒险者';
      const role: MemberRole = payload?.role === 'DM' ? 'DM' : 'PL';
      const clientId = (payload?.clientId || '').trim() || socket.id;

      const room = roomManager.getRoom(code);
      if (!room) {
        ack?.({ ok: false, error: `未找到房间号 ${code}，请确认房间号是否正确` });
        return;
      }

      const existing = room.members[clientId];
      room.members[clientId] = {
        clientId,
        socketId: socket.id,
        nickname,
        role,
        online: true,
        characterSummary: existing?.characterSummary,
      };

      joinSocketRoomChannels(socket, room.roomCode, role, clientId, nickname);
      const state = sanitizeRoomForRole(room, role);
      ack?.({ ok: true, state });

      broadcastMembers(io, room);
      if (!existing) {
        appendLog(io, room, {
          id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '系统',
          senderRole: 'DM',
          content: `${nickname}（${role}）加入了房间`,
        });
      }
    }
  );

  socket.on('character:sync-summary', (summary: CharacterSummary) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !summary) return;
    const { room, session } = ctx;
    const member = room.members[session.clientId];
    if (!member) return;

    const prevHp = member.characterSummary?.hp;
    member.characterSummary = summary;
    broadcastMembers(io, room);

    // Sync matching PC combatant in initiative tracker if present
    let combatChanged = false;
    for (const c of room.combat.combatants) {
      if (c.ownerClientId === session.clientId && c.type === 'pc') {
        const oldHp = c.hp ?? prevHp;
        c.name = summary.name || member.nickname;
        c.hp = summary.hp;
        c.maxHp = summary.maxHp;
        c.tempHp = summary.tempHp;
        c.ac = summary.ac;
        if (summary.tempAcBonus !== undefined) c.tempAcBonus = summary.tempAcBonus;
        if (summary.hasEvasion !== undefined) c.hasEvasion = summary.hasEvasion;
        if (summary.meleeReachFt !== undefined) c.meleeReachFt = summary.meleeReachFt;
        if (summary.resistances !== undefined) c.resistances = summary.resistances;
        if (summary.immunities !== undefined) c.immunities = summary.immunities;
        if (summary.vulnerabilities !== undefined) c.vulnerabilities = summary.vulnerabilities;
        if (summary.exhaustion !== undefined) c.exhaustion = summary.exhaustion;
        if (summary.cover !== undefined) c.cover = summary.cover;
        if (summary.concentrationSpell !== undefined) c.concentrationSpell = summary.concentrationSpell;
        c.initBonus = summary.initBonus;
        if (summary.speed && c.turnEconomy) {
          c.turnEconomy.maxMovement = summary.speed;
        }
        c.healthTier = computeHealthTier(summary.hp, summary.maxHp);

        // 5e Waking Up Rule: if PC wakes up from 0 HP during their own active turn, restore turn movement so they can stand up from Prone & act!
        const activeCmb =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]
            : undefined;
        if (oldHp === 0 && summary.hp > 0 && activeCmb?.id === c.id && c.turnEconomy && c.turnEconomy.movementRemaining === 0) {
          c.turnEconomy.movementRemaining = c.turnEconomy.maxMovement;
        }

        const condSet = new Set<ConditionTag>(
          Array.isArray(summary.conditions)
            ? (summary.conditions as ConditionTag[])
            : c.conditions
        );
        if (summary.concentrating) {
          condSet.add('专注');
        } else if (summary.concentrating === false) {
          condSet.delete('专注');
        }
        c.conditions = Array.from(condSet);
        combatChanged = true;

        // If PC was concentrating and took HP damage (and still > 0 HP), trigger Concentration Check reminder
        if (
          oldHp !== undefined &&
          summary.hp > 0 &&
          summary.hp < oldHp &&
          (summary.concentrating || c.conditions.includes('专注'))
        ) {
          const damage = oldHp - summary.hp;
          const dc = computeConcentrationDc(damage);
          // Item 9 Fix: ONLY prompt the owning PL client, NOT the DM!
          if (member.socketId) {
            io.to(member.socketId).emit('concentration:prompt', {
              targetClientId: session.clientId,
              combatantId: c.id,
              characterName: c.name,
              damage,
              dc,
            });
          }
          appendLog(io, room, {
            id: `conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            kind: 'concentration',
            visibility: 'public',
            senderName: '规则提醒',
            senderRole: 'DM',
            title: `${c.name} 专注检定提醒`,
            content: `${c.name} 在维持专注期间受到 ${damage} 点伤害，需进行体质豁免检定（DC ${dc}）以维持法术专注！`,
            meta: {
              concentrationDc: dc,
              targetClientId: session.clientId,
            },
          });
        }
      }
    }

    if (combatChanged) {
      broadcastCombat(io, room);
    }

    // Keep PC Battle Map token name & label in sync when character is renamed
    if (summary.name) {
      for (const tok of room.battleMap.tokens) {
        if (tok.kind === 'PC' && tok.ownerClientId === session.clientId && tok.name !== summary.name) {
          tok.name = summary.name;
          tok.label = summary.name.slice(0, 2);
          io.to(allChannel(room.roomCode)).emit('token:upserted', { token: tok });
        }
      }
    }
  });

  socket.on(
    'room:update-house-rules',
    (
      payload: { patch: Partial<RoomHouseRules> },
      ack?: (res: { ok: boolean; houseRules?: RoomHouseRules; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.patch) {
        ack?.({ ok: false, error: '仅 DM 可调整房规开关' });
        return;
      }
      const { room } = ctx;
      room.houseRules = {
        ...room.houseRules,
        ...payload.patch,
      };
      io.to(allChannel(room.roomCode)).emit('room:house-rules-updated', {
        houseRules: room.houseRules,
      });
      const summaryParts: string[] = [];
      if (payload.patch.narrativeLogEnabled !== undefined) {
        summaryParts.push(
          `战报画面描写：${room.houseRules.narrativeLogEnabled ? '已开启' : '已关闭'}`
        );
      }
      if (payload.patch.potionBonusAction !== undefined) {
        summaryParts.push(
          `喝药动作经济：${room.houseRules.potionBonusAction ? '附赠动作 (BG3/2024)' : '标准动作 (2014 PHB)'}`
        );
      }
      if (payload.patch.deathSaveThreeSuccessHeal !== undefined) {
        summaryParts.push(
          `死亡豁免 3 次成功：${room.houseRules.deathSaveThreeSuccessHeal ? '房规·立即回 1 HP 苏醒' : '标准 5e·伤势稳定(0 HP)'}`
        );
      }
      if (payload.patch.allowAllPlDiy !== undefined) {
        summaryParts.push(
          `全体 PL 自由 DIY 数值：${room.houseRules.allowAllPlDiy ? '已开放' : '仅规则内操作'}`
        );
      }
      if (summaryParts.length > 0) {
        appendLog(io, room, {
          id: `hr-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: 'DM 房规设置',
          senderRole: 'DM',
          content: `⚖️ DM 更新了房间规则：${summaryParts.join(' · ')}`,
        });
      }
      ack?.({ ok: true, houseRules: room.houseRules });
    }
  );

  socket.on(
    'room:export-snapshot',
    (ack?: (res: { ok: boolean; snapshot?: RoomSnapshotExport; error?: string }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '仅 DM 可导出整房存档' });
        return;
      }
      ack?.({ ok: true, snapshot: roomManager.exportSnapshot(ctx.room) });
    }
  );

  socket.on(
    'room:import-snapshot',
    (
      payload: { snapshot: Partial<RoomSnapshotExport> },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '仅 DM 可导入整房存档' });
        return;
      }
      if (!payload?.snapshot || typeof payload.snapshot !== 'object') {
        ack?.({ ok: false, error: '无效的存档 JSON 格式' });
        return;
      }
      roomManager.importSnapshot(ctx.room, payload.snapshot);
      broadcastFullState(io, ctx.room);
      ack?.({ ok: true });
    }
  );

  socket.on('disconnect', () => {
    const data = socket.data as SocketSessionData;
    if (!data.roomCode || !data.clientId) return;
    const room = roomManager.getRoom(data.roomCode);
    if (!room) return;
    const member = room.members[data.clientId];
    if (member && member.socketId === socket.id) {
      member.online = false;
      broadcastMembers(io, room);
    }
  });
}
