import type { Server, Socket } from 'socket.io';
import {
  calcTokenDistanceFt,
  computeConcentrationDc,
  computeHealthTier,
  createDefaultTurnEconomy,
  findTokenForCombatant,
  INCAPACITATING_CONDITIONS,
  inferMonsterMeleeReachFt,
  isTargetAllyOf,
  resolveMonsterStatBlock,
  rollDiceExpression,
  type Combatant,
  type ConditionTag,
  type MonsterStatBlock,
  type ServerRoomState,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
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
  // Keep pre-combat prep state (-1) until DM explicitly starts combat via combat:next-turn!
  if (!activeId) return -1;
  return combatants.findIndex((c) => c.id === activeId);
}

function resetCombatantTurnEconomy(io: Server, room: ServerRoomState, c: Combatant): void {
  const maxMove = c.turnEconomy?.maxMovement || c.statBlock?.speed || 30;
  const immobilized = c.conditions.some((t) =>
    (['束缚', '麻痹', '昏迷', '眩晕', '被擒抱'] as ConditionTag[]).includes(t)
  );
  c.turnEconomy = {
    actions: 1,
    maxActions: 1,
    bonusActions: 1,
    maxBonusActions: 1,
    reactions: 1,
    maxReactions: 1,
    movementRemaining: immobilized ? 0 : maxMove,
    maxMovement: maxMove,
  };
  c.multiattackRemaining = 0;
  c.bonusLeveledSpellCast = false;
  c.disengaged = false;

  // PHB p.192: Dodge ends at start of your next turn (sync removal back to PC client!)
  if (c.conditions.includes('回避')) {
    c.conditions = c.conditions.filter((t) => t !== '回避');
    if (c.type === 'pc' && c.ownerClientId) {
      const member = room.members[c.ownerClientId];
      if (member?.characterSummary) {
        member.characterSummary.conditions = c.conditions;
      }
      if (member?.socketId) {
        io.to(member.socketId).emit('character:condition-delta', {
          add: [],
          remove: ['回避'],
          conditions: c.conditions,
        });
      }
    }
  }

  // PHB p.275: Shield (+5 temp AC) expires at start of caster's next turn
  if (c.tempAcBonus && c.tempAcBonus !== 0) {
    c.tempAcBonus = 0;
    if (c.type === 'pc' && c.ownerClientId) {
      const member = room.members[c.ownerClientId];
      if (member?.characterSummary) {
        member.characterSummary.tempAcBonus = 0;
      }
      if (member?.socketId) {
        io.to(member.socketId).emit('character:temp-ac-cleared', {
          reason: '你的回合开始，护盾术临时 AC (+5) 已自动到期恢复',
        });
      }
    }
  }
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
      speed?: number;
      entityId?: string;
      rollNow?: boolean;
      isHidden?: boolean;
      statBlock?: MonsterStatBlock;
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

      // Auto-resolve SRD monster stat block if DM adds any monster
      const resolvedStatBlock =
        isDm && type === 'monster'
          ? resolveMonsterStatBlock({
              id: `mon-${Date.now()}`,
              name: payload.name,
              hp,
              maxHp,
              ac: payload.ac,
              initBonus,
              statBlock: payload.statBlock,
            })
          : undefined;

      const speed = payload.speed ?? resolvedStatBlock?.speed ?? 30;

      const ownerSummary = type === 'pc' ? room.members[session.clientId]?.characterSummary : undefined;

      // Prevent duplicate PC entries when a PL clicks "Join Combat" twice: update & reroll existing entry!
      if (type === 'pc') {
        const existingPc = room.combat.combatants.find(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (existingPc) {
          existingPc.name = payload.name;
          existingPc.initBonus = initBonus;
          if (initiative !== null) existingPc.initiative = initiative;
          existingPc.hp = hp;
          existingPc.maxHp = maxHp;
          existingPc.ac = payload.ac ?? existingPc.ac;
          existingPc.meleeReachFt = ownerSummary?.meleeReachFt ?? existingPc.meleeReachFt ?? 5;
          existingPc.healthTier = computeHealthTier(hp, maxHp);
          const activeId =
            room.combat.activeTurnIndex >= 0
              ? room.combat.combatants[room.combat.activeTurnIndex]?.id
              : undefined;
          if (initiative !== null) {
            room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
          }
          broadcastCombat(io, room);
          return;
        }
      }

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
        tempHp: ownerSummary?.tempHp ?? 0,
        ac: payload.ac ?? 12,
        tempAcBonus: ownerSummary?.tempAcBonus ?? 0,
        hasEvasion: ownerSummary?.hasEvasion ?? false,
        meleeReachFt:
          type === 'monster'
            ? inferMonsterMeleeReachFt(resolvedStatBlock?.actions)
            : ownerSummary?.meleeReachFt ?? 5,
        resistances: resolvedStatBlock?.resistances || ownerSummary?.resistances,
        immunities: resolvedStatBlock?.immunities || ownerSummary?.immunities,
        vulnerabilities: resolvedStatBlock?.vulnerabilities || ownerSummary?.vulnerabilities,
        healthTier: computeHealthTier(hp, maxHp),
        conditions: (ownerSummary?.conditions as ConditionTag[] | undefined) || [],
        isHidden: isDm ? Boolean(payload.isHidden) : false,
        turnEconomy: createDefaultTurnEconomy(speed),
        statBlock: resolvedStatBlock,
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

      // 5e Automatic Condition Rules:
      // 1) Incapacitating conditions (昏迷/麻痹/眩晕) immediately break 专注
      const condSet = new Set<ConditionTag>(combatant.conditions);
      if (INCAPACITATING_CONDITIONS.some((inc) => condSet.has(inc))) {
        condSet.delete('专注');
      }

      // 2) Dropping to 0 HP automatically applies 昏迷 + 倒地 and breaks 专注; healing > 0 removes 昏迷
      let hpBrokeConcentration = false;
      if (oldHp !== undefined && combatant.hp !== undefined) {
        if (oldHp > 0 && combatant.hp === 0) {
          condSet.add('昏迷');
          condSet.add('倒地');
          if (condSet.delete('专注')) hpBrokeConcentration = true;
        } else if (oldHp === 0 && combatant.hp > 0) {
          condSet.delete('昏迷');
        }
      }
      combatant.conditions = Array.from(condSet);

      // Keep owning player's Character Sheet conditions in sync
      if (combatant.ownerClientId && (payload.patch.conditions !== undefined || payload.patch.hp !== undefined)) {
        const ownerMember = room.members[combatant.ownerClientId];
        if (ownerMember?.socketId) {
          io.to(ownerMember.socketId).emit('character:condition-delta', {
            add: [],
            remove: [],
            conditions: combatant.conditions,
          });
        }
      }

      combatant.healthTier = computeHealthTier(combatant.hp, combatant.maxHp);

      if (payload.patch.initiative !== undefined) {
        const activeId =
          room.combat.activeTurnIndex >= 0
            ? room.combat.combatants[room.combat.activeTurnIndex]?.id
            : undefined;
        room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      }

      // 5e Concentration check reminder on HP damage (if still > 0 HP; 0 HP already broke concentration)
      if (
        wasConcentrating &&
        !hpBrokeConcentration &&
        oldHp !== undefined &&
        combatant.hp !== undefined &&
        combatant.hp > 0 &&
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
          senderName: '规则提醒',
          senderRole: 'DM',
          title: `${combatant.name} 专注检定提醒`,
          content: `${combatant.name} 受到 ${damage} 点伤害，必须通过体质豁免（DC ${dc}）以维持专注！`,
          meta: {
            concentrationDc: dc,
            targetClientId: combatant.ownerClientId,
          },
        });
      } else if (hpBrokeConcentration) {
        appendLog(io, room, {
          id: `conc-zero-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: combatant.isHidden ? 'dm' : 'public',
          senderName: '规则提醒',
          senderRole: 'DM',
          content: `${combatant.name} 生命值归 0 陷入【昏迷】【倒地】，【专注】已自动中断！`,
        });
      }

      broadcastCombat(io, room);

      // Notify if the last living monster just dropped to 0 HP!
      if (
        combatant.type === 'monster' &&
        oldHp !== undefined &&
        oldHp > 0 &&
        combatant.hp !== undefined &&
        combatant.hp <= 0
      ) {
        const monsters = room.combat.combatants.filter((x) => x.type === 'monster');
        if (monsters.length > 0 && monsters.every((m) => (m.hp ?? 0) <= 0)) {
          appendLog(io, room, {
            id: `all-dead-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '战斗追踪器',
            senderRole: 'DM',
            content: '🎉 战场上所有敌对怪物已全部阵亡！DM 可点击「结束战斗」或「清理尸体」。',
          });
        }
      }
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

  const advanceTurn = (room: ServerRoomState) => {
    const count = room.combat.combatants.length;
    if (count === 0) return;

    const isDeadMonster = (c: Combatant) => c.type === 'monster' && (c.hp ?? 0) <= 0;

    let idx = room.combat.activeTurnIndex;
    let steps = 0;
    do {
      if (idx < 0) {
        idx = 0;
      } else {
        idx += 1;
        if (idx >= count) {
          idx = 0;
          room.combat.round += 1;
        }
      }
      steps += 1;
    } while (steps < count && isDeadMonster(room.combat.combatants[idx]));

    room.combat.activeTurnIndex = idx;

    const active = room.combat.combatants[room.combat.activeTurnIndex];
    if (active && !isDeadMonster(active)) {
      resetCombatantTurnEconomy(io, room, active);
      if (!active.isHidden) {
        const condHint =
          active.conditions.length > 0
            ? `（当前状态：${active.conditions.join('、')}）`
            : '';
        appendLog(io, room, {
          id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: '战斗追踪器',
          senderRole: 'DM',
          content: `第 ${room.combat.round} 轮 · 轮到【${active.name}】行动${condHint}`,
        });
      }
    }

    // Clear any stale Opportunity Attack window on turn change
    io.to(allChannel(room.roomCode)).emit('combat:oa-window', { window: null });
    broadcastCombat(io, room);
  };

  socket.on('combat:next-turn', () => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    advanceTurn(ctx.room);
  });

  // Allows the active PL (or DM) to end their own turn just like BG3's End Turn button
  socket.on('combat:end-my-turn', () => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const active =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]
        : undefined;
    if (!active) return;
    if (session.role !== 'DM' && active.ownerClientId !== session.clientId) {
      socket.emit('error:toast', { message: '当前不是你的行动回合' });
      return;
    }
    advanceTurn(room);
  });

  // Spend or adjust per-turn Action / Bonus Action / Reaction / Movement
  socket.on(
    'combat:spend-economy',
    (payload: {
      combatantId: string;
      kind: 'action' | 'bonus' | 'reaction' | 'movement' | 'reset';
      delta?: number;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;

      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) return;
      const member = room.members[session.clientId];
      const ownsByName =
        c.type === 'pc' &&
        (c.name === member?.nickname || c.name === member?.characterSummary?.name);
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId && !ownsByName) return;

      if (!c.turnEconomy) {
        c.turnEconomy = createDefaultTurnEconomy(c.statBlock?.speed || 30);
      }

      const d = payload.delta ?? -1;
      if (payload.kind === 'reset') {
        resetCombatantTurnEconomy(io, room, c);
      } else if (payload.kind === 'action') {
        c.turnEconomy.actions = Math.max(0, Math.min(5, c.turnEconomy.actions + d));
      } else if (payload.kind === 'bonus') {
        c.turnEconomy.bonusActions = Math.max(0, Math.min(5, c.turnEconomy.bonusActions + d));
      } else if (payload.kind === 'reaction') {
        c.turnEconomy.reactions = Math.max(0, Math.min(3, c.turnEconomy.reactions + d));
      } else if (payload.kind === 'movement') {
        c.turnEconomy.movementRemaining = Math.max(
          0,
          Math.min(c.turnEconomy.maxMovement * 3, c.turnEconomy.movementRemaining + d)
        );
      }

      broadcastCombat(io, room);
    }
  );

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

  // DM 1-click: Pull all online PL members (not yet in initiative) into Combat & roll Initiative!
  socket.on(
    'combat:add-all-online-pcs',
    (
      payload?: { clientId?: string },
      ack?: (res: { ok: boolean; addedCount?: number; combatantId?: string }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const candidates = Object.values(room.members).filter((m) => {
        if (m.role !== 'PL' || !m.online) return false;
        if (payload?.clientId && m.clientId !== payload.clientId) return false;
        return !room.combat.combatants.some((c) => c.type === 'pc' && c.ownerClientId === m.clientId);
      });

      if (candidates.length === 0) {
        const existing = payload?.clientId
          ? room.combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === payload.clientId)
          : undefined;
        ack?.({ ok: true, addedCount: 0, combatantId: existing?.id });
        return;
      }

      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;
      let lastId: string | undefined;

      for (const m of candidates) {
        const sum = m.characterSummary;
        const name = sum?.name || m.nickname;
        const initBonus = sum?.initBonus ?? 0;
        const roll = rollDiceExpression(`1d20${initBonus >= 0 ? `+${initBonus}` : initBonus}`);
        const maxHp = sum?.maxHp ?? 10;
        const hp = sum?.hp ?? maxHp;
        const speed = sum?.speed ?? 30;
        const c: Combatant = {
          id: `cmb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          type: 'pc',
          ownerClientId: m.clientId,
          initiative: roll.total,
          initBonus,
          hp,
          maxHp,
          tempHp: sum?.tempHp ?? 0,
          ac: sum?.ac ?? 12,
          tempAcBonus: sum?.tempAcBonus ?? 0,
          hasEvasion: sum?.hasEvasion ?? false,
          meleeReachFt: sum?.meleeReachFt ?? 5,
          resistances: sum?.resistances,
          immunities: sum?.immunities,
          vulnerabilities: sum?.vulnerabilities,
          healthTier: computeHealthTier(hp, maxHp),
          conditions: (sum?.conditions as ConditionTag[] | undefined) || [],
          isHidden: false,
          turnEconomy: createDefaultTurnEconomy(speed),
        };
        lastId = c.id;
        room.combat.combatants.push(c);
        appendLog(io, room, {
          id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: 'public',
          senderName: name,
          senderRole: 'PL',
          title: '先攻检定（DM 拉入战斗）',
          roll,
        });
      }

      room.combat.activeTurnIndex = sortCombatantsDesc(room.combat.combatants, activeId);
      broadcastCombat(io, room);
      ack?.({ ok: true, addedCount: candidates.length, combatantId: lastId });
    }
  );

  // Sync per-turn combat flags (Multiattack remaining, Bonus Action Leveled Spell flag, Shield temp AC, Disengaged)
  socket.on(
    'combat:set-turn-flags',
    (payload: {
      combatantId: string;
      multiattackRemaining?: number;
      bonusLeveledSpellCast?: boolean;
      tempAcBonus?: number;
      disengaged?: boolean;
    }) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.combatantId) return;
      const { room, session } = ctx;
      const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
      if (!c) return;
      if (session.role !== 'DM' && c.ownerClientId !== session.clientId) return;

      if (payload.multiattackRemaining !== undefined) {
        c.multiattackRemaining = Math.max(0, payload.multiattackRemaining);
      }
      if (payload.bonusLeveledSpellCast !== undefined) {
        c.bonusLeveledSpellCast = payload.bonusLeveledSpellCast;
      }
      if (payload.tempAcBonus !== undefined) {
        c.tempAcBonus = payload.tempAcBonus;
      }
      if (payload.disengaged !== undefined) {
        c.disengaged = payload.disengaged;
      }
      broadcastCombat(io, room);
    }
  );

  // Stand up from Prone (PHB: costs half of max movement speed)
  socket.on('combat:stand-up-prone', (payload: { combatantId: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.combatantId) return;
    const { room, session } = ctx;
    const c = room.combat.combatants.find((x) => x.id === payload.combatantId);
    if (!c) return;
    if (session.role !== 'DM' && c.ownerClientId !== session.clientId) return;
    if (!c.conditions.includes('倒地')) return;

    if (!c.turnEconomy) {
      c.turnEconomy = createDefaultTurnEconomy(c.statBlock?.speed || 30);
    }
    const cost = Math.ceil(c.turnEconomy.maxMovement / 2);
    if (c.turnEconomy.movementRemaining < cost) {
      socket.emit('error:toast', {
        message: `起身需要消耗 ${cost} 尺移动力（一半移速），当前仅剩 ${c.turnEconomy.movementRemaining} 尺`,
      });
      return;
    }

    c.turnEconomy.movementRemaining = Math.max(0, c.turnEconomy.movementRemaining - cost);
    c.conditions = c.conditions.filter((t) => t !== '倒地');
    broadcastCombat(io, room);

    if (c.type === 'pc' && c.ownerClientId) {
      const member = room.members[c.ownerClientId];
      if (member?.characterSummary) {
        member.characterSummary.conditions = c.conditions;
      }
      if (member?.socketId) {
        io.to(member.socketId).emit('character:condition-delta', {
          add: [],
          remove: ['倒地'],
          conditions: c.conditions,
        });
      }
    }

    appendLog(io, room, {
      id: `stand-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: c.isHidden ? 'dm' : 'public',
      senderName: '战斗动作',
      senderRole: session.role,
      content: `🧍【${c.name}】消耗 ${cost} 尺移动力从【倒地】状态起身！`,
    });
  });

  // Grant Bardic Inspiration die (1d6/8/10/12) to an ally within 60ft (excluding self)
  socket.on(
    'combat:grant-bardic-inspiration',
    (
      payload: { targetCombatantId: string; die: number; fromName?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false, error: '请先锁定 1 名 60 尺内的盟友' });
        return;
      }
      const { room, session } = ctx;
      const target = room.combat.combatants.find((x) => x.id === payload.targetCombatantId);
      if (!target) {
        ack?.({ ok: false, error: '未找到目标单位' });
        return;
      }
      const actor = room.combat.combatants.find(
        (x) => x.type === 'pc' && x.ownerClientId === session.clientId
      );
      if (actor) {
        if (actor.id === target.id) {
          ack?.({ ok: false, error: '诗人激励仅可赋予除自身以外的盟友' });
          return;
        }
        if (!isTargetAllyOf(actor, target)) {
          ack?.({ ok: false, error: `诗人激励仅可赋予盟友，不能对敌对单位【${target.name}】使用` });
          return;
        }
        const aTok = findTokenForCombatant(actor, room.battleMap.tokens);
        const tTok = findTokenForCombatant(target, room.battleMap.tokens);
        if (aTok && tTok) {
          const dist = calcTokenDistanceFt(aTok, tTok, room.battleMap.gridSize);
          if (dist > 60) {
            ack?.({ ok: false, error: `目标【${target.name}】距离 ${dist} 尺，超出诗人激励 60 尺范围` });
            return;
          }
        }
      } else if (session.role !== 'DM' && target.type === 'monster') {
        ack?.({ ok: false, error: `诗人激励仅可赋予盟友，不能对敌对单位【${target.name}】使用` });
        return;
      }

      const die = Math.max(6, Math.min(12, payload.die || 6));
      target.bardicInspirationDie = die;
      broadcastCombat(io, room);

      if (target.type === 'pc' && target.ownerClientId) {
        const member = room.members[target.ownerClientId];
        if (member?.socketId) {
          io.to(member.socketId).emit('character:bardic-inspiration', {
            die,
            fromName: payload.fromName || session.nickname,
          });
        }
      }

      appendLog(io, room, {
        id: `bi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: payload.fromName || session.nickname,
        senderRole: session.role,
        content: `🎵【${payload.fromName || session.nickname}】向盟友【${target.name}】赋予了一枚诗人激励骰（1d${die}），对方可在 10 分钟内任一次攻击、属性检定或豁免中叠加使用！`,
      });
      ack?.({ ok: true });
    }
  );

  // Consume Bardic Inspiration die on self
  socket.on('combat:consume-bardic-inspiration', () => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const me = room.combat.combatants.find(
      (x) => x.type === 'pc' && x.ownerClientId === session.clientId
    );
    if (me && me.bardicInspirationDie) {
      me.bardicInspirationDie = undefined;
      broadcastCombat(io, room);
    }
  });

  // DM 1-click Clear Dead Monsters (0 HP) from initiative & optionally Battle Map tokens
  socket.on('combat:clear-dead-monsters', (payload?: { removeTokens?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    const deadMonsters = room.combat.combatants.filter(
      (c) => c.type === 'monster' && (c.hp ?? 0) <= 0
    );
    if (deadMonsters.length === 0) return;

    const activeId =
      room.combat.activeTurnIndex >= 0
        ? room.combat.combatants[room.combat.activeTurnIndex]?.id
        : undefined;
    const deadIds = new Set(deadMonsters.map((m) => m.id));
    const deadTokens = new Set<string>();
    if (payload?.removeTokens !== false) {
      for (const m of deadMonsters) {
        const tok = findTokenForCombatant(m, room.battleMap.tokens);
        if (tok && tok.kind === 'Monster') deadTokens.add(tok.id);
      }
    }

    room.combat.combatants = room.combat.combatants.filter((c) => !deadIds.has(c.id));
    if (room.combat.combatants.length === 0) {
      room.combat.activeTurnIndex = -1;
    } else if (activeId) {
      const nextIdx = room.combat.combatants.findIndex((c) => c.id === activeId);
      room.combat.activeTurnIndex = nextIdx >= 0 ? nextIdx : 0;
    }

    if (deadTokens.size > 0) {
      room.battleMap.tokens = room.battleMap.tokens.filter((t) => !deadTokens.has(t.id));
      broadcastMap(io, room);
    }

    broadcastCombat(io, room);
    appendLog(io, room, {
      id: `clear-dead-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '战斗追踪器',
      senderRole: 'DM',
      content: `🧹 已清理 ${deadMonsters.length} 具阵亡怪物尸体。`,
    });
  });

  // DM 1-click End Combat (exits combat mode cleanly, clears initiative while preserving map & PCs)
  socket.on('combat:end-combat', (payload?: { removeDeadTokens?: boolean }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    if (payload?.removeDeadTokens) {
      const deadMonsters = room.combat.combatants.filter(
        (c) => c.type === 'monster' && (c.hp ?? 0) <= 0
      );
      const deadTokIds = new Set<string>();
      for (const m of deadMonsters) {
        const tok = findTokenForCombatant(m, room.battleMap.tokens);
        if (tok && tok.kind === 'Monster') deadTokIds.add(tok.id);
      }
      if (deadTokIds.size > 0) {
        room.battleMap.tokens = room.battleMap.tokens.filter((t) => !deadTokIds.has(t.id));
        broadcastMap(io, room);
      }
    }

    room.combat.round = 1;
    room.combat.activeTurnIndex = -1;
    room.combat.combatants = [];
    io.to(allChannel(room.roomCode)).emit('combat:oa-window', { window: null });
    broadcastCombat(io, room);
    appendLog(io, room, {
      id: `end-cmb-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: '战斗追踪器',
      senderRole: 'DM',
      content: '🏁 战斗已结束！现在恢复自由探索模式。',
    });
  });
}
