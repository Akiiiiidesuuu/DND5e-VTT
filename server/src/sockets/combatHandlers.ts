import type { Server, Socket } from 'socket.io';
import {
  computeConcentrationDc,
  computeHealthTier,
  rollDiceExpression,
  type Combatant,
  type ConditionTag,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  getAuthorizedRoom,
  requireDm,
} from './helpers.js';

function sortCombatantsDesc(combatants: Combatant[], activeId?: string): number {
  combatants.sort((a, b) => {
    const ia = a.initiative ?? -999;
    const ib = b.initiative ?? -999;
    if (ib !== ia) return ib - ia;
    return b.initBonus - a.initBonus;
  });
  if (!activeId) return combatants.length > 0 ? 0 : -1;
  return combatants.findIndex((c) => c.id === activeId);
}

export function registerCombatHandlers(io: Server, socket: Socket): void {
  socket.on(
    'combat:add-combatant',
    (payload: {
      name: string;
      type: 'pc' | 'npc' | 'monster';
      initBonus: number;
      hp?: number;
      maxHp?: number;
      ac?: number;
      entityId?: string;
      rollNow?: boolean;
      isHidden?: boolean;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.name) return;
      const { room, session } = ctx;

      const isDm = session.role === 'DM';
      const type = isDm ? payload.type : 'pc';
      const initBonus = Number.isFinite(payload.initBonus) ? payload.initBonus : 0;
      let initiative: number | null = null;

      if (payload.rollNow) {
        const expr = `1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`;
        const roll = rollDiceExpression(expr);
        initiative = roll.total;
        appendLog(io, room, {
          id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: type === 'monster' && payload.isHidden ? 'dm' : 'public',
          senderName: payload.name,
          senderRole: session.role,
          title: '先攻检定',
          roll,
        });
      }

      const maxHp = payload.maxHp ?? payload.hp ?? 10;
      const hp = payload.hp ?? maxHp;

      const combatant: Combatant = {
        id: `cmb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: payload.name,
        type,
        ownerClientId: type === 'pc' ? session.clientId : undefined,
        entityId: payload.entityId,
        initiative,
        initBonus,
        hp,
        maxHp,
        tempHp: 0,
        ac: payload.ac ?? 12,
        healthTier: computeHealthTier(hp, maxHp),
        conditions: [],
        isHidden: isDm ? Boolean(payload.isHidden) : false,
      };

      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;
      room.combat.combatants.push(combatant);
      if (initiative !== null) {
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }

      broadcastCombat(io, room);
    }
  );

  socket.on('combat:roll-initiative', (payload?: { combatantId?: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;

    const targetId = payload?.combatantId;
    const targets = targetId
      ? room.combat.combatants.filter((c) => c.id === targetId)
      : session.role === 'DM'
        ? room.combat.combatants
        : room.combat.combatants.filter((c) => c.ownerClientId === session.clientId);

    if (targets.length === 0) return;

    const activeId =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]?.id
        : undefined;

    for (const c of targets) {
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) continue;
      const expr = `1d20${c.initBonus >= 0 ? `+${c.initBonus}` : c.initBonus}`;
      const roll = rollDiceExpression(expr);
      c.initiative = roll.total;
      appendLog(io, room, {
        id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: c.isHidden ? 'dm' : 'public',
        senderName: c.name,
        senderRole: c.type === 'pc' ? 'PL' : 'DM',
        title: '先攻检定',
        roll,
      });
    }

    room.combat.activeTurnIndex = sortCombatantsDesc(
      room.combat.combatants,
      room.combat.activeTurnIndex >= 0 ? activeId : undefined
    );
    broadcastCombat(io, room);
  });

  socket.on(
    'combat:update-combatant',
    (payload: {
      combatantId: string;
      patch: Partial<{
        name: string;
        initiative: number | null;
        hp: number;
        maxHp: number;
        tempHp: number;
        ac: number;
        conditions: ConditionTag[];
        isHidden: boolean;
      }>;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;

      const combatant = room.combat.combatants.find((c) => c.id === payload.combatantId);
      if (!combatant) return;

      if (session.role !== 'DM' && combatant.ownerClientId !== session.clientId) {
        socket.emit('error:toast', { message: '仅 DM 或本人可修改该战斗单位' });
        return;
      }

      const oldHp = combatant.hp;
      const wasConcentrating = combatant.conditions.includes('专注');

      if (payload.patch.name !== undefined) combatant.name = payload.patch.name;
      if (payload.patch.initiative !== undefined) combatant.initiative = payload.patch.initiative;
      if (payload.patch.hp !== undefined) combatant.hp = Math.max(0, payload.patch.hp);
      if (payload.patch.maxHp !== undefined) combatant.maxHp = Math.max(1, payload.patch.maxHp);
      if (payload.patch.tempHp !== undefined) combatant.tempHp = Math.max(0, payload.patch.tempHp);
      if (payload.patch.ac !== undefined) combatant.ac = payload.patch.ac;
      if (payload.patch.conditions !== undefined) combatant.conditions = payload.patch.conditions;
      if (session.role === 'DM' && payload.patch.isHidden !== undefined) {
        combatant.isHidden = payload.patch.isHidden;
      }

      combatant.healthTier = computeHealthTier(combatant.hp, combatant.maxHp);

      if (payload.patch.initiative !== undefined) {
        const activeId =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }

      // 5e Concentration check reminder on HP damage
      if (
        wasConcentrating &&
        oldHp !== undefined &&
        combatant.hp !== undefined &&
        combatant.hp < oldHp
      ) {
        const damage = oldHp - combatant.hp;
        const dc = computeConcentrationDc(damage);
        io.to(allChannel(room.roomCode)).emit('concentration:prompt', {
          targetClientId: combatant.ownerClientId,
          combatantId: combatant.id,
          characterName: combatant.name,
          damage,
          dc,
        });
        appendLog(io, room, {
          id: `conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'concentration',
          visibility: combatant.isHidden ? 'dm' : 'public',
          senderName: '5e 规则提醒',
          senderRole: 'DM',
          title: `${combatant.name} 专注检定提醒`,
          content: `${combatant.name} 受到 ${damage} 点伤害，必须通过体质豁免（DC ${dc}）以维持专注！`,
          meta: {
            concentrationDc: dc,
            targetClientId: combatant.ownerClientId,
          },
        });
      }

      broadcastCombat(io, room);
    }
  );

  socket.on('combat:remove-combatant', (payload: { combatantId: string }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload?.combatantId) return;
    const { room } = ctx;

    const idx = room.combat.combatants.findIndex((c) => c.id === payload.combatantId);
    if (idx === -1) return;

    room.combat.combatants.splice(idx, 1);
    if (room.combat.combatants.length === 0) {
      room.combat.activeTurnIndex = -1;
    } else if (room.combat.activeTurnIndex >= room.combat.combatants.length) {
      room.combat.activeTurnIndex = 0;
    }

    broadcastCombat(io, room);
  });

  socket.on('combat:next-turn', () => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    const count = room.combat.combatants.length;
    if (count === 0) return;

    if (room.combat.activeTurnIndex < 0) {
      room.combat.activeTurnIndex = 0;
    } else {
      const next = room.combat.activeTurnIndex + 1;
      if (next >= count) {
        room.combat.activeTurnIndex = 0;
        room.combat.round += 1;
      } else {
        room.combat.activeTurnIndex = next;
      }
    }

    const active = room.combat.combatants[room.combat.activeTurnIndex];
    if (active && !active.isHidden) {
      appendLog(io, room, {
        id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '战斗追踪器',
        senderRole: 'DM',
        content: `第 ${room.combat.round} 轮 · 轮到【${active.name}】行动`,
      });
    }

    broadcastCombat(io, room);
  });

  socket.on('combat:reset', (payload?: { clearAll?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    room.combat.round = 1;
    room.combat.activeTurnIndex = -1;
    if (payload?.clearAll) {
      room.combat.combatants = [];
    } else {
      for (const c of room.combat.combatants) {
        c.initiative = null;
      }
    }

    broadcastCombat(io, room);
  });
}
