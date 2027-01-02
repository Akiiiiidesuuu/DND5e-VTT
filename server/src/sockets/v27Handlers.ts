import type { Server, Socket } from 'socket.io';
import {
  calcTokenDistanceFt,
  computeAutoRevealFogCells5e,
  findTokenForCombatant,
  parseCreatureSenses5e,
  rollDiceExpression,
  type ConditionTag,
  type FactionType,
  type KnownNpcEntry,
  type MapTrap,
  type MapWallKind,
  type MapWallSegment,
  type QuestEntry,
  type RoomContainer,
  type RoomContainerItem,
  type ServerRoomState,
} from '@dnd-vtt/shared';
import {
  appendLog,
  broadcastCombat,
  broadcastContainers,
  broadcastKnownNpcs,
  broadcastMap,
  broadcastMapPatch,
  broadcastQuests,
  broadcastSessionStats,
  getAuthorizedRoom,
  requireDm,
} from './helpers.js';
import { applyHpDeltaToCombatant, initiateSaveBatch } from '../utils/combatResolution.js';

export function computeVisionRadiusForToken(room: ServerRoomState, token: { id: string; ownerClientId?: string }): number {
  const ambient = room.battleMap.lighting?.ambient || 'bright';
  let radiusFt = ambient === 'bright' ? 60 : ambient === 'dim' ? 40 : 10;

  if (token.ownerClientId) {
    const m = room.members[token.ownerClientId];
    const rawSenses = m?.characterSheet?.featuresAndNotes || '';
    const senses = parseCreatureSenses5e(rawSenses);
    const maxSense = Math.max(
      senses.darkvisionFt,
      senses.blindsightFt,
      senses.truesightFt,
      /魔鬼视界|devil'?s?\s*sight/i.test(rawSenses) ? 120 : 0
    );
    if (maxSense > radiusFt) radiusFt = maxSense;
  }

  for (const src of room.battleMap.lighting?.sources || []) {
    if (src.attachedTokenId === token.id) {
      const lightReach = (src.brightRadiusFt || 0) + (src.dimRadiusFt || 0);
      if (lightReach > radiusFt) radiusFt = lightReach;
    }
  }
  return Math.max(10, Math.min(120, radiusFt));
}

export function revealAutoFogForToken(
  room: ServerRoomState,
  tok: { id: string; kind: string; x: number; y: number; ownerClientId?: string }
): boolean {
  if (!room.battleMap.fog?.enabled || !room.battleMap.autoFogVision) return false;
  if (tok.kind !== 'PC' && tok.kind !== 'Companion') return false;
  const set = new Set(room.battleMap.fog.revealedCells || []);
  const before = set.size;
  const visionRadiusFt = computeVisionRadiusForToken(room, tok);
  const cells = computeAutoRevealFogCells5e({
    originX: tok.x,
    originY: tok.y,
    visionRadiusFt,
    gridSize: room.battleMap.gridSize,
    walls: room.battleMap.walls,
  });
  for (const c of cells) set.add(c);
  if (set.size !== before) {
    room.battleMap.fog.revealedCells = Array.from(set);
    return true;
  }
  return false;
}

export function revealAutoFogForAllPartyTokens(room: ServerRoomState): boolean {
  if (!room.battleMap.fog?.enabled || !room.battleMap.autoFogVision) return false;
  const set = new Set(room.battleMap.fog.revealedCells || []);
  const before = set.size;
  for (const tok of room.battleMap.tokens) {
    if (tok.kind !== 'PC' && tok.kind !== 'Companion') continue;
    const visionRadiusFt = computeVisionRadiusForToken(room, tok);
    const cells = computeAutoRevealFogCells5e({
      originX: tok.x,
      originY: tok.y,
      visionRadiusFt,
      gridSize: room.battleMap.gridSize,
      walls: room.battleMap.walls,
    });
    for (const c of cells) set.add(c);
  }
  if (set.size !== before) {
    room.battleMap.fog.revealedCells = Array.from(set);
    return true;
  }
  return false;
}

export function registerV27Handlers(io: Server, socket: Socket): void {
  // =========================================================================
  // 1. Secret Map Traps & Triggers
  // =========================================================================
  socket.on(
    'map:upsert-trap',
    (
      payload: { trap: Omit<MapTrap, 'id'> & { id?: string } },
      ack?: (res: { ok: boolean; trapId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.trap) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.battleMap.traps) room.battleMap.traps = [];
      const id = payload.trap.id || `trap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const entry: MapTrap = {
        ...payload.trap,
        id,
        name: payload.trap.name?.trim() || '隐藏陷阱',
        radiusCells: Math.max(0.45, Math.min(4, payload.trap.radiusCells || 0.7)),
        detectDc: Math.max(1, Math.min(35, Math.round(payload.trap.detectDc || 14))),
        disarmDc: Math.max(1, Math.min(35, Math.round(payload.trap.disarmDc || 14))),
        revealed: Boolean(payload.trap.revealed),
      };
      const idx = room.battleMap.traps.findIndex((t) => t.id === id);
      if (idx >= 0) room.battleMap.traps[idx] = entry;
      else room.battleMap.traps.push(entry);
      broadcastMap(io, room);
      ack?.({ ok: true, trapId: id });
    }
  );

  socket.on(
    'map:remove-trap',
    (payload: { trapId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.trapId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.battleMap.traps = (room.battleMap.traps || []).filter((t) => t.id !== payload.trapId);
      broadcastMap(io, room);
      ack?.({ ok: true });
    }
  );

  socket.on(
    'map:disarm-trap',
    (payload: { trapId: string; byName?: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.trapId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const trap = (room.battleMap.traps || []).find((t) => t.id === payload.trapId);
      if (!trap) {
        ack?.({ ok: false });
        return;
      }
      trap.disarmed = true;
      trap.revealed = true;
      broadcastMap(io, room);
      appendLog(io, room, {
        id: `trap-disarm-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '机关解除',
        senderRole: 'DM',
        content: `🔧 陷阱【${trap.name}】已被${payload.byName ? `【${payload.byName}】` : ''}成功解除！`,
      });
      ack?.({ ok: true });
    }
  );

  socket.on(
    'map:trigger-trap',
    (
      payload: {
        trapId: string;
        victimCombatantIds?: string[];
        revealOnly?: boolean;
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.trapId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const trap = (room.battleMap.traps || []).find((t) => t.id === payload.trapId);
      if (!trap) {
        ack?.({ ok: false });
        return;
      }
      trap.revealed = true;
      if (payload.revealOnly) {
        broadcastMap(io, room);
        appendLog(io, room, {
          id: `trap-rev-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '发现陷阱',
          senderRole: 'DM',
          content: `👁️ 隐藏陷阱【${trap.name}】已显露于地图上（解除 DC ${trap.disarmDc}）！`,
        });
        ack?.({ ok: true });
        return;
      }

      trap.triggered = true;
      broadcastMap(io, room);

      // Determine victims: explicit IDs OR all combatants within trap radius!
      let victims = (payload.victimCombatantIds || [])
        .map((id) => room.combat.combatants.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c));

      if (victims.length === 0) {
        const g = Math.max(16, room.battleMap.gridSize || 64);
        const radPx = Math.max(0.6, trap.radiusCells || 0.7) * g;
        victims = room.combat.combatants.filter((c) => {
          const tok = findTokenForCombatant(c, room.battleMap.tokens);
          if (!tok) return false;
          return Math.hypot(tok.x - trap.x, tok.y - trap.y) <= radPx + g * 0.35;
        });
      }

      appendLog(io, room, {
        id: `trap-trig-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '陷阱触发',
        senderRole: 'DM',
        content: `💣 陷阱【${trap.name}】被触发！${trap.description ? `${trap.description} ` : ''}${
          trap.saveAbility && trap.saveDc
            ? `需要过 DC ${trap.saveDc} 豁免`
            : ''
        }${trap.damageExpr ? `（伤害 ${trap.damageExpr} ${trap.damageType || '穿刺'}）` : ''}！`,
      });

      if (victims.length > 0 && trap.saveAbility && trap.saveDc) {
        initiateSaveBatch(io, room, socket.id, {
          sourceName: `陷阱 · ${trap.name}`,
          effectName: trap.name,
          targetCombatantIds: victims.map((v) => v.id),
          saveAbility: trap.saveAbility,
          saveDc: trap.saveDc,
          damageExpr: trap.damageExpr,
          damageType: trap.damageType || '穿刺',
          saveHalfOnSuccess: trap.saveHalfOnSuccess !== false,
          applyConditionOnFail: trap.applyConditionOnFail as ConditionTag | undefined,
        });
      } else if (victims.length > 0 && trap.damageExpr) {
        let dmg = 0;
        try {
          dmg = rollDiceExpression(trap.damageExpr).total;
        } catch {
          socket.emit('error:toast', { message: `陷阱伤害公式无效：${trap.damageExpr}` });
          ack?.({ ok: false });
          return;
        }
        for (const v of victims) {
          applyHpDeltaToCombatant(io, room, v, -dmg, `陷阱 · ${trap.name}`, {
            damageType: trap.damageType || '穿刺',
            isWeaponDamage: false,
          });
        }
      }

      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 2. Tactical Walls, Doors & Auto-Reveal Fog Vision
  // =========================================================================
  socket.on(
    'map:add-wall',
    (
      payload: { x1: number; y1: number; x2: number; y2: number; kind: MapWallKind },
      ack?: (res: { ok: boolean; wallId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.battleMap.walls) room.battleMap.walls = [];
      const wall: MapWallSegment = {
        id: `wall-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        x1: Math.round(payload.x1),
        y1: Math.round(payload.y1),
        x2: Math.round(payload.x2),
        y2: Math.round(payload.y2),
        kind: payload.kind || 'wall',
        isOpen: false,
      };
      room.battleMap.walls.push(wall);
      broadcastMap(io, room);
      ack?.({ ok: true, wallId: wall.id });
    }
  );

  socket.on(
    'map:remove-wall',
    (payload: { wallId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.wallId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.battleMap.walls = (room.battleMap.walls || []).filter((w) => w.id !== payload.wallId);
      const fogChanged = revealAutoFogForAllPartyTokens(room);
      broadcastMap(io, room);
      if (fogChanged) broadcastCombat(io, room);
      ack?.({ ok: true });
    }
  );

  socket.on('map:clear-walls', (arg1?: unknown, arg2?: (res: { ok: boolean }) => void) => {
    const ack = (typeof arg1 === 'function' ? arg1 : arg2) as ((res: { ok: boolean }) => void) | undefined;
    const ctx = requireDm(socket);
    if (!ctx) {
      ack?.({ ok: false });
      return;
    }
    const { room } = ctx;
    room.battleMap.walls = [];
    const fogChanged = revealAutoFogForAllPartyTokens(room);
    broadcastMap(io, room);
    if (fogChanged) broadcastCombat(io, room);
    ack?.({ ok: true });
  });

  socket.on(
    'map:toggle-door',
    (payload: { wallId: string }, ack?: (res: { ok: boolean; isOpen?: boolean; error?: string }) => void) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.wallId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const wall = (room.battleMap.walls || []).find((w) => w.id === payload.wallId);
      if (!wall || wall.kind === 'wall') {
        ack?.({ ok: false, error: '该线段不是可开关的门' });
        return;
      }
      if (session.role !== 'DM') {
        if (wall.kind === 'locked_door') {
          socket.emit('error:toast', { message: '🔒 这扇门已上锁，需先通过开锁检定或请 DM 开启！' });
          ack?.({ ok: false, error: '门已上锁' });
          return;
        }
        if (wall.kind === 'secret_door' && !wall.isOpen) {
          ack?.({ ok: false, error: '无法操作未发现的暗门' });
          return;
        }
        // Check PL's token is within 10ft of the door midpoint
        const myTok = room.battleMap.tokens.find(
          (t) => t.kind === 'PC' && t.ownerClientId === session.clientId
        );
        if (myTok) {
          const midX = (wall.x1 + wall.x2) / 2;
          const midY = (wall.y1 + wall.y2) / 2;
          const distFt = calcTokenDistanceFt(
            myTok,
            { ...myTok, x: midX, y: midY, sizeInCells: 1 },
            room.battleMap.gridSize
          );
          if (distFt > 10) {
            socket.emit('error:toast', { message: '🚪 距离门太远（需靠近至 10 尺内才可开关）！' });
            ack?.({ ok: false, error: '距离太远' });
            return;
          }
        }
      }

      wall.isOpen = !wall.isOpen;
      let fogChanged = false;
      if (wall.isOpen) {
        fogChanged = revealAutoFogForAllPartyTokens(room);
      }
      broadcastMap(io, room);
      if (fogChanged) broadcastCombat(io, room);
      appendLog(io, room, {
        id: `door-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: session.nickname,
        senderRole: session.role,
        content: `🚪【${session.nickname}】${wall.isOpen ? '打开了' : '关上了'}一扇${
          wall.kind === 'secret_door' ? '暗门' : wall.kind === 'locked_door' ? '上锁的门' : '门'
        }。`,
      });
      ack?.({ ok: true, isOpen: wall.isOpen });
    }
  );

  socket.on(
    'map:set-auto-fog-vision',
    (payload: { enabled: boolean }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.battleMap.autoFogVision = Boolean(payload?.enabled);
      let fogChanged = false;
      if (room.battleMap.autoFogVision) {
        if (!room.battleMap.fog) {
          room.battleMap.fog = { enabled: true, revealedCells: [] };
        }
        fogChanged = revealAutoFogForAllPartyTokens(room);
      }
      broadcastMap(io, room);
      if (fogChanged) broadcastCombat(io, room);
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 3. Merchant Shops & Loot Chests (Room Containers)
  // =========================================================================
  socket.on(
    'room:upsert-container',
    (
      payload: { container: Omit<RoomContainer, 'id' | 'createdAt'> & { id?: string; createdAt?: number } },
      ack?: (res: { ok: boolean; containerId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.container) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.containers) room.containers = [];
      const id = payload.container.id || `cont-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const cleanItems: RoomContainerItem[] = (payload.container.items || []).map((it, i) => ({
        ...it,
        id: it.id || `ci-${Date.now()}-${i}`,
        name: it.name.trim() || '未命名物品',
        quantity: Math.max(1, Math.floor(it.quantity || 1)),
        priceGp: Math.max(0, Number(it.priceGp || 0)),
      }));
      const entry: RoomContainer = {
        id,
        kind: payload.container.kind === 'shop' ? 'shop' : 'chest',
        title: payload.container.title?.trim() || (payload.container.kind === 'shop' ? '神秘商店' : '战利品宝箱'),
        description: payload.container.description?.trim() || undefined,
        openToPlayers: Boolean(payload.container.openToPlayers),
        items: cleanItems,
        createdAt: payload.container.createdAt || Date.now(),
      };
      const idx = room.containers.findIndex((c) => c.id === id);
      if (idx >= 0) room.containers[idx] = entry;
      else room.containers.push(entry);
      broadcastContainers(io, room);
      ack?.({ ok: true, containerId: id });
    }
  );

  socket.on(
    'room:remove-container',
    (payload: { containerId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.containerId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.containers = (room.containers || []).filter((c) => c.id !== payload.containerId);
      broadcastContainers(io, room);
      ack?.({ ok: true });
    }
  );

  socket.on(
    'room:container-take-or-buy',
    (
      payload: { containerId: string; itemId: string; quantity?: number; buyerGp?: number },
      ack?: (res: { ok: boolean; error?: string; gpCost?: number }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.containerId || !payload?.itemId) {
        ack?.({ ok: false, error: '参数无效' });
        return;
      }
      const { room, session } = ctx;
      const container = (room.containers || []).find((c) => c.id === payload.containerId);
      if (!container) {
        ack?.({ ok: false, error: '商店/宝箱不存在' });
        return;
      }
      if (session.role !== 'DM' && !container.openToPlayers) {
        ack?.({ ok: false, error: '该商店/宝箱尚未对玩家开放' });
        return;
      }
      const item = container.items.find((i) => i.id === payload.itemId);
      const qty = Math.max(1, Math.floor(payload.quantity || 1));
      if (!item || item.quantity < qty) {
        ack?.({ ok: false, error: '库存不足或已被队友领走！' });
        return;
      }
      const gpCost = container.kind === 'shop' ? Math.max(0, item.priceGp * qty) : 0;
      const member = room.members[session.clientId];
      const availableGp =
        member?.characterSheet?.currency?.gp ??
        (typeof payload.buyerGp === 'number' ? payload.buyerGp : Infinity);

      if (gpCost > 0 && session.role !== 'DM' && availableGp < gpCost) {
        ack?.({ ok: false, error: `金币不足（需要 ${gpCost} GP，当前仅 ${availableGp} GP）` });
        return;
      }

      if (gpCost > 0 && member?.characterSheet?.currency) {
        member.characterSheet.currency.gp = Math.max(0, member.characterSheet.currency.gp - gpCost);
      }

      item.quantity -= qty;
      if (item.quantity <= 0) {
        container.items = container.items.filter((i) => i.id !== item.id);
      }

      io.to(socket.id).emit('character:container-item-received', {
        containerTitle: container.title,
        containerKind: container.kind,
        item: { ...item, quantity: qty },
        gpCost,
      });

      const buyerName = member?.characterSummary?.name || session.nickname;
      appendLog(io, room, {
        id: `cont-tx-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: container.kind === 'shop' ? '商店交易' : '宝箱拾取',
        senderRole: session.role,
        content:
          container.kind === 'shop'
            ? `🪙【${buyerName}】在「${container.title}」购买了【${item.name}】×${qty}（花费 ${gpCost} GP）！`
            : `🎁【${buyerName}】从「${container.title}」拾取了【${item.name}】×${qty}！`,
      });
      broadcastContainers(io, room);
      ack?.({ ok: true, gpCost });
    }
  );

  // =========================================================================
  // 4. Shared Party Quest Journal & Known NPC Directory
  // =========================================================================
  socket.on(
    'room:upsert-quest',
    (
      payload: { quest: Omit<QuestEntry, 'id' | 'updatedAt'> & { id?: string } },
      ack?: (res: { ok: boolean; questId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.quest) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.quests) room.quests = [];
      const id = payload.quest.id || `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const entry: QuestEntry = {
        id,
        title: payload.quest.title?.trim() || '新任务',
        kind: payload.quest.kind === 'side' ? 'side' : 'main',
        status: payload.quest.status || 'active',
        summary: payload.quest.summary?.trim() || '',
        updatedAt: Date.now(),
      };
      const idx = room.quests.findIndex((q) => q.id === id);
      if (idx >= 0) room.quests[idx] = entry;
      else room.quests.unshift(entry);
      broadcastQuests(io, room);
      ack?.({ ok: true, questId: id });
    }
  );

  socket.on(
    'room:remove-quest',
    (payload: { questId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.questId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.quests = (room.quests || []).filter((q) => q.id !== payload.questId);
      broadcastQuests(io, room);
      ack?.({ ok: true });
    }
  );

  socket.on(
    'room:upsert-known-npc',
    (
      payload: { npc: Omit<KnownNpcEntry, 'id'> & { id?: string } },
      ack?: (res: { ok: boolean; npcId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.npc) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.knownNpcs) room.knownNpcs = [];
      const id = payload.npc.id || `npc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const entry: KnownNpcEntry = {
        id,
        name: payload.npc.name?.trim() || '神秘人物',
        roleTitle: payload.npc.roleTitle?.trim() || undefined,
        faction: (payload.npc.faction as FactionType) || 'neutral',
        factionGroup: payload.npc.factionGroup?.trim() || undefined,
        notes: payload.npc.notes?.trim() || undefined,
        avatarUrl: payload.npc.avatarUrl,
        revealed: payload.npc.revealed !== false,
      };
      const idx = room.knownNpcs.findIndex((n) => n.id === id);
      if (idx >= 0) room.knownNpcs[idx] = entry;
      else room.knownNpcs.push(entry);
      broadcastKnownNpcs(io, room);
      ack?.({ ok: true, npcId: id });
    }
  );

  socket.on(
    'room:remove-known-npc',
    (payload: { npcId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.npcId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.knownNpcs = (room.knownNpcs || []).filter((n) => n.id !== payload.npcId);
      broadcastKnownNpcs(io, room);
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 5. Session Recap Stats Reset
  // =========================================================================
  socket.on('room:reset-session-stats', (arg1?: unknown, arg2?: (res: { ok: boolean }) => void) => {
    const ack = (typeof arg1 === 'function' ? arg1 : arg2) as ((res: { ok: boolean }) => void) | undefined;
    const ctx = requireDm(socket);
    if (!ctx) {
      ack?.({ ok: false });
      return;
    }
    const { room } = ctx;
    room.sessionStats = { startedAt: Date.now(), byActor: {}, highlights: [] };
    broadcastSessionStats(io, room);
    ack?.({ ok: true });
  });

  // =========================================================================
  // 6. V28 Mounted Combat: Mount / Dismount (PHB p.198)
  // =========================================================================
  socket.on(
    'token:mount-toggle',
    (
      payload: { riderTokenId: string; mountTokenId?: string | null },
      ack?: (res: { ok: boolean; mountedOnTokenId?: string | null; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.riderTokenId) {
        ack?.({ ok: false, error: '无效的骑乘请求' });
        return;
      }
      const { room, session } = ctx;
      const rider = room.battleMap.tokens.find((t) => t.id === payload.riderTokenId);
      if (!rider) {
        ack?.({ ok: false, error: '未找到骑手棋子' });
        return;
      }
      if (session.role !== 'DM' && rider.ownerClientId && rider.ownerClientId !== session.clientId) {
        ack?.({ ok: false, error: '你只能操作自己的角色上下马' });
        return;
      }

      const riderCmb = room.combat.combatants.find(
        (c) =>
          (rider.ownerClientId && c.ownerClientId === rider.ownerClientId) ||
          c.name === rider.name
      );
      const isActiveCombatTurn =
        room.combat.activeTurnIndex >= 0 &&
        riderCmb &&
        room.combat.combatants[room.combat.activeTurnIndex]?.id === riderCmb.id;

      // Dismount
      if (!payload.mountTokenId || rider.mountedOnTokenId === payload.mountTokenId) {
        const oldMount = room.battleMap.tokens.find((t) => t.id === rider.mountedOnTokenId);
        const halfMove = Math.floor((riderCmb?.turnEconomy?.maxMovement || 30) / 2);
        if (isActiveCombatTurn && riderCmb?.turnEconomy && session.role !== 'DM') {
          if (riderCmb.turnEconomy.movementRemaining < halfMove) {
            ack?.({ ok: false, error: `下马需消耗一半移动速度（${halfMove} 尺），剩余移动力不足` });
            return;
          }
          riderCmb.turnEconomy.movementRemaining -= halfMove;
          broadcastCombat(io, room);
        }
        rider.mountedOnTokenId = undefined;
        broadcastMap(io, room);
        appendLog(io, room, {
          id: `dismount-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '骑乘战斗',
          senderRole: session.role,
          content: `🚶【${rider.name}】从【${oldMount?.name || '坐骑'}】背上翻身下马${
            isActiveCombatTurn ? `（消耗一半移动速度 ${halfMove} 尺）` : ''
          }！`,
        });
        ack?.({ ok: true, mountedOnTokenId: null });
        return;
      }

      // Mount
      const mount = room.battleMap.tokens.find((t) => t.id === payload.mountTokenId);
      if (!mount || mount.id === rider.id) {
        ack?.({ ok: false, error: '未找到有效的坐骑棋子' });
        return;
      }
      const distFt = calcTokenDistanceFt(rider, mount, room.battleMap.gridSize);
      if (session.role !== 'DM' && distFt > 5) {
        ack?.({ ok: false, error: `距离坐骑 ${distFt} 尺，必须处于 5 尺内才能上马` });
        return;
      }
      const halfMove = Math.floor((riderCmb?.turnEconomy?.maxMovement || 30) / 2);
      if (isActiveCombatTurn && riderCmb?.turnEconomy && session.role !== 'DM') {
        if (riderCmb.turnEconomy.movementRemaining < halfMove) {
          ack?.({ ok: false, error: `上马需消耗一半移动速度（${halfMove} 尺），剩余移动力不足` });
          return;
        }
        riderCmb.turnEconomy.movementRemaining -= halfMove;
        broadcastCombat(io, room);
      }

      rider.mountedOnTokenId = mount.id;
      rider.x = mount.x;
      rider.y = mount.y;
      broadcastMap(io, room);
      appendLog(io, room, {
        id: `mount-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '骑乘战斗',
        senderRole: session.role,
        content: `🐴【${rider.name}】翻身骑上【${mount.name}】${
          isActiveCombatTurn ? `（消耗一半移动速度 ${halfMove} 尺）` : ''
        }，之后移动坐骑将自动携带骑手同行！`,
      });
      ack?.({ ok: true, mountedOnTokenId: mount.id });
    }
  );
}
