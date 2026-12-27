import type { Server, Socket } from 'socket.io';
import {
  buildStatBlockFromEntity,
  computeHealthTier,
  createDefaultTurnEconomy,
  inferMonsterMeleeReachFt,
  initMonsterSpellSlots,
  rollDiceExpression,
  type CheckRequestPayload,
  type Combatant,
  type MapToken,
  type ModulePackage,
  type PublishedHandout,
  type SceneStatus,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
  dmChannel,
  requireDm,
} from './helpers.js';

export function registerModuleHandlers(io: Server, socket: Socket): void {
  socket.on('dm:module-set', (payload: { module: ModulePackage | null; activeSceneId?: string | null }) => {
    const ctx = requireDm(socket);
    if (!ctx) return;
    const { room } = ctx;

    room.module = payload.module;
    if (payload.activeSceneId !== undefined) {
      room.activeSceneId = payload.activeSceneId;
    } else if (payload.module?.scenes.length) {
      const existingActive = payload.module.scenes.find((s) => s.status === 'active');
      room.activeSceneId = existingActive?.id || payload.module.scenes[0].id;
    } else {
      room.activeSceneId = null;
    }

    // Strictly emit module state ONLY to DM channel
    io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
      module: room.module,
      activeSceneId: room.activeSceneId,
    });
  });

  socket.on('dm:scene-set-status', (payload: { sceneId: string; status: SceneStatus }) => {
    const ctx = requireDm(socket);
    if (!ctx || !ctx.room.module) return;
    const { room } = ctx;
    const mod = room.module;
    if (!mod) return;

    const scene = mod.scenes.find((s) => s.id === payload.sceneId);
    if (!scene) return;
    scene.status = payload.status;
    if (payload.status === 'active') {
      room.activeSceneId = scene.id;
    }

    io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
      module: room.module,
      activeSceneId: room.activeSceneId,
    });
  });

  socket.on(
    'dm:scene-activate',
    (payload: { sceneId: string; switchMap?: boolean; spawnPresetTokens?: boolean; keepPcTokens?: boolean }) => {
      const ctx = requireDm(socket);
      if (!ctx || !ctx.room.module) return;
      const { room } = ctx;
      const mod = room.module;
      if (!mod) return;

      const scene = mod.scenes.find((s) => s.id === payload.sceneId);
      if (!scene) {
        socket.emit('error:toast', { message: '未找到指定场景' });
        return;
      }

      // Mark previous active scene as completed if it was active
      if (room.activeSceneId && room.activeSceneId !== scene.id) {
        const prev = mod.scenes.find((s) => s.id === room.activeSceneId);
        if (prev && prev.status === 'active') {
          prev.status = 'completed';
        }
      }
      scene.status = 'active';
      room.activeSceneId = scene.id;

      io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
        module: mod,
        activeSceneId: room.activeSceneId,
      });

      if (payload.switchMap !== false && scene.linkedMapId) {
        const modMap = mod.maps.find((m) => m.id === scene.linkedMapId);
        if (modMap) {
          const preservedPcTokens =
            payload.keepPcTokens !== false
              ? room.battleMap.tokens.filter((t) => t.kind === 'PC')
              : [];

          const gridSize = modMap.gridSize || 64;
          const presetTokens: MapToken[] =
            payload.spawnPresetTokens === false
              ? []
              : (modMap.presetTokens || []).map((pt, idx) => {
                  const entity = room.module?.entities.find((e) => e.id === pt.entityId);
                  const isMonster = entity ? entity.role === 'Monster' : true;
                  // Support both grid cell coordinates (<= 50) and raw pixel coordinates
                  const px = pt.x <= 50 ? pt.x * gridSize + gridSize / 2 : pt.x;
                  const py = pt.y <= 50 ? pt.y * gridSize + gridSize / 2 : pt.y;
                  return {
                    id: `preset-${modMap.id}-${idx}-${Date.now()}`,
                    name: entity?.name || pt.label || '未知单位',
                    kind: isMonster ? 'Monster' : 'NPC',
                    entityId: pt.entityId,
                    x: Math.round(px),
                    y: Math.round(py),
                    sizeInCells: pt.sizeInCells || 1,
                    color: isMonster ? '#b91c1c' : '#0284c7',
                    avatarUrl: entity?.avatar || undefined,
                    // Monsters default to hidden to prevent spoilers!
                    isHidden: pt.isHidden !== undefined ? pt.isHidden : isMonster,
                    label: pt.label || undefined,
                  };
                });

          room.battleMap = {
            id: modMap.id,
            name: modMap.name,
            imageUrl: modMap.imageUrl || '',
            gridSize,
            showGrid: true,
            gridOpacity: 0.35,
            tokens: [...preservedPcTokens, ...presetTokens],
          };

          broadcastMap(io, room);

          appendLog(io, room, {
            id: `scene-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '地下城主',
            senderRole: 'DM',
            content: `地图已切换至【${modMap.name}】`,
          });
        }
      }
    }
  );

  socket.on('dm:send-read-aloud', (payload: { title?: string; content: string }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload?.content?.trim()) return;
    const { room } = ctx;

    appendLog(io, room, {
      id: `read-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      kind: 'readAloud',
      visibility: 'public',
      senderName: '地下城主',
      senderRole: 'DM',
      title: payload.title?.trim() || '地下城主旁白',
      content: payload.content.trim(),
    });
  });

  socket.on('dm:pull-scene-initiative', (payload: { sceneId: string; entityIds?: string[] }) => {
    const ctx = requireDm(socket);
    if (!ctx || !ctx.room.module) return;
    const { room } = ctx;
    const mod = room.module;
    if (!mod) return;

    const scene = mod.scenes.find((s) => s.id === payload.sceneId);
    if (!scene) return;

    const ids = payload.entityIds?.length ? payload.entityIds : scene.linkedEntityIds;
    const added: Combatant[] = [];

    for (const eid of ids) {
      const entity = mod.entities.find((e) => e.id === eid);
      if (!entity || entity.role !== 'Monster') continue;

      const expr = `1d20${entity.initBonus >= 0 ? `+${entity.initBonus}` : entity.initBonus}`;
      const roll = rollDiceExpression(expr);
      const statBlock = buildStatBlockFromEntity(entity);
      const combatant: Combatant = {
        id: `cmb-mod-${eid}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: entity.name,
        type: 'monster',
        entityId: entity.id,
        initiative: roll.total,
        initBonus: entity.initBonus,
        hp: entity.hp,
        maxHp: entity.hp,
        tempHp: 0,
        ac: entity.ac,
        hasEvasion: Boolean(statBlock.hasEvasion),
        meleeReachFt: inferMonsterMeleeReachFt(statBlock.actions),
        resistances: statBlock.resistances,
        immunities: statBlock.immunities,
        vulnerabilities: statBlock.vulnerabilities,
        damageAbsorption: statBlock.damageAbsorption,
        conditionImmunities: statBlock.conditionImmunities,
        magicResistance: statBlock.magicResistance,
        legendaryResistances: statBlock.legendaryResistancesMax
          ? {
              current: statBlock.legendaryResistancesMax,
              max: statBlock.legendaryResistancesMax,
            }
          : undefined,
        legendaryActions: statBlock.legendaryActionsMax
          ? {
              current: statBlock.legendaryActionsMax,
              max: statBlock.legendaryActionsMax,
            }
          : undefined,
        healthTier: computeHealthTier(entity.hp, entity.hp),
        conditions: [],
        isHidden: false,
        turnEconomy: createDefaultTurnEconomy(statBlock.speed),
        statBlock,
        rechargingActions: {},
        monsterSpellSlots: initMonsterSpellSlots(statBlock),
        regenSuppressed: false,
      };
      room.combat.combatants.push(combatant);
      added.push(combatant);

      appendLog(io, room, {
        id: `init-mod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        kind: 'roll',
        visibility: 'public',
        senderName: entity.name,
        senderRole: 'DM',
        title: '先攻检定',
        roll,
      });
    }

    if (added.length > 0) {
      const activeId =
        room.combat.activeTurnIndex >= 0
          ? room.combat.combatants[room.combat.activeTurnIndex]?.id
          : undefined;
      room.combat.combatants.sort((a, b) => {
        const ia = a.initiative ?? -999;
        const ib = b.initiative ?? -999;
        if (ib !== ia) return ib - ia;
        return b.initBonus - a.initBonus;
      });
      room.combat.activeTurnIndex = activeId
        ? room.combat.combatants.findIndex((c) => c.id === activeId)
        : -1;

      broadcastCombat(io, room);
    }
  });

  socket.on('dm:push-handout', (payload: { title: string; content: string; imageUrl?: string }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload?.title) return;
    const { room } = ctx;

    const handout: PublishedHandout = {
      id: `ho-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: payload.title.trim(),
      content: payload.content.trim(),
      imageUrl: payload.imageUrl || undefined,
      pushedAt: Date.now(),
    };
    room.publishedHandouts.push(handout);

    io.to(allChannel(room.roomCode)).emit('handout:received', { handout });
    appendLog(io, room, {
      id: `log-ho-${Date.now()}`,
      timestamp: Date.now(),
      kind: 'handout',
      visibility: 'public',
      senderName: '地下城主',
      senderRole: 'DM',
      title: `线索：${handout.title}`,
      content: handout.content,
    });
  });

  // DM Request Check: sends a live prompt to selected PL(s) or all PLs so they auto-roll with sheet stats
  socket.on(
    'dm:request-check',
    (payload: Omit<CheckRequestPayload, 'id' | 'createdAt' | 'requestedBy'>) => {
      const ctx = requireDm(socket);
      if (!ctx || !payload?.label) return;
      const { room, session } = ctx;

      const req: CheckRequestPayload = {
        ...payload,
        id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        requestedBy: session.nickname,
      };

      let targetNames: string[] = [];
      if (req.targetClientIds === 'all') {
        targetNames = ['全体冒险者'];
        io.to(allChannel(room.roomCode)).emit('check:requested', req);
      } else {
        for (const cid of req.targetClientIds) {
          const m = room.members[cid];
          if (m) {
            targetNames.push(m.characterSummary?.name || m.nickname);
            if (m.socketId) {
              io.to(m.socketId).emit('check:requested', req);
            }
          }
        }
        // Also echo to DM so DM gets visual confirmation
        io.to(dmChannel(room.roomCode)).emit('check:requested', req);
      }

      const dcText =
        req.dc !== undefined
          ? req.hideDc
            ? '（暗置 DC）'
            : `（DC ${req.dc}）`
          : '';
      appendLog(io, room, {
        id: `log-chk-${Date.now()}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: 'DM 点名检定',
        senderRole: 'DM',
        content: `请求 ${targetNames.join('、') || '玩家'} 进行【${req.label}】${dcText}${req.reason ? ` — ${req.reason}` : ''}`,
      });
    }
  );
}
