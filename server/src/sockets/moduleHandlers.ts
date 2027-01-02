import type { Server, Socket } from 'socket.io';
import {
  allocateMonsterInstanceNames,
  buildStatBlockFromEntity,
  cloneMonsterStatBlock,
  computeHealthTier,
  createDefaultTurnEconomy,
  findTokenForCombatant,
  inferMonsterMeleeReachFt,
  initMonsterSpellSlots,
  rollDiceExpression,
  snapTokenCoordToGrid5e,
  type BattleMapState,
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
  plChannel,
  requireDm,
} from './helpers.js';
import { roomManager } from '../store/roomManager.js';

export function registerModuleHandlers(io: Server, socket: Socket): void {
  socket.on('dm:module-set', (payload: { module: ModulePackage | null; activeSceneId?: string | null }) => {
    const ctx = requireDm(socket);
    if (!ctx || !payload) return;
    const { room } = ctx;

    if (payload.module === null) {
      room.module = null;
    } else if (typeof payload.module === 'object' && Array.isArray(payload.module.scenes)) {
      room.module = {
        ...payload.module,
        scenes: payload.module.scenes.filter((s) => s && typeof s === 'object' && typeof s.id === 'string'),
        maps: Array.isArray(payload.module.maps) ? payload.module.maps.filter((m) => m && typeof m === 'object') : [],
        entities: Array.isArray(payload.module.entities) ? payload.module.entities.filter((e) => e && typeof e === 'object') : [],
      };
    } else {
      socket.emit('error:toast', { message: '无效的模组 JSON 结构（缺少 scenes 数组）' });
      return;
    }

    if (payload.activeSceneId !== undefined) {
      room.activeSceneId = payload.activeSceneId;
    } else if (room.module?.scenes.length) {
      const existingActive = room.module.scenes.find((s) => s.status === 'active');
      room.activeSceneId = existingActive?.id || room.module.scenes[0].id;
    } else {
      room.activeSceneId = null;
    }

    roomManager.markDirty(room.roomCode);
    // Strictly emit module state ONLY to DM channel
    io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
      module: room.module,
      activeSceneId: room.activeSceneId,
    });
  });

  socket.on('dm:scene-set-status', (payload: { sceneId: string; status: SceneStatus }) => {
    const ctx = requireDm(socket);
    if (!ctx || !ctx.room.module || !payload?.sceneId) return;
    const { room } = ctx;
    const mod = room.module;
    if (!mod) return;

    const scene = mod.scenes.find((s) => s.id === payload.sceneId);
    if (!scene) return;
    scene.status = payload.status;
    if (payload.status === 'active') {
      room.activeSceneId = scene.id;
    }

    roomManager.markDirty(room.roomCode);
    io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
      module: room.module,
      activeSceneId: room.activeSceneId,
    });
  });

  socket.on(
    'dm:scene-activate',
    (payload: {
      sceneId: string;
      switchMap?: boolean;
      spawnPresetTokens?: boolean;
      keepPcTokens?: boolean;
      resetSceneMap?: boolean;
      clearPrevSceneMonsters?: boolean;
    }) => {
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
      roomManager.markDirty(room.roomCode);

      io.to(dmChannel(room.roomCode)).emit('dm:module-updated', {
        module: mod,
        activeSceneId: room.activeSceneId,
      });

      if (payload.switchMap !== false && scene.linkedMapId) {
        const modMap = mod.maps.find((m) => m.id === scene.linkedMapId);
        if (modMap) {
          const prevMapId = room.battleMap.id;
          const isDifferentMap = prevMapId !== modMap.id;
          const preservedPcTokens =
            payload.keepPcTokens !== false
              ? room.battleMap.tokens.filter((t) => t.kind === 'PC' || t.kind === 'Companion')
              : [];

          // Archive current map's tactical layers (Fog of War, walls, traps, terrain, drawings, lighting, non-PC tokens) per mapId!
          if (isDifferentMap && prevMapId) {
            if (!room.mapStatesById) room.mapStatesById = {};
            room.mapStatesById[prevMapId] = {
              ...room.battleMap,
              tokens: room.battleMap.tokens
                .filter((t) => t.kind !== 'PC' && t.kind !== 'Companion')
                .map((t) => ({ ...t })),
              hazardZones: (room.battleMap.hazardZones || []).map((z) => ({ ...z })),
              fog: room.battleMap.fog
                ? { enabled: room.battleMap.fog.enabled, revealedCells: [...(room.battleMap.fog.revealedCells || [])] }
                : { enabled: false, revealedCells: [] },
              difficultTerrainCells: [...(room.battleMap.difficultTerrainCells || [])],
              drawings: (room.battleMap.drawings || []).map((d) => ({
                ...d,
                points: d.points.map((p) => ({ ...p })),
              })),
              lighting: room.battleMap.lighting
                ? {
                    ambient: room.battleMap.lighting.ambient,
                    sources: (room.battleMap.lighting.sources || []).map((s) => ({ ...s })),
                  }
                : { ambient: 'bright', sources: [] },
              traps: (room.battleMap.traps || []).map((tr) => ({ ...tr })),
              walls: (room.battleMap.walls || []).map((w) => ({ ...w })),
            };
          }

          const savedTargetMap: BattleMapState | undefined =
            !payload.resetSceneMap && isDifferentMap ? room.mapStatesById?.[modMap.id] : undefined;

          if (savedTargetMap) {
            room.battleMap = {
              ...savedTargetMap,
              name: modMap.name || savedTargetMap.name,
              imageUrl: modMap.imageUrl || savedTargetMap.imageUrl || '',
              tokens: [...preservedPcTokens, ...savedTargetMap.tokens.map((t) => ({ ...t }))],
            };
          } else {
            const gridSize = modMap.gridSize || 64;
            const entityTotals = new Map<string, number>();
            for (const pt of modMap.presetTokens || []) {
              entityTotals.set(pt.entityId, (entityTotals.get(pt.entityId) || 0) + 1);
            }
            const entitySeen = new Map<string, number>();
            const presetTokens: MapToken[] =
              payload.spawnPresetTokens === false
                ? []
                : (modMap.presetTokens || []).map((pt, idx) => {
                    const entity = room.module?.entities.find((e) => e.id === pt.entityId);
                    const isMonster = entity ? entity.role === 'Monster' : true;
                    const totalForEntity = entityTotals.get(pt.entityId) || 1;
                    const seq = (entitySeen.get(pt.entityId) || 0) + 1;
                    entitySeen.set(pt.entityId, seq);
                    const baseName = entity?.name || pt.label || '未知单位';
                    const instName = totalForEntity > 1 ? `${baseName} #${seq}` : baseName;
                    const instEntityId = totalForEntity > 1 ? `${pt.entityId}::${seq}` : pt.entityId;
                    const sizeInCells = Math.max(1, Math.min(4, pt.sizeInCells || 1));
                    // Support both grid cell coordinates (<= 50) and raw pixel coordinates with accurate footprint centering!
                    const px =
                      pt.x <= 50
                        ? pt.x * gridSize + (sizeInCells * gridSize) / 2
                        : snapTokenCoordToGrid5e(pt.x, sizeInCells, gridSize);
                    const py =
                      pt.y <= 50
                        ? pt.y * gridSize + (sizeInCells * gridSize) / 2
                        : snapTokenCoordToGrid5e(pt.y, sizeInCells, gridSize);
                    return {
                      id: `preset-${modMap.id}-${idx}-${Date.now()}`,
                      name: instName,
                      kind: isMonster ? 'Monster' : 'NPC',
                      faction: isMonster ? 'hostile' : 'neutral',
                      entityId: instEntityId,
                      x: Math.round(px),
                      y: Math.round(py),
                      sizeInCells,
                      color: isMonster ? '#b91c1c' : '#0284c7',
                      avatarUrl: entity?.avatar || undefined,
                      // Monsters default to hidden to prevent spoilers!
                      isHidden: pt.isHidden !== undefined ? pt.isHidden : isMonster,
                      label: pt.label || (totalForEntity > 1 ? `${baseName.slice(0, 1)}#${seq}` : undefined),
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
              hazardZones: [],
              fog: { enabled: false, revealedCells: [] },
              difficultTerrainCells: [],
              drawings: [],
              lighting: { ambient: 'bright', sources: [] },
              traps: [],
              walls: [],
              autoFogVision: false,
            };
          }

          // Clean up orphan monsters from previous map in Initiative Tracker (avoids ghost combatants with no map token!)
          if (isDifferentMap && room.combat.combatants.length > 0) {
            const prevCount = room.combat.combatants.length;
            const activeId =
              room.combat.activeTurnIndex >= 0
                ? room.combat.combatants[room.combat.activeTurnIndex]?.id
                : undefined;
            const inActiveCombat = room.combat.activeTurnIndex >= 0;
            const removeOrphans = payload.clearPrevSceneMonsters ?? !inActiveCombat;

            room.combat.combatants = room.combat.combatants.filter((c) => {
              if (c.type === 'pc') return true;
              const onNewMap = Boolean(findTokenForCombatant(c, room.battleMap.tokens));
              if (onNewMap) return true;
              // Always clear dead (0 HP) monsters from previous scene; clear living orphans when not mid-combat (or explicitly requested)
              if ((c.hp ?? 0) <= 0) return false;
              return !removeOrphans;
            });

            if (room.combat.combatants.length !== prevCount) {
              if (room.combat.combatants.length === 0) {
                room.combat.activeTurnIndex = -1;
              } else if (activeId) {
                const nextIdx = room.combat.combatants.findIndex((c) => c.id === activeId);
                room.combat.activeTurnIndex = nextIdx >= 0 ? nextIdx : 0;
              }
              broadcastCombat(io, room);
            }
          }

          broadcastMap(io, room);

          appendLog(io, room, {
            id: `scene-${Date.now()}`,
            timestamp: Date.now(),
            kind: 'system',
            visibility: 'public',
            senderName: '地下城主',
            senderRole: 'DM',
            content: `地图已切换至【${modMap.name}】${savedTargetMap ? '（已恢复该场景迷雾与战术布置）' : ''}`,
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

      // Match all instance tokens belonging to this module entity (handles duplicate presetTokens `${eid}::1`, `${eid}::2`!)
      const matchingTokens = room.battleMap.tokens.filter(
        (t) => t.entityId === entity.id || (t.entityId && t.entityId.startsWith(`${entity.id}::`))
      );
      const instancesToSpawn: Array<{ name: string; entityId: string; isHidden: boolean }> =
        matchingTokens.length > 0
          ? matchingTokens.map((t) => ({
              name: t.name,
              entityId: t.entityId || entity.id,
              isHidden: Boolean(t.isHidden),
            }))
          : [
              {
                name: allocateMonsterInstanceNames(
                  entity.name,
                  1,
                  room.combat.combatants.map((c) => c.name)
                )[0],
                entityId: entity.id,
                isHidden: false,
              },
            ];

      for (const inst of instancesToSpawn) {
        const expr = `1d20${entity.initBonus >= 0 ? `+${entity.initBonus}` : entity.initBonus}`;
        const roll = rollDiceExpression(expr);
        const statBlock = cloneMonsterStatBlock({
          ...buildStatBlockFromEntity(entity),
          id: inst.entityId,
          name: inst.name,
        });
        const combatant: Combatant = {
          id: `cmb-mod-${inst.entityId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: inst.name,
          type: 'monster',
          faction: 'hostile',
          entityId: inst.entityId,
          initiative: roll.total,
          initBonus: entity.initBonus,
          hp: entity.hp,
          maxHp: entity.hp,
          tempHp: 0,
          ac: entity.ac,
          hasEvasion: Boolean(statBlock.hasEvasion),
          meleeReachFt: inferMonsterMeleeReachFt(statBlock.actions),
          resistances: statBlock.resistances ? [...statBlock.resistances] : undefined,
          immunities: statBlock.immunities ? [...statBlock.immunities] : undefined,
          vulnerabilities: statBlock.vulnerabilities ? [...statBlock.vulnerabilities] : undefined,
          damageAbsorption: statBlock.damageAbsorption ? [...statBlock.damageAbsorption] : undefined,
          conditionImmunities: statBlock.conditionImmunities ? [...statBlock.conditionImmunities] : undefined,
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
          isHidden: inst.isHidden,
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
          visibility: inst.isHidden ? 'dm' : 'public',
          senderName: inst.name,
          senderRole: 'DM',
          title: inst.isHidden ? '先攻检定（隐藏单位）' : '先攻检定',
          roll,
        });
      }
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

      const plReq: CheckRequestPayload = req.hideDc ? { ...req, dc: undefined } : req;

      let targetNames: string[] = [];
      if (req.targetClientIds === 'all') {
        targetNames = ['全体冒险者'];
        io.to(dmChannel(room.roomCode)).emit('check:requested', req);
        io.to(plChannel(room.roomCode)).emit('check:requested', plReq);
      } else {
        for (const cid of req.targetClientIds) {
          const m = room.members[cid];
          if (m) {
            targetNames.push(m.characterSummary?.name || m.nickname);
            if (m.socketId) {
              io.to(m.socketId).emit('check:requested', m.role === 'DM' ? req : plReq);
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
