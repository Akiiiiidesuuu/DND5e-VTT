import type { Server, Socket } from 'socket.io';
import {
  calcFallDamage5e,
  calcTokenDistanceFt,
  evaluateGroupCheck5e,
  findTokenForCombatant,
  formatGameClock5e,
  INCAPACITATING_CONDITIONS,
  rollDiceExpression,
  SKILL_LIST,
  type AbilityKey,
  type AmbientAudioPresetId,
  type AmbientLightLevel,
  type CheckRequestPayload,
  type ConditionTag,
  type GroupCheckState,
  type LairActionConfig,
  type MapDrawingStroke,
  type MapLightSource,
  type ReactionSpellWindow,
  type SkillKey,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
  broadcastMapPatch,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  requireDm,
  syncMemberFromCombatant,
} from './helpers.js';
import { roomManager } from '../store/roomManager.js';
import { applyHpDeltaToCombatant } from '../utils/combatResolution.js';

export function registerTier3Handlers(io: Server, socket: Socket): void {
  // =========================================================================
  // 1. Fog of War (DM reveals/hides grid cells; sanitizer hides enemies in unrevealed fog)
  // =========================================================================
  socket.on(
    'map:update-fog',
    (
      payload: {
        enabled?: boolean;
        revealCells?: string[];
        hideCells?: string[];
        setCells?: string[];
        revealAll?: boolean;
        hideAll?: boolean;
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.battleMap.fog) {
        room.battleMap.fog = { enabled: false, revealedCells: [] };
      }
      const fog = room.battleMap.fog;
      if (typeof payload.enabled === 'boolean') {
        fog.enabled = payload.enabled;
      }
      if (Array.isArray(payload.setCells)) {
        fog.revealedCells = Array.from(
          new Set(payload.setCells.filter((c): c is string => typeof c === 'string'))
        );
      } else if (payload.hideAll) {
        fog.revealedCells = [];
      } else if (payload.revealAll) {
        const g = Math.max(16, room.battleMap.gridSize || 64);
        const cols = Math.ceil(1600 / g);
        const rows = Math.ceil(1040 / g);
        const all: string[] = [];
        for (let x = 0; x < cols; x++) {
          for (let y = 0; y < rows; y++) {
            all.push(`${x},${y}`);
          }
        }
        fog.revealedCells = all;
      } else {
        const set = new Set(fog.revealedCells);
        for (const c of payload.revealCells || []) set.add(c);
        for (const c of payload.hideCells || []) set.delete(c);
        fog.revealedCells = Array.from(set);
      }
      broadcastMapPatch(io, room, { includeTokens: true });
      broadcastCombat(io, room);
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 2. Painted Difficult Terrain Layer (auto 2x movement cost in mapHandlers)
  // =========================================================================
  socket.on(
    'map:update-terrain',
    (
      payload: { addCells?: string[]; removeCells?: string[]; clearAll?: boolean },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (payload.clearAll) {
        room.battleMap.difficultTerrainCells = [];
      } else {
        const set = new Set(room.battleMap.difficultTerrainCells || []);
        for (const c of payload.addCells || []) set.add(c);
        for (const c of payload.removeCells || []) set.delete(c);
        room.battleMap.difficultTerrainCells = Array.from(set);
      }
      broadcastMapPatch(io, room);
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 3. Freehand Tactical Drawing Layer (DM & PL)
  // =========================================================================
  socket.on(
    'map:add-drawing',
    (
      payload: { color: string; width: number; points: Array<{ x: number; y: number }> },
      ack?: (res: { ok: boolean; id?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !Array.isArray(payload?.points) || payload.points.length < 2) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      if (!room.battleMap.drawings) room.battleMap.drawings = [];
      const stroke: MapDrawingStroke = {
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        authorId: session.clientId,
        authorName: session.nickname,
        color: payload.color || '#f59e0b',
        width: Math.max(1, Math.min(12, payload.width || 3)),
        points: payload.points.slice(0, 300).map((p) => ({
          x: Math.round(p.x),
          y: Math.round(p.y),
        })),
      };
      room.battleMap.drawings.push(stroke);
      if (room.battleMap.drawings.length > 80) {
        room.battleMap.drawings = room.battleMap.drawings.slice(-80);
      }
      broadcastMapPatch(io, room);
      ack?.({ ok: true, id: stroke.id });
    }
  );

  socket.on('map:undo-drawing', () => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const list = room.battleMap.drawings || [];
    if (list.length === 0) return;
    if (session.role === 'DM') {
      list.pop();
    } else {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].authorId === session.clientId) {
          list.splice(i, 1);
          break;
        }
      }
    }
    broadcastMapPatch(io, room);
  });

  socket.on('map:clear-drawings', () => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;
    room.battleMap.drawings = [];
    broadcastMapPatch(io, room);
  });

  // =========================================================================
  // 4. Map Ambient Lighting & Dynamic Light Sources (Torch, Light Cantrip, Lantern)
  // =========================================================================
  socket.on(
    'map:update-lighting',
    (
      payload: {
        ambient?: AmbientLightLevel;
        addSource?: Omit<MapLightSource, 'id'> & { durationMinutes?: number };
        removeSourceId?: string;
        clearSources?: boolean;
      },
      ack?: (res: { ok: boolean; sourceId?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      if (payload.ambient !== undefined && session.role !== 'DM') {
        ack?.({ ok: false });
        return;
      }
      if (!room.battleMap.lighting) {
        room.battleMap.lighting = { ambient: 'bright', sources: [] };
      }
      const lighting = room.battleMap.lighting;
      if (payload.ambient) {
        lighting.ambient = payload.ambient;
      }
      let addedId: string | undefined;
      if (payload.clearSources && session.role === 'DM') {
        lighting.sources = [];
      }
      if (payload.removeSourceId) {
        const targetSrc = lighting.sources.find((s) => s.id === payload.removeSourceId);
        const canRemove =
          session.role === 'DM' ||
          Boolean(
            targetSrc?.attachedTokenId &&
              room.battleMap.tokens.some(
                (t) => t.id === targetSrc.attachedTokenId && t.ownerClientId === session.clientId
              )
          );
        if (canRemove) {
          lighting.sources = lighting.sources.filter((s) => s.id !== payload.removeSourceId);
        } else {
          socket.emit('error:toast', { message: '无权熄灭他人的光源' });
          ack?.({ ok: false });
          return;
        }
      }
      if (payload.addSource) {
        if (lighting.sources.length >= 30 && session.role !== 'DM') {
          socket.emit('error:toast', { message: '当前地图光源数量已达上限' });
          ack?.({ ok: false });
          return;
        }
        const nowMin = room.gameClock?.totalMinutes ?? 480;
        const { durationMinutes, ...rest } = payload.addSource;
        const src: MapLightSource = {
          ...rest,
          id: `lgt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          expiresAtGameMin:
            typeof durationMinutes === 'number' && durationMinutes > 0
              ? nowMin + durationMinutes
              : rest.expiresAtGameMin,
        };
        lighting.sources.push(src);
        addedId = src.id;
        appendLog(io, room, {
          id: `lgt-log-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'public',
          senderName: session.nickname,
          senderRole: session.role,
          content: `🔦 点亮光源【${src.name}】（明亮 ${src.brightRadiusFt} 尺 / 微光 +${src.dimRadiusFt} 尺${
            durationMinutes ? ` · 持续 ${durationMinutes} 分钟` : ''
          }）！`,
        });
      }
      broadcastMapPatch(io, room);
      ack?.({ ok: true, sourceId: addedId });
    }
  );

  // =========================================================================
  // 5. Token Elevation (Flight) & Automatic 5e Falling Damage (PHB p.183)
  // =========================================================================
  socket.on(
    'token:set-elevation',
    (
      payload: {
        tokenId: string;
        elevationFt: number;
        dropFall?: boolean;
        hasFeatherFall?: boolean;
      },
      ack?: (res: { ok: boolean; fallDamage?: number }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.tokenId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const token = room.battleMap.tokens.find((t) => t.id === payload.tokenId);
      if (!token) {
        ack?.({ ok: false });
        return;
      }
      if (session.role !== 'DM' && token.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      const prevElev = token.elevationFt || 0;
      const nextElev = Math.max(0, Math.min(500, Math.round(payload.elevationFt || 0)));
      token.elevationFt = nextElev;

      let appliedFallDmg = 0;
      if (payload.dropFall && prevElev > nextElev) {
        const fallFt = prevElev - nextElev;
        const cmb = room.combat.combatants.find(
          (c) =>
            (token.ownerClientId && c.ownerClientId === token.ownerClientId && token.kind === 'PC') ||
            (token.entityId && c.entityId === token.entityId) ||
            c.name === token.name
        );
        let monkSlowFallLevel = 0;
        if (cmb?.type === 'pc' && cmb.ownerClientId) {
          const sheet = room.members[cmb.ownerClientId]?.characterSheet;
          if (sheet && /武僧|monk/i.test(sheet.className || '') && sheet.level >= 4) {
            monkSlowFallLevel = sheet.level;
          }
        }
        const calc = calcFallDamage5e({
          fallFt,
          hasFeatherFall: payload.hasFeatherFall,
          monkSlowFallLevel,
        });
        if (calc.diceCount > 0) {
          const roll = rollDiceExpression(calc.damageExpr);
          const afterSlowFall = Math.max(0, roll.total - calc.flatReduction);
          appliedFallDmg = afterSlowFall;
          appendLog(io, room, {
            id: `fall-roll-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'roll',
            visibility: token.isHidden ? 'dm' : 'public',
            senderName: token.name,
            senderRole: session.role,
            title: `坠落伤害（${fallFt} 尺）`,
            roll,
            meta: { damageType: '钝击' },
          });
          if (cmb && afterSlowFall > 0) {
            // V26.1: Falling damage is NOT weapon damage (Heavy Armor Master does not reduce falling damage!)
            applyHpDeltaToCombatant(io, room, cmb, -afterSlowFall, `坠落 ${fallFt} 尺`, {
              damageType: '钝击',
              isWeaponDamage: false,
            });
            if (calc.landsProneIfDamaged && !cmb.conditions.includes('倒地')) {
              cmb.conditions = [...cmb.conditions, '倒地'];
              syncMemberFromCombatant(io, room, cmb);
              broadcastCombat(io, room);
            }
            // V26.1: Trigger Feather Fall reaction window for any conscious non-surprised PC within 60ft who knows Feather Fall!
            for (const ally of room.combat.combatants) {
              if (ally.type !== 'pc' || !ally.ownerClientId) continue;
              if ((ally.hp ?? 0) <= 0 || ally.surprised || ally.conditions.includes('受惊') || ally.slowedActive) continue;
              if (ally.conditions.some((t) => INCAPACITATING_CONDITIONS.includes(t))) continue;
              if ((ally.turnEconomy?.reactions ?? 1) <= 0) continue;
              const allyMember = room.members[ally.ownerClientId];
              if (!allyMember?.socketId || !allyMember.characterSheet) continue;
              const knowsFf = (allyMember.characterSheet.knownSpells || []).some(
                (sp) => sp.id === 'sp-feather-fall' || /羽落术/.test(sp.name)
              );
              if (!knowsFf) continue;
              const allyTok = findTokenForCombatant(ally, room.battleMap.tokens);
              if (allyTok && calcTokenDistanceFt(allyTok, token, room.battleMap.gridSize) > 60) continue;
              const ffWin: ReactionSpellWindow = {
                id: `rx-ff-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                triggerKind: 'damage_taken',
                targetClientId: ally.ownerClientId,
                targetCombatantId: ally.id,
                attackerCombatantId: cmb.id,
                attackerName: token.name,
                damageAmount: afterSlowFall,
                damageType: '坠落钝击',
                eligibleSpells: ['feather_fall'],
                createdAt: Date.now(),
              };
              io.to(allyMember.socketId).emit('combat:reaction-window', { window: ffWin });
            }
          }
          appendLog(io, room, {
            id: `fall-sys-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: token.isHidden ? 'dm' : 'public',
            senderName: '坠落结算',
            senderRole: 'DM',
            content: `💥【${token.name}】从 ${prevElev} 尺高空坠落至 ${nextElev} 尺：${calc.note} → 实受 ${afterSlowFall} 点钝击伤害${
              afterSlowFall > 0 && calc.landsProneIfDamaged ? '并陷入【倒地】' : ''
            }！`,
          });
        } else {
          appendLog(io, room, {
            id: `fall-safe-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: token.isHidden ? 'dm' : 'public',
            senderName: '坠落结算',
            senderRole: 'DM',
            content: `🪶【${token.name}】降落至 ${nextElev} 尺：${calc.note}。`,
          });
        }
      }

      broadcastMap(io, room);
      ack?.({ ok: true, fallDamage: appliedFallDmg });
    }
  );

  // =========================================================================
  // 6. Boss Lair Action Configuration (Initiative 20 losing ties)
  // =========================================================================
  socket.on(
    'combat:set-lair-action',
    (payload: { lairAction: LairActionConfig }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.lairAction) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.combat.lairAction = {
        enabled: Boolean(payload.lairAction.enabled),
        name: payload.lairAction.name?.trim() || '巢穴动作',
        description: payload.lairAction.description?.trim() || '',
        lastTriggeredRound: room.combat.lairAction?.lastTriggeredRound,
        saveAbility: payload.lairAction.saveAbility,
        saveDc:
          payload.lairAction.saveDc !== undefined
            ? Math.max(5, Math.min(30, Math.round(payload.lairAction.saveDc)))
            : undefined,
        damageExpr: payload.lairAction.damageExpr?.trim() || undefined,
        damageType: payload.lairAction.damageType?.trim() || undefined,
        saveHalfOnSuccess: payload.lairAction.saveHalfOnSuccess !== false,
        applyConditionOnFail: payload.lairAction.applyConditionOnFail,
      };
      broadcastCombat(io, room);
      if (room.combat.lairAction.enabled) {
        appendLog(io, room, {
          id: `lair-cfg-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'system',
          visibility: 'dm',
          senderName: '巢穴动作',
          senderRole: 'DM',
          content: `🌋 已启用【${room.combat.lairAction.name}】（每轮先攻 20 触发）。`,
        });
      }
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 7. Monster Swallow & Regurgitate Mechanics (5e MM Purple Worm / Behir / Froghemoth)
  // =========================================================================
  socket.on(
    'combat:swallow-target',
    (
      payload: {
        swallowerCombatantId: string;
        targetCombatantId: string;
        acidDamageExpr?: string;
        acidDamageType?: string;
        escapeDamageThreshold?: number;
        conSaveDc?: number;
      },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.swallowerCombatantId || !payload?.targetCombatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const swallower = room.combat.combatants.find((c) => c.id === payload.swallowerCombatantId);
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!swallower || !target || swallower.id === target.id) {
        ack?.({ ok: false });
        return;
      }
      target.swallowedBy = {
        combatantId: swallower.id,
        name: swallower.name,
        acidDamageExpr: payload.acidDamageExpr?.trim() || '3d6',
        acidDamageType: payload.acidDamageType?.trim() || '强酸',
        escapeDamageThreshold: Math.max(1, payload.escapeDamageThreshold || 20),
        conSaveDc: Math.max(5, payload.conSaveDc || 15),
        damageDealtThisTurn: 0,
      };
      const conds = new Set<ConditionTag>(target.conditions);
      conds.add('失明');
      conds.add('束缚');
      target.conditions = Array.from(conds);
      target.cover = 'total';
      syncMemberFromCombatant(io, room, target);
      broadcastCombat(io, room);
      if (target.type === 'pc' && target.ownerClientId) {
        const m = room.members[target.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:condition-delta', {
            add: ['失明', '束缚'],
            remove: [],
            conditions: target.conditions,
          });
        }
      }
      appendLog(io, room, {
        id: `swallow-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: swallower.name,
        senderRole: 'DM',
        content: `🐊【${swallower.name}】将【${target.name}】一口吞入腹中！目标陷入【失明】【束缚】并相对外部享有【全身掩体】，每逢【${swallower.name}】回合开始将承受 ${target.swallowedBy.acidDamageExpr} ${target.swallowedBy.acidDamageType}伤害（单回合体内造成 ≥${target.swallowedBy.escapeDamageThreshold} 点伤害可迫使其过 DC ${target.swallowedBy.conSaveDc} 体质豁免吐出）！`,
      });
      ack?.({ ok: true });
    }
  );

  socket.on(
    'combat:regurgitate-target',
    (payload: { targetCombatantId: string; reason?: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.targetCombatantId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const target = room.combat.combatants.find((c) => c.id === payload.targetCombatantId);
      if (!target || !target.swallowedBy) {
        ack?.({ ok: false });
        return;
      }
      const swName = target.swallowedBy.name;
      target.swallowedBy = undefined;
      target.conditions = target.conditions.filter((c) => c !== '失明' && c !== '束缚');
      if (!target.conditions.includes('倒地')) target.conditions.push('倒地');
      target.cover = 'none';
      syncMemberFromCombatant(io, room, target);
      broadcastCombat(io, room);
      if (target.type === 'pc' && target.ownerClientId) {
        const m = room.members[target.ownerClientId];
        if (m?.socketId) {
          io.to(m.socketId).emit('character:condition-delta', {
            add: ['倒地'],
            remove: ['失明', '束缚'],
            conditions: target.conditions,
          });
        }
      }
      appendLog(io, room, {
        id: `regurg-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '吐出脱离',
        senderRole: 'DM',
        content: `🤮【${swName}】${payload.reason ? `（${payload.reason}）` : ''}将【${target.name}】吐出体外！【失明】【束缚】解除，目标跌落【倒地】！`,
      });
      ack?.({ ok: true });
    }
  );

  // =========================================================================
  // 8. Group Check (PHB p.175, >=50% pass) & Contested Social/Exploration Check
  // =========================================================================
  socket.on(
    'check:start-group-check',
    (
      payload: {
        title: string;
        checkKind: 'skill' | 'save' | 'ability';
        skillKey?: SkillKey;
        abilityKey?: AbilityKey;
        dc: number;
        hideDc?: boolean;
      },
      ack?: (res: { ok: boolean; groupCheck?: GroupCheckState }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.title) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const onlinePls = Object.values(room.members).filter((m) => m.role === 'PL' && m.online);
      const targetIds = onlinePls.map((m) => m.clientId);
      const gc: GroupCheckState = {
        id: `gc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: payload.title,
        checkKind: payload.checkKind,
        skillKey: payload.skillKey,
        abilityKey: payload.abilityKey,
        dc: Math.max(1, Math.floor(payload.dc || 12)),
        hideDc: Boolean(payload.hideDc),
        createdAt: Date.now(),
        createdBy: session.nickname,
        targetClientIds: targetIds,
        results: {},
        resolved: false,
      };
      room.activeGroupCheck = gc;
      io.to(dmChannel(room.roomCode)).emit('room:group-check-updated', { groupCheck: gc });
      io.to(plChannel(room.roomCode)).emit('room:group-check-updated', {
        groupCheck: gc.hideDc ? { ...gc, dc: 0 } : gc,
      });

      const req: CheckRequestPayload = {
        id: `chk-gc-${Date.now()}`,
        createdAt: Date.now(),
        requestedBy: session.nickname,
        targetClientIds: 'all',
        checkKind: payload.checkKind,
        skillKey: payload.skillKey,
        abilityKey: payload.abilityKey,
        label: `【群体检定】${payload.title}`,
        dc: gc.hideDc ? undefined : gc.dc,
        hideDc: gc.hideDc,
        reason: `全队半数及以上（≥${Math.ceil(Math.max(1, targetIds.length) / 2)}/${Math.max(1, targetIds.length)}）通过即全队成功！`,
        groupCheckId: gc.id,
      };
      for (const m of onlinePls) {
        if (m.socketId) {
          io.to(m.socketId).emit('check:requested', req);
        }
      }
      appendLog(io, room, {
        id: `gc-start-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: session.nickname,
        senderRole: 'DM',
        content: `👥 DM 发起全队群体检定：【${gc.title}】${gc.hideDc ? '（暗 DC）' : `（DC ${gc.dc}）`}，需至少 ${Math.ceil(Math.max(1, targetIds.length) / 2)} 名冒险者通过！`,
      });
      ack?.({ ok: true, groupCheck: gc });
    }
  );

  socket.on('check:clear-group-check', () => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;
    room.activeGroupCheck = null;
    roomManager.markDirty(room.roomCode);
    io.to(allChannel(room.roomCode)).emit('room:group-check-updated', { groupCheck: null });
  });

  socket.on(
    'check:contested',
    (
      payload: {
        actorName: string;
        actorSkillLabel: string;
        actorBonus: number;
        opponentName: string;
        opponentSkillLabel: string;
        opponentBonus: number;
        isSecret?: boolean;
      },
      ack?: (res: { ok: boolean; actorTotal?: number; opponentTotal?: number; winner?: 'actor' | 'opponent' | 'tie' }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const aB = Math.floor(payload.actorBonus || 0);
      const oB = Math.floor(payload.opponentBonus || 0);
      const aRoll = rollDiceExpression(`1d20${aB >= 0 ? `+${aB}` : aB}`);
      const oRoll = rollDiceExpression(`1d20${oB >= 0 ? `+${oB}` : oB}`);
      const winner: 'actor' | 'opponent' | 'tie' =
        aRoll.total > oRoll.total ? 'actor' : oRoll.total > aRoll.total ? 'opponent' : 'tie';
      const vis = payload.isSecret ? 'dm' : 'public';

      appendLog(io, room, {
        id: `ct-a-${Date.now()}-1`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: vis,
        senderName: payload.actorName,
        senderRole: session.role,
        title: `对抗检定 · ${payload.actorSkillLabel}`,
        roll: aRoll,
      });
      appendLog(io, room, {
        id: `ct-o-${Date.now()}-2`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: vis,
        senderName: payload.opponentName,
        senderRole: 'DM',
        title: `对抗检定 · ${payload.opponentSkillLabel}`,
        roll: oRoll,
      });
      appendLog(io, room, {
        id: `ct-res-${Date.now()}-3`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: vis,
        senderName: '对抗结算',
        senderRole: 'DM',
        content:
          winner === 'tie'
            ? `⚖️【${payload.actorName}】(${aRoll.total}) vs【${payload.opponentName}】(${oRoll.total}) 打成平手（按 5e 规则维持现状）！`
            : winner === 'actor'
              ? `🏆【${payload.actorName}】(${payload.actorSkillLabel} ${aRoll.total}) 胜过【${payload.opponentName}】(${payload.opponentSkillLabel} ${oRoll.total})！`
              : `🛡️【${payload.opponentName}】(${payload.opponentSkillLabel} ${oRoll.total}) 识破/压制了【${payload.actorName}】(${payload.actorSkillLabel} ${aRoll.total})！`,
      });
      ack?.({ ok: true, actorTotal: aRoll.total, opponentTotal: oRoll.total, winner });
    }
  );

  // =========================================================================
  // 9. In-Game Clock (+1m / +10m / +1h / +8h) + Auto Torch/Light Expiration
  // =========================================================================
  socket.on(
    'room:advance-clock',
    (
      payload: { deltaMinutes: number; markLongRest?: boolean },
      ack?: (res: { ok: boolean; totalMinutes?: number; expiredLights?: string[] }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      if (!room.gameClock) {
        room.gameClock = { totalMinutes: 480 };
      }
      const delta = Math.floor(payload.deltaMinutes || 0);
      room.gameClock.totalMinutes = Math.max(0, room.gameClock.totalMinutes + delta);
      if (payload.markLongRest) {
        room.gameClock.lastLongRestMinute = room.gameClock.totalMinutes;
      }

      // Auto-expire timed light sources (Torches 60m, Light cantrip 60m, Lanterns 360m)
      const expiredLights: string[] = [];
      if (room.battleMap.lighting?.sources?.length) {
        const curMin = room.gameClock.totalMinutes;
        const kept: MapLightSource[] = [];
        for (const s of room.battleMap.lighting.sources) {
          if (typeof s.expiresAtGameMin === 'number' && curMin >= s.expiresAtGameMin) {
            expiredLights.push(s.name);
          } else {
            kept.push(s);
          }
        }
        if (expiredLights.length > 0) {
          room.battleMap.lighting.sources = kept;
          broadcastMap(io, room);
        }
      }

      const info = formatGameClock5e(room.gameClock);
      io.to(allChannel(room.roomCode)).emit('room:clock-updated', { gameClock: room.gameClock });
      appendLog(io, room, {
        id: `clk-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '冒险时钟',
        senderRole: 'DM',
        content: `⏳ 时间流逝 ${delta >= 0 ? `+${delta}` : delta} 分钟 → 当前【${info.formatted} · ${info.timeOfDayLabel}】${
          expiredLights.length > 0 ? `；🔥 光源燃尽熄灭：【${expiredLights.join('、')}】` : ''
        }。`,
      });
      ack?.({ ok: true, totalMinutes: room.gameClock.totalMinutes, expiredLights });
    }
  );

  // =========================================================================
  // 10. Encounter XP & Loot Distribution to All Online PLs
  // =========================================================================
  socket.on(
    'room:distribute-loot',
    (
      payload: { totalXp?: number; totalGp?: number; totalSp?: number; totalCp?: number; note?: string },
      ack?: (res: { ok: boolean; recipients?: number; xpEach?: number; gpEach?: number }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      const onlinePls = Object.values(room.members).filter((m) => m.role === 'PL' && m.online);
      const n = Math.max(1, onlinePls.length);
      const xpEach = Math.floor((payload.totalXp || 0) / n);
      const gpEach = Math.floor((payload.totalGp || 0) / n);
      const spEach = Math.floor((payload.totalSp || 0) / n);
      const cpEach = Math.floor((payload.totalCp || 0) / n);

      for (const m of onlinePls) {
        if (m.socketId) {
          io.to(m.socketId).emit('character:loot-received', {
            xp: xpEach,
            gp: gpEach,
            sp: spEach,
            cp: cpEach,
            note: payload.note || '遭遇战利品分配',
          });
        }
      }
      const parts = [
        xpEach > 0 ? `${xpEach} XP` : '',
        gpEach > 0 ? `${gpEach} GP` : '',
        spEach > 0 ? `${spEach} SP` : '',
        cpEach > 0 ? `${cpEach} CP` : '',
      ].filter(Boolean);

      appendLog(io, room, {
        id: `loot-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: '战利品与经验',
        senderRole: 'DM',
        content: `💰 DM 向 ${onlinePls.length} 名在线冒险者平分了奖励（${payload.note || '遭遇结算'}）：每人获得 ${parts.join(' + ') || '荣誉嘉奖'}！`,
      });
      ack?.({ ok: true, recipients: onlinePls.length, xpEach, gpEach });
    }
  );

  // =========================================================================
  // 11. Shared Procedural Ambient BGM Sync
  // =========================================================================
  socket.on(
    'room:update-audio',
    (
      payload: { presetId: AmbientAudioPresetId; playing: boolean; volume?: number },
      ack?: (res: { ok: boolean }) => void
    ) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.presetId) {
        ack?.({ ok: false });
        return;
      }
      const { room } = ctx;
      room.ambientAudio = {
        presetId: payload.presetId,
        playing: Boolean(payload.playing && payload.presetId !== 'none'),
        volume: Math.max(0, Math.min(1, payload.volume ?? room.ambientAudio?.volume ?? 0.35)),
      };
      roomManager.markDirty(room.roomCode);
      io.to(allChannel(room.roomCode)).emit('room:audio-updated', {
        ambientAudio: room.ambientAudio,
      });
      ack?.({ ok: true });
    }
  );

  // Suppress unused import lint on SKILL_LIST if needed
  void SKILL_LIST;
  void findTokenForCombatant;
  void evaluateGroupCheck5e;
  void dmChannel;
}
