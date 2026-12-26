import type { Server, Socket } from 'socket.io';
import {
  calcTokenMoveCostFt,
  createDefaultTurnEconomy,
  evaluateTokenPathOccupancy5e,
  findCombatantForToken,
  findOpportunityAttackThreateners,
  type BattleMapState,
  type MapToken,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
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

  socket.on(
    'token:add',
    (
      payload: { token: Omit<MapToken, 'id'> },
      ack?: (res: { ok: boolean; tokenId?: string; existingTokenId?: string; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.token) {
        ack?.({ ok: false, error: '无效的棋子参数' });
        return;
      }
      const { room, session } = ctx;

      const isDm = session.role === 'DM';

      // V20 Rule: Each PL may place at most 1 PC token on the battle map!
      if (!isDm) {
        const existing = room.battleMap.tokens.find(
          (t) => t.kind === 'PC' && t.ownerClientId === session.clientId
        );
        if (existing) {
          const msg = `你在当前地图上已拥有角色棋子【${existing.name}】（每名玩家最多放置 1 枚角色棋子）`;
          socket.emit('error:toast', { message: msg });
          ack?.({ ok: false, existingTokenId: existing.id, error: msg });
          return;
        }
      }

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
      ack?.({ ok: true, tokenId: token.id });
    }
  );

  socket.on(
    'token:move',
    (payload: {
      tokenId: string;
      x: number;
      y: number;
      dmRuleMode?: boolean;
      dmFreeMode?: boolean;
    }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.tokenId) return;
    const { room, session } = ctx;

    const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
    if (!token) return;

    const targetX = Math.round(payload.x);
    const targetY = Math.round(payload.y);
    const prevX = token.x;
    const prevY = token.y;

    // PL may only move their own PC tokens, and during active combat ONLY on their own turn within movementRemaining!
    if (session.role !== 'DM') {
      if (token.kind !== 'PC' || (token.ownerClientId && token.ownerClientId !== session.clientId)) {
        socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
        return;
      }
      if (token.isHidden) return;

      const movedCmbForOcc = findCombatantForToken(token, room.combat.combatants);
      const combatActive =
        room.combat.combatants.length > 0 && room.combat.activeTurnIndex >= 0;

      if (combatActive) {
        const active = room.combat.combatants[room.combat.activeTurnIndex];
        const movedCmb = movedCmbForOcc;
        const isMyTurn =
          Boolean(active) &&
          (active.ownerClientId === session.clientId || (movedCmb && movedCmb.id === active.id));

        if (!isMyTurn) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message: `当前是【${active?.name || '他人'}】的回合，仅可在自己的回合移动棋子`,
          });
          return;
        }

        const moveEval = calcTokenMoveCostFt(
          prevX,
          prevY,
          targetX,
          targetY,
          room.battleMap.gridSize,
          active.conditions
        );

        if (moveEval.immobilizedReason) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', { message: `无法移动：${moveEval.immobilizedReason}` });
          return;
        }

        if (!active.turnEconomy) {
          active.turnEconomy = createDefaultTurnEconomy(30);
        }

        if (moveEval.costFt > active.turnEconomy.movementRemaining) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message: `移动消耗 ${moveEval.costFt} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}，超出剩余移动力（${active.turnEconomy.movementRemaining} 尺）`,
          });
          return;
        }

        const occupancy = evaluateTokenPathOccupancy5e({
          moverToken: token,
          moverCombatant: movedCmbForOcc,
          fromX: prevX,
          fromY: prevY,
          toX: targetX,
          toY: targetY,
          battleMap: room.battleMap,
          combatants: room.combat.combatants,
        });
        if (!occupancy.ok) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', { message: `🚫 ${occupancy.reason}` });
          return;
        }

        const totalMoveCostFt = moveEval.costFt + occupancy.extraDifficultFt;
        if (totalMoveCostFt > active.turnEconomy.movementRemaining) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message: `移动消耗 ${totalMoveCostFt} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}${
              occupancy.extraDifficultFt > 0
                ? `（穿越友军格困难地形 +${occupancy.extraDifficultFt} 尺）`
                : ''
            }，超出剩余移动力（${active.turnEconomy.movementRemaining} 尺）`,
          });
          return;
        }

        if (totalMoveCostFt > 0) {
          active.turnEconomy.movementRemaining = Math.max(
            0,
            active.turnEconomy.movementRemaining - totalMoveCostFt
          );
          broadcastCombat(io, room);

          // Check Opportunity Attacks if leaving hostile 5ft reach without Disengaging!
          const threateners = findOpportunityAttackThreateners({
            mover: active,
            moverToken: token,
            fromX: prevX,
            fromY: prevY,
            toX: targetX,
            toY: targetY,
            battleMap: room.battleMap,
            combatants: room.combat.combatants,
            getObserverSenses: (c) =>
              c.type === 'pc' && c.ownerClientId
                ? room.members[c.ownerClientId]?.characterSheet?.featuresAndNotes
                : c.statBlock?.senses,
          });
          if (threateners.length > 0) {
            const names = threateners.map((t) => `【${t.name}】`).join('、');
            const oaWindow = {
              id: `oa-mon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              moverCombatantId: active.id,
              moverName: active.name,
              eligibleCombatantIds: threateners.map((t) => t.id),
              createdAt: Date.now(),
            };
            io.to(dmChannel(room.roomCode)).emit('combat:oa-window', { window: oaWindow });
            appendLog(io, room, {
              id: `oa-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: 'public',
              senderName: '借机攻击提醒',
              senderRole: 'DM',
              content: `⚔️【${active.name}】未撤离便离开了 ${names} 的近战触及范围，对方可消耗本轮反应发动借机攻击！`,
            });
          }
        }
      } else {
        // Out of combat: still enforce token space occupancy so tokens cannot stack on top of each other!
        const oocOcc = evaluateTokenPathOccupancy5e({
          moverToken: token,
          moverCombatant: movedCmbForOcc,
          fromX: prevX,
          fromY: prevY,
          toX: targetX,
          toY: targetY,
          battleMap: room.battleMap,
          combatants: room.combat.combatants,
        });
        if (!oocOcc.ok) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', { message: `🚫 ${oocOcc.reason}` });
          return;
        }
      }
    } else if (!payload.dmFreeMode) {
      // DM moving a token during active combat:
      // - If dmRuleMode is true: enforce strict 5e active-monster turn, alive check, movementRemaining deduction & OA!
      // - If dmRuleMode is omitted/false (legacy): allow free move, still emit OA window for active monster.
      const combatActive =
        room.combat.combatants.length > 0 && room.combat.activeTurnIndex >= 0;
      if (combatActive && (targetX !== prevX || targetY !== prevY)) {
        const active = room.combat.combatants[room.combat.activeTurnIndex];
        const movedCmb = findCombatantForToken(token, room.combat.combatants);

        if (payload.dmRuleMode) {
          if (movedCmb && movedCmb.type === 'monster' && (movedCmb.hp ?? 0) <= 0) {
            socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
            socket.emit('error:toast', {
              message: `💀【${movedCmb.name}】已阵亡，规则模式下无法移动（按住 Ctrl 或切至「自由场控」可调整位置）`,
            });
            return;
          }
          if (movedCmb && active && movedCmb.id !== active.id) {
            socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
            socket.emit('error:toast', {
              message: `当前是【${active.name}】的回合（规则模式仅可移动当前行动单位；按住 Ctrl 或切至「自由场控」可自由调整）`,
            });
            return;
          }
          if (active && movedCmb && movedCmb.id === active.id) {
            const moveEval = calcTokenMoveCostFt(
              prevX,
              prevY,
              targetX,
              targetY,
              room.battleMap.gridSize,
              active.conditions
            );
            if (moveEval.immobilizedReason) {
              socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
              socket.emit('error:toast', {
                message: `无法移动：${moveEval.immobilizedReason}（按住 Ctrl 可强制调整）`,
              });
              return;
            }
            if (!active.turnEconomy) {
              active.turnEconomy = createDefaultTurnEconomy(active.statBlock?.speed || 30);
            }
            if (moveEval.costFt > active.turnEconomy.movementRemaining) {
              socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
              socket.emit('error:toast', {
                message: `移动消耗 ${moveEval.costFt} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}，超出【${active.name}】剩余移动力（${active.turnEconomy.movementRemaining} 尺）（按住 Ctrl 可自由调整）`,
              });
              return;
            }
            const dmOcc = evaluateTokenPathOccupancy5e({
              moverToken: token,
              moverCombatant: movedCmb,
              fromX: prevX,
              fromY: prevY,
              toX: targetX,
              toY: targetY,
              battleMap: room.battleMap,
              combatants: room.combat.combatants,
            });
            if (!dmOcc.ok) {
              socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
              socket.emit('error:toast', {
                message: `🚫 ${dmOcc.reason}（按住 Ctrl 或切至「自由场控」可强制叠放）`,
              });
              return;
            }
            const dmTotalCost = moveEval.costFt + dmOcc.extraDifficultFt;
            if (dmTotalCost > active.turnEconomy.movementRemaining) {
              socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
              socket.emit('error:toast', {
                message: `移动消耗 ${dmTotalCost} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}${
                  dmOcc.extraDifficultFt > 0 ? `（穿越友军格 +${dmOcc.extraDifficultFt} 尺）` : ''
                }，超出【${active.name}】剩余移动力（${active.turnEconomy.movementRemaining} 尺）（按住 Ctrl 可自由调整）`,
              });
              return;
            }
            if (dmTotalCost > 0) {
              active.turnEconomy.movementRemaining = Math.max(
                0,
                active.turnEconomy.movementRemaining - dmTotalCost
              );
              broadcastCombat(io, room);
            }
          }
        }

        // Detect PL Opportunity Attack windows when active living Monster moves voluntarily!
        if (
          !token.isHidden &&
          active &&
          movedCmb &&
          movedCmb.id === active.id &&
          active.type === 'monster' &&
          (active.hp ?? 0) > 0
        ) {
          const threateners = findOpportunityAttackThreateners({
            mover: active,
            moverToken: token,
            fromX: prevX,
            fromY: prevY,
            toX: targetX,
            toY: targetY,
            battleMap: room.battleMap,
            combatants: room.combat.combatants,
            getObserverSenses: (c) =>
              c.type === 'pc' && c.ownerClientId
                ? room.members[c.ownerClientId]?.characterSheet?.featuresAndNotes
                : c.statBlock?.senses,
          });
          if (threateners.length > 0) {
            const oaWindow = {
              id: `oa-win-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              moverCombatantId: active.id,
              moverName: active.name,
              eligibleCombatantIds: threateners.map((t) => t.id),
              createdAt: Date.now(),
            };
            io.to(allChannel(room.roomCode)).emit('combat:oa-window', { window: oaWindow });
            const names = threateners.map((t) => `【${t.name}】`).join('、');
            appendLog(io, room, {
              id: `oa-dm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              kind: 'system',
              visibility: 'public',
              senderName: '借机攻击窗口',
              senderRole: 'DM',
              content: `⚡【${active.name}】未撤离便离开 ${names} 的近战触及范围，已为 ${names} 开启借机攻击窗口！`,
            });
          }
        }
      }
    }

    token.x = targetX;
    token.y = targetY;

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

      if (session.role === 'DM') {
        Object.assign(token, payload.patch);
      } else {
        // V24 Security: PL token:update may only edit safe cosmetic fields (blocks teleport/resize/hide bypass!)
        const p = payload.patch || {};
        if (p.name !== undefined) token.name = p.name;
        if (p.label !== undefined) token.label = p.label;
        if (p.color !== undefined) token.color = p.color;
        if (p.avatarUrl !== undefined) token.avatarUrl = p.avatarUrl;
      }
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

    // V21: Bidirectionally sync linked combatant visibility in Initiative Tracker!
    const linkedCombatant = findCombatantForToken(token, room.combat.combatants);
    if (linkedCombatant && linkedCombatant.isHidden !== token.isHidden) {
      linkedCombatant.isHidden = token.isHidden;
      broadcastCombat(io, room);
    }
  });

  // V21: Automated 5e Teleportation (Misty Step 30ft, Dimension Door, etc.)
  // Bypasses movement budget, difficult terrain, token path obstacles & NEVER provokes Opportunity Attacks!
  socket.on(
    'token:teleport',
    (
      payload: {
        tokenId: string;
        x: number;
        y: number;
        maxDistanceFt?: number;
        spellName?: string;
      },
      ack?: (res: { ok: boolean; distanceFt?: number; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.tokenId) {
        ack?.({ ok: false, error: '无效的瞬移参数' });
        return;
      }
      const { room, session } = ctx;
      const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
      if (!token) {
        ack?.({ ok: false, error: '未找到要传送的棋子' });
        return;
      }
      if (session.role !== 'DM' && token.ownerClientId !== session.clientId) {
        ack?.({ ok: false, error: '你只能传送自己的角色棋子' });
        return;
      }

      const g = Math.max(16, room.battleMap.gridSize || 64);
      const size = Math.max(1, token.sizeInCells || 1);
      const half = (size * g) / 2;
      const destX = Math.max(half, Math.min(1600 - half, Math.round((payload.x - half) / g) * g + half));
      const destY = Math.max(half, Math.min(1040 - half, Math.round((payload.y - half) / g) * g + half));

      const maxDist = Math.max(5, payload.maxDistanceFt ?? 30);
      const distPx = Math.hypot(destX - token.x, destY - token.y);
      const distFt = Math.round((distPx / g) * 5);
      if (distFt > maxDist + 2) {
        ack?.({
          ok: false,
          error: `目标位置距离 ${distFt} 尺，超出【${payload.spellName || '迷踪步'}】最大瞬移射程（${maxDist} 尺）！`,
        });
        return;
      }

      // Check destination cell is unoccupied by any living token (PHB p.260 Misty Step: unoccupied space)
      const destColMin = Math.floor((destX - half + 1) / g);
      const destColMax = destColMin + size - 1;
      const destRowMin = Math.floor((destY - half + 1) / g);
      const destRowMax = destRowMin + size - 1;

      const blocker = room.battleMap.tokens.find((other) => {
        if (other.id === token.id) return false;
        if (other.isHidden && session.role !== 'DM') return false;
        const otherCmb = findCombatantForToken(other, room.combat.combatants);
        if (otherCmb && otherCmb.type === 'monster' && (otherCmb.hp ?? 0) <= 0) return false;
        const oSize = Math.max(1, other.sizeInCells || 1);
        const oHalf = (oSize * g) / 2;
        const oColMin = Math.floor((other.x - oHalf + 1) / g);
        const oColMax = oColMin + oSize - 1;
        const oRowMin = Math.floor((other.y - oHalf + 1) / g);
        const oRowMax = oRowMin + oSize - 1;
        return !(
          destColMax < oColMin ||
          destColMin > oColMax ||
          destRowMax < oRowMin ||
          destRowMin > oRowMax
        );
      });

      if (blocker) {
        ack?.({ ok: false, error: `目标格已被【${blocker.name}】占据，请选择未占据的空地！` });
        return;
      }

      token.x = Math.round(destX);
      token.y = Math.round(destY);

      const channel = token.isHidden ? dmChannel(room.roomCode) : allChannel(room.roomCode);
      io.to(channel).emit('token:moved', {
        tokenId: token.id,
        x: token.x,
        y: token.y,
      });

      appendLog(io, room, {
        id: `tp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: token.isHidden ? 'dm' : 'public',
        senderName: payload.spellName || '迷踪步',
        senderRole: session.role,
        content: `✨【${token.name}】化作银白雾气施放【${payload.spellName || '迷踪步'}】，瞬间传送了 ${distFt} 尺（无视地形阻挡、不消耗移动力、不触发借机攻击）！`,
      });

      ack?.({ ok: true, distanceFt: distFt });
    }
  );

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

  socket.on('map:ping', (payload: { x: number; y: number; color?: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !Number.isFinite(payload?.x) || !Number.isFinite(payload?.y)) return;
    const { room, session } = ctx;
    io.to(allChannel(room.roomCode)).emit('map:pinged', {
      id: `ping-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: Math.round(payload.x),
      y: Math.round(payload.y),
      senderName: session.nickname,
      color: payload.color || (session.role === 'DM' ? '#f59e0b' : '#38bdf8'),
      timestamp: Date.now(),
    });
  });
}
