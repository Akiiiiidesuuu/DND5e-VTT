import type { Server, Socket } from 'socket.io';
import {
  calcTokenDistanceFt,
  calcTokenMoveCostFt,
  canCreatureSeeTarget5e,
  createDefaultTurnEconomy,
  evaluateCompanionEligibility5e,
  evaluateTokenPathOccupancy5e,
  findBlockingWall5e,
  findCombatantForToken,
  findOpportunityAttackThreateners,
  findTokenForCombatant,
  findTriggeredTrapsOnPath5e,
  hasMonsterIncorporealMove5e,
  hasMonsterSpiderClimb5e,
  isTokenInsideHazardZone5e,
  snapTokenCoordToGrid5e,
  type BattleMapState,
  type MapHazardZone,
  type MapToken,
  type TrapTriggerPrompt,
} from '@dnd-vtt/shared';
import {
  allChannel,
  appendLog,
  broadcastCombat,
  broadcastMap,
  broadcastMapPatch,
  canSessionControlCombatant,
  clearConcentrationLinks,
  dmChannel,
  getAuthorizedRoom,
  plChannel,
  releaseOutOfReachGrapples,
  requireDm,
  resyncSilenceZones,
} from './helpers.js';
import { triggerHazardZonesForCombatant } from '../utils/combatResolution.js';
import { revealAutoFogForToken } from './v27Handlers.js';
import { roomManager } from '../store/roomManager.js';
import { isTokenVisibleToPl, sanitizeTokenForPl } from '../utils/sanitizer.js';

export function registerMapHandlers(io: Server, socket: Socket): void {
  socket.on(
    'map:update-config',
    (patch: Partial<Pick<BattleMapState, 'name' | 'imageUrl' | 'gridSize' | 'showGrid' | 'gridOpacity'>>) => {
      const ctx = requireDm(socket);
      if (!ctx || !patch) return;
      const { room } = ctx;

      const imageChanged = patch.imageUrl !== undefined && patch.imageUrl !== room.battleMap.imageUrl;
      if (patch.name !== undefined) room.battleMap.name = patch.name;
      if (patch.imageUrl !== undefined) room.battleMap.imageUrl = patch.imageUrl;
      if (patch.gridSize !== undefined) {
        room.battleMap.gridSize = Math.max(24, Math.min(160, Math.round(patch.gridSize)));
      }
      if (patch.showGrid !== undefined) room.battleMap.showGrid = Boolean(patch.showGrid);
      if (patch.gridOpacity !== undefined) {
        room.battleMap.gridOpacity = Math.max(0, Math.min(1, patch.gridOpacity));
      }

      if (imageChanged) {
        broadcastMap(io, room);
      } else {
        broadcastMapPatch(io, room);
      }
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

      // V20+V26+v1.0.1 Rule: Each PL may place at most 1 PC token, plus up to 4 rule-authorized Companion tokens!
      const isPlCompanion = !isDm && payload.token.kind === 'Companion';
      if (!isDm) {
        if (isPlCompanion) {
          const companionCount = room.battleMap.tokens.filter(
            (t) => t.kind === 'Companion' && t.ownerClientId === session.clientId
          ).length;
          if (companionCount >= 4) {
            const msg = '每名玩家最多同时在地图上操控 4 枚从属/召唤棋子（魔宠/坐骑/召唤兽/灵体武器）';
            socket.emit('error:toast', { message: msg });
            ack?.({ ok: false, error: msg });
            return;
          }
          const member = room.members[session.clientId];
          const pcCombatant = room.combat.combatants.find(
            (c) => c.type === 'pc' && c.ownerClientId === session.clientId
          );
          const isPlDiy = Boolean(
            room.houseRules?.allowAllPlDiy ||
              (room.houseRules?.plDiyAllowedClientIds || []).includes(session.clientId)
          );
          const eligMap = evaluateCompanionEligibility5e(
            member?.characterSheet,
            pcCombatant,
            isPlDiy
          );
          const reqKind = payload.token.companionKind || 'summon';
          const elig = eligMap[reqKind];
          if (elig && !elig.allowed) {
            const msg = `🚫 无法召唤该从属棋子：${elig.reason || '未满足 5e 规则前置条件'}`;
            socket.emit('error:toast', { message: msg });
            ack?.({ ok: false, error: msg });
            return;
          }
        } else {
          const existing = room.battleMap.tokens.find(
            (t) => t.kind === 'PC' && t.ownerClientId === session.clientId
          );
          if (existing) {
            const msg = `你在当前地图上已拥有角色棋子【${existing.name}】（每名玩家最多放置 1 枚角色棋子；如需魔宠/召唤兽请使用「召唤从属棋子」）`;
            socket.emit('error:toast', { message: msg });
            ack?.({ ok: false, existingTokenId: existing.id, error: msg });
            return;
          }
        }
      }

      const token: MapToken = {
        id: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: payload.token.name || session.nickname,
        kind: isDm ? payload.token.kind : isPlCompanion ? 'Companion' : 'PC',
        faction: isDm
          ? payload.token.faction ||
            (payload.token.kind === 'Monster'
              ? 'hostile'
              : payload.token.kind === 'NPC'
                ? 'neutral'
                : 'ally')
          : 'ally',
        factionGroup: isDm ? payload.token.factionGroup : undefined,
        ownerClientId: isDm ? payload.token.ownerClientId : session.clientId,
        entityId: isDm ? payload.token.entityId : undefined,
        monsterPresetId: isDm ? payload.token.monsterPresetId : undefined,
        x: Number.isFinite(payload.token.x) ? payload.token.x : 192,
        y: Number.isFinite(payload.token.y) ? payload.token.y : 192,
        elevationFt: Number.isFinite(payload.token.elevationFt)
          ? Math.max(0, Math.round(payload.token.elevationFt!))
          : 0,
        companionKind: payload.token.companionKind,
        sizeInCells: Math.max(1, Math.min(4, payload.token.sizeInCells || 1)),
        color: payload.token.color || (isDm ? '#b91c1c' : isPlCompanion ? '#a855f7' : '#d97706'),
        avatarUrl: payload.token.avatarUrl || undefined,
        isHidden: isDm ? Boolean(payload.token.isHidden) : false,
        label: payload.token.label || undefined,
      };

      room.battleMap.tokens.push(token);
      roomManager.markDirty(room.roomCode);

      io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });
      if (isTokenVisibleToPl(token, room.battleMap)) {
        io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(token) });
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

    // PL may only move their own PC or Companion tokens, and during active combat ONLY on their own turn!
    if (session.role !== 'DM') {
      if (
        (token.kind !== 'PC' && token.kind !== 'Companion') ||
        (token.ownerClientId && token.ownerClientId !== session.clientId)
      ) {
        socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
        return;
      }
      if (token.isHidden) return;

      // V26 Tier-3: PL's own Companion/Familiar/Mount/Spiritual Weapon moves freely on PL's turn without consuming PC's own movement pool!
      if (token.kind === 'Companion') {
        const combatActive =
          room.combat.combatants.length > 0 && room.combat.activeTurnIndex >= 0;
        if (combatActive) {
          const active = room.combat.combatants[room.combat.activeTurnIndex];
          const isMyTurn = Boolean(active) && active.ownerClientId === session.clientId;
          if (!isMyTurn) {
            socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
            socket.emit('error:toast', {
              message: `当前是【${active?.name || '他人'}】的回合，仅可在自己的回合移动从属棋子`,
            });
            return;
          }
        }
        token.x = targetX;
        token.y = targetY;
        const compTo = typeof socket.to === 'function' ? socket.to(allChannel(room.roomCode)) : io.to(allChannel(room.roomCode));
        compTo.emit('token:moved', {
          tokenId: token.id,
          x: token.x,
          y: token.y,
        });
        // V28: Mounted Combat — moving a Mount automatically carries any mounted rider token(s)!
        for (const rider of room.battleMap.tokens) {
          if (rider.mountedOnTokenId === token.id) {
            rider.x = token.x;
            rider.y = token.y;
            io.to(allChannel(room.roomCode)).emit('token:moved', {
              tokenId: rider.id,
              x: rider.x,
              y: rider.y,
            });
          }
        }
        return;
      }

      const movedCmbForOcc = findCombatantForToken(token, room.combat.combatants);
      const isIncorporealPreCheck = hasMonsterIncorporealMove5e(movedCmbForOcc?.statBlock);
      // Check Tactical Wall / Closed Door blocking BEFORE deducting movement or triggering Opportunity Attacks!
      if (
        (session.role === 'PL' || Boolean(payload.dmRuleMode)) &&
        !payload.dmFreeMode &&
        !isIncorporealPreCheck &&
        (targetX !== prevX || targetY !== prevY) &&
        (room.battleMap.walls || []).length > 0
      ) {
        const blockingWallPre = findBlockingWall5e(
          prevX,
          prevY,
          targetX,
          targetY,
          room.battleMap.walls
        );
        if (blockingWallPre) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message:
              blockingWallPre.isForceWall
                ? '🔷 前方有【力墙术/力场监牢】阻挡，无法穿过！'
                : blockingWallPre.kind === 'wall'
                  ? '🧱 前方有实心墙体阻挡，无法穿过！'
                  : blockingWallPre.kind === 'locked_door'
                    ? '🔒 前方的门已上锁，无法穿过！'
                    : '🚪 前方的门目前是关闭的，请先点击门打开！',
          });
          return;
        }
      }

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

        // V25: Frightened condition (PHB p.290): cannot willingly move closer to visible fear source!
        if (active.conditions.includes('恐慌') && active.frightenedBy?.combatantId) {
          const fearSrc = room.combat.combatants.find((c) => c.id === active.frightenedBy?.combatantId);
          const fearTok = fearSrc ? findTokenForCombatant(fearSrc, room.battleMap.tokens) : undefined;
          if (fearSrc && fearTok && !fearTok.isHidden) {
            const startFearDist = calcTokenDistanceFt({ ...token, x: prevX, y: prevY }, fearTok, room.battleMap.gridSize);
            const endFearDist = calcTokenDistanceFt({ ...token, x: targetX, y: targetY }, fearTok, room.battleMap.gridSize);
            const canSeeSrc = canCreatureSeeTarget5e({
              observerId: active.id,
              observerConditions: active.conditions,
              observerSensesText: active.ownerClientId ? room.members[active.ownerClientId]?.characterSheet?.featuresAndNotes : undefined,
              targetId: fearSrc.id,
              targetConditions: fearSrc.conditions,
              distanceFt: startFearDist,
            }).canSee;
            if (canSeeSrc && endFearDist < startFearDist) {
              socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
              socket.emit('error:toast', {
                message: `😱 处于【恐慌】状态，无法主动靠近视野内的恐惧源【${fearSrc.name}】！`,
              });
              return;
            }
          }
        }

        if (!active.turnEconomy) {
          active.turnEconomy = createDefaultTurnEconomy(30);
        }

        // V25: Grapple Dragging (PHB p.195): dragging a grappled creature costs 2x movement (unless >=2 sizes smaller)!
        const draggedVictims = room.combat.combatants.filter(
          (v) => v.grappledBy?.combatantId === active.id && (v.hp ?? 1) > 0
        );
        const dragMultiplier = draggedVictims.some((v) => {
          const vTok = findTokenForCombatant(v, room.battleMap.tokens);
          return (token.sizeInCells || 1) - (vTok?.sizeInCells || 1) < 2;
        })
          ? 2
          : 1;

        // V25: Persistent Difficult Terrain Hazard Zones (Web / Grease / Spirit Guardians) add extra move cost!
        const endTokPreview: MapToken = { ...token, x: targetX, y: targetY };
        const inDifficultHazard = (room.battleMap.hazardZones || []).some(
          (z) =>
            z.difficultTerrain &&
            !(z.kind === 'spirit_guardians' && z.casterSide === 'party') &&
            isTokenInsideHazardZone5e(endTokPreview, z, room.battleMap, room.combat.combatants)
        );
        // V26 Tier-3: Painted Difficult Terrain cells along path add +5ft per difficult cell entered!
        let paintedDiffExtraFt = 0;
        const diffCells = room.battleMap.difficultTerrainCells;
        if (diffCells && diffCells.length > 0 && moveEval.baseFt > 0 && (token.elevationFt || 0) === 0) {
          const diffSet = new Set(diffCells);
          const gSize = Math.max(16, room.battleMap.gridSize || 64);
          const steps = Math.max(1, Math.round(moveEval.baseFt / 5));
          const visited = new Set<string>();
          for (let s = 1; s <= steps; s++) {
            const sx = prevX + ((targetX - prevX) * s) / steps;
            const sy = prevY + ((targetY - prevY) * s) / steps;
            const key = `${Math.floor(sx / gSize)},${Math.floor(sy / gSize)}`;
            if (!visited.has(key) && diffSet.has(key)) {
              visited.add(key);
              paintedDiffExtraFt += 5;
            }
          }
        }
        // V28: Mobile Feat Dash (PHB p.168) ignores difficult terrain for the rest of the turn!
        const ignoresDifficultTerrain = Boolean(active.hasMobileFeat && active.dashedThisTurn);
        const hazardDiffExtraFt = ignoresDifficultTerrain
          ? 0
          : (inDifficultHazard ? moveEval.baseFt : 0) + paintedDiffExtraFt;
        const basePlusDragAndHazardFt = moveEval.costFt * dragMultiplier + hazardDiffExtraFt;
        if (basePlusDragAndHazardFt > active.turnEconomy.movementRemaining) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message: `移动消耗 ${basePlusDragAndHazardFt} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}${
              dragMultiplier > 1 ? '（擒抱拖行半速×2）' : ''
            }${hazardDiffExtraFt > 0 ? `（困难地形领域 +${hazardDiffExtraFt} 尺）` : ''}，超出剩余移动力（${active.turnEconomy.movementRemaining} 尺）`,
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

        const totalMoveCostFt =
          moveEval.costFt * dragMultiplier + occupancy.extraDifficultFt + hazardDiffExtraFt;
        if (totalMoveCostFt > active.turnEconomy.movementRemaining) {
          socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
          socket.emit('error:toast', {
            message: `移动消耗 ${totalMoveCostFt} 尺${moveEval.isCrawling ? '（倒地爬行×2）' : ''}${
              dragMultiplier > 1 ? '（擒抱拖行半速×2）' : ''
            }${hazardDiffExtraFt > 0 ? `（困难地形领域 +${hazardDiffExtraFt} 尺）` : ''}${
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
            // V25: Frightened condition (PHB p.290) also enforced in DM rule mode!
            if (active.conditions.includes('恐慌') && active.frightenedBy?.combatantId) {
              const fearSrc = room.combat.combatants.find((c) => c.id === active.frightenedBy?.combatantId);
              const fearTok = fearSrc ? findTokenForCombatant(fearSrc, room.battleMap.tokens) : undefined;
              if (fearSrc && fearTok && !fearTok.isHidden) {
                const startFearDist = calcTokenDistanceFt({ ...token, x: prevX, y: prevY }, fearTok, room.battleMap.gridSize);
                const endFearDist = calcTokenDistanceFt({ ...token, x: targetX, y: targetY }, fearTok, room.battleMap.gridSize);
                const canSeeSrc = canCreatureSeeTarget5e({
                  observerId: active.id,
                  observerConditions: active.conditions,
                  observerSensesText: active.statBlock?.senses,
                  targetId: fearSrc.id,
                  targetConditions: fearSrc.conditions,
                  distanceFt: startFearDist,
                }).canSee;
                if (canSeeSrc && endFearDist < startFearDist) {
                  socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
                  socket.emit('error:toast', {
                    message: `😱【${active.name}】处于【恐慌】状态，规则模式下无法主动靠近视野内的恐惧源【${fearSrc.name}】（按住 Ctrl 可强制调整）`,
                  });
                  return;
                }
              }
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
            const dmExtraDiff = hasMonsterSpiderClimb5e(active.statBlock) ? 0 : dmOcc.extraDifficultFt;
            const dmTotalCost = moveEval.costFt + dmExtraDiff;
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

    // V27+V28: Tactical Wall / Closed Door movement check (Ghost Incorporeal Movement passes through walls!)
    const movedCmbForWall = findCombatantForToken(token, room.combat.combatants);
    const isIncorporealMover = hasMonsterIncorporealMove5e(movedCmbForWall?.statBlock);
    if (
      (session.role === 'PL' || Boolean(payload.dmRuleMode)) &&
      !payload.dmFreeMode &&
      !isIncorporealMover &&
      (targetX !== prevX || targetY !== prevY) &&
      (room.battleMap.walls || []).length > 0
    ) {
      const blockingWall = findBlockingWall5e(
        prevX,
        prevY,
        targetX,
        targetY,
        room.battleMap.walls
      );
      if (blockingWall) {
        socket.emit('token:moved', { tokenId: token.id, x: prevX, y: prevY });
        socket.emit('error:toast', {
          message:
            blockingWall.isForceWall
              ? '🔷 前方有【力墙术/力场监牢】阻挡，无法穿过！'
              : blockingWall.kind === 'wall'
                ? '🧱 前方有实心墙体阻挡，无法穿过！'
                : blockingWall.kind === 'locked_door'
                  ? '🔒 前方的门已上锁，无法穿过！'
                  : '🚪 前方的门目前是关闭的，请先点击门打开！',
        });
        return;
      }
    } else if (
      isIncorporealMover &&
      (targetX !== prevX || targetY !== prevY) &&
      (room.battleMap.walls || []).length > 0 &&
      findBlockingWall5e(prevX, prevY, targetX, targetY, room.battleMap.walls)
    ) {
      appendLog(io, room, {
        id: `incorp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: token.isHidden ? 'dm' : 'public',
        senderName: '虚体移动',
        senderRole: 'DM',
        content: `👻【${token.name}】以【虚体移动】直接穿墙而过（若在墙体内结束回合将受 1d10 力场伤害）！`,
      });
    }

    const deltaX = targetX - prevX;
    const deltaY = targetY - prevY;
    const wasVisibleToPl = isTokenVisibleToPl(token, room.battleMap);
    token.x = targetX;
    token.y = targetY;
    const nowVisibleToPl = isTokenVisibleToPl(token, room.battleMap);
    roomManager.markDirty(room.roomCode);

    // V28: Mounted Combat — moving a mount carries its rider; rider moving away dismounts!
    if (deltaX !== 0 || deltaY !== 0) {
      for (const rider of room.battleMap.tokens) {
        if (rider.mountedOnTokenId === token.id) {
          rider.x = token.x;
          rider.y = token.y;
          io.to(dmChannel(room.roomCode)).emit('token:moved', { tokenId: rider.id, x: rider.x, y: rider.y });
          if (isTokenVisibleToPl(rider, room.battleMap)) {
            io.to(plChannel(room.roomCode)).emit('token:moved', { tokenId: rider.id, x: rider.x, y: rider.y });
          }
        }
      }
      if (token.mountedOnTokenId) {
        const mount = room.battleMap.tokens.find((m) => m.id === token.mountedOnTokenId);
        if (!mount || calcTokenDistanceFt(token, mount, room.battleMap.gridSize) > 5) {
          token.mountedOnTokenId = undefined;
          broadcastMapPatch(io, room, { includeTokens: true });
        }
      }
    }

    // Broadcast accepted token move to OTHER sockets only (prevents 45ms echo jitter on dragging client!)
    const dmBroadcaster =
      typeof socket.to === 'function' ? socket.to(dmChannel(room.roomCode)) : io.to(dmChannel(room.roomCode));
    const plBroadcaster =
      typeof socket.to === 'function' ? socket.to(plChannel(room.roomCode)) : io.to(plChannel(room.roomCode));
    dmBroadcaster.emit('token:moved', {
      tokenId: token.id,
      x: token.x,
      y: token.y,
    });
    if (wasVisibleToPl && nowVisibleToPl) {
      plBroadcaster.emit('token:moved', {
        tokenId: token.id,
        x: token.x,
        y: token.y,
      });
    } else if (!wasVisibleToPl && nowVisibleToPl) {
      io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(token) });
    } else if (wasVisibleToPl && !nowVisibleToPl) {
      io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
    }

    // V27: Auto-Reveal Fog of War around moving PC/Companion token (optimized single-token raycast + delta patch!)
    if (
      room.battleMap.fog?.enabled &&
      room.battleMap.autoFogVision &&
      (token.kind === 'PC' || token.kind === 'Companion')
    ) {
      if (revealAutoFogForToken(room, token)) {
        broadcastMapPatch(io, room, { includeTokens: true });
        broadcastCombat(io, room);
      }
    }

    // V27: Secret Trap Trigger detection when PC token enters an armed trap!
    if (
      token.kind === 'PC' &&
      (deltaX !== 0 || deltaY !== 0) &&
      (room.battleMap.traps || []).length > 0
    ) {
      const steppedTraps = findTriggeredTrapsOnPath5e({
        prevX,
        prevY,
        x: targetX,
        y: targetY,
        gridSize: room.battleMap.gridSize,
        traps: room.battleMap.traps,
      });
      if (steppedTraps.length > 0) {
        const victimCmb = findCombatantForToken(token, room.combat.combatants);
        const ownerMem = token.ownerClientId ? room.members[token.ownerClientId] : undefined;
        const passivePerc = ownerMem?.characterSummary?.passivePerception ?? 10;
        for (const trap of steppedTraps) {
          const prompt: TrapTriggerPrompt = {
            id: `ttrig-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            trapId: trap.id,
            trapName: trap.name,
            victimCombatantId: victimCmb?.id,
            victimTokenId: token.id,
            victimName: token.name,
            passivePerception: passivePerc,
            detectDc: trap.detectDc,
            passiveDetected: passivePerc >= trap.detectDc,
            saveAbility: trap.saveAbility,
            saveDc: trap.saveDc,
            damageExpr: trap.damageExpr,
            damageType: trap.damageType,
            createdAt: Date.now(),
          };
          io.to(dmChannel(room.roomCode)).emit('dm:trap-triggered', { prompt });
        }
      }
    }

    // V25: Drag any creature currently grappled by this mover + trigger entered MapHazardZones!
    const movedCmbPost = findCombatantForToken(token, room.combat.combatants);
    if (movedCmbPost && (deltaX !== 0 || deltaY !== 0)) {
      for (const victim of room.combat.combatants) {
        if (victim.grappledBy?.combatantId !== movedCmbPost.id) continue;
        if ((victim.hp ?? 1) <= 0) continue;
        const vTok = findTokenForCombatant(victim, room.battleMap.tokens);
        if (!vTok) continue;
        const vWasVisible = isTokenVisibleToPl(vTok, room.battleMap);
        vTok.x = Math.max(0, Math.min(1600, vTok.x + deltaX));
        vTok.y = Math.max(0, Math.min(1040, vTok.y + deltaY));
        const vNowVisible = isTokenVisibleToPl(vTok, room.battleMap);
        io.to(dmChannel(room.roomCode)).emit('token:moved', { tokenId: vTok.id, x: vTok.x, y: vTok.y });
        if (vWasVisible && vNowVisible) {
          io.to(plChannel(room.roomCode)).emit('token:moved', { tokenId: vTok.id, x: vTok.x, y: vTok.y });
        } else if (!vWasVisible && vNowVisible) {
          io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(vTok) });
        } else if (vWasVisible && !vNowVisible) {
          io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: vTok.id });
        }
      }
      if ((room.battleMap.hazardZones || []).length > 0) {
        triggerHazardZonesForCombatant(io, room, movedCmbPost, 'enter');
      }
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
        const prevSize = token.sizeInCells || 1;
        Object.assign(token, payload.patch);
        // Re-snap center coordinate when footprint size changes (e.g. 1x1 -> 2x2) to prevent half-cell offset!
        if (
          payload.patch?.sizeInCells !== undefined &&
          payload.patch.sizeInCells !== prevSize &&
          payload.patch.x === undefined &&
          payload.patch.y === undefined
        ) {
          const g = Math.max(16, room.battleMap.gridSize || 64);
          token.sizeInCells = Math.max(1, Math.min(4, Math.round(payload.patch.sizeInCells)));
          token.x = snapTokenCoordToGrid5e(token.x, token.sizeInCells, g);
          token.y = snapTokenCoordToGrid5e(token.y, token.sizeInCells, g);
        }
      } else {
        // V24 Security: PL token:update may only edit safe cosmetic fields (blocks teleport/resize/hide bypass!)
        const p = payload.patch || {};
        if (p.name !== undefined) token.name = p.name;
        if (p.label !== undefined) token.label = p.label;
        if (p.color !== undefined) token.color = p.color;
        if (p.avatarUrl !== undefined) token.avatarUrl = p.avatarUrl;
      }
      roomManager.markDirty(room.roomCode);
      io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });
      if (isTokenVisibleToPl(token, room.battleMap)) {
        io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(token) });
      } else {
        io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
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
    roomManager.markDirty(room.roomCode);
    io.to(dmChannel(room.roomCode)).emit('token:upserted', { token });

    if (!isTokenVisibleToPl(token, room.battleMap)) {
      // Completely remove hidden or fog-obscured token from PL clients
      io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
    } else {
      // Reveal sanitized token to PL clients
      io.to(plChannel(room.roomCode)).emit('token:upserted', { token: sanitizeTokenForPl(token) });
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
      roomManager.markDirty(room.roomCode);

      io.to(dmChannel(room.roomCode)).emit('token:moved', {
        tokenId: token.id,
        x: token.x,
        y: token.y,
      });
      if (isTokenVisibleToPl(token, room.battleMap)) {
        io.to(plChannel(room.roomCode)).emit('token:moved', {
          tokenId: token.id,
          x: token.x,
          y: token.y,
        });
      }

      const tpCmb = findCombatantForToken(token, room.combat.combatants);
      if (tpCmb) {
        releaseOutOfReachGrapples(io, room, tpCmb.id);
        if ((room.battleMap.hazardZones || []).length > 0) {
          triggerHazardZonesForCombatant(io, room, tpCmb, 'enter');
        }
      }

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

    const wasVisibleToPl = isTokenVisibleToPl(token, room.battleMap);
    room.battleMap.tokens.splice(idx, 1);
    roomManager.markDirty(room.roomCode);
    io.to(dmChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
    if (wasVisibleToPl) {
      io.to(plChannel(room.roomCode)).emit('token:removed', { tokenId: token.id });
    }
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

  // V25: Persistent Map Hazard Zones (Web, Grease, Spirit Guardians, Darkness, Silence, Wall of Fire)
  socket.on(
    'map:add-hazard-zone',
    (
      payload: { zone: Omit<MapHazardZone, 'id'> & { id?: string }; linkConcentration?: boolean },
      ack?: (res: { ok: boolean; zoneId?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.zone) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      if (session.role !== 'DM') {
        const ownedPc = room.combat.combatants.find(
          (c) => c.type === 'pc' && c.ownerClientId === session.clientId
        );
        if (!ownedPc) {
          socket.emit('error:toast', { message: '你尚未在先攻表中拥有己方角色，无法创建持续领域' });
          ack?.({ ok: false });
          return;
        }
        if (
          payload.zone.casterCombatantId &&
          !canSessionControlCombatant(session, room, payload.zone.casterCombatantId)
        ) {
          socket.emit('error:toast', { message: '无权以他人角色身份创建持续领域' });
          ack?.({ ok: false });
          return;
        }
        const existingPlZones = (room.battleMap.hazardZones || []).filter(
          (z) => z.casterCombatantId === ownedPc.id
        );
        if (existingPlZones.length >= 3) {
          socket.emit('error:toast', { message: '每名玩家同时最多维持 3 个持续领域' });
          ack?.({ ok: false });
          return;
        }
      }
      const zone: MapHazardZone = {
        ...payload.zone,
        id: payload.zone.id || `hz-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        sizeFt: Math.max(5, Math.min(120, Math.round(payload.zone.sizeFt || 20))),
        ...(payload.zone.saveDc !== undefined
          ? { saveDc: Math.max(5, Math.min(30, Math.round(payload.zone.saveDc))) }
          : {}),
      };
      if (!room.battleMap.hazardZones) room.battleMap.hazardZones = [];
      room.battleMap.hazardZones.push(zone);
      if (payload.linkConcentration && zone.casterCombatantId) {
        if (!canSessionControlCombatant(session, room, zone.casterCombatantId)) {
          socket.emit('error:toast', { message: '无权修改他人角色的专注状态' });
          ack?.({ ok: false });
          return;
        }
        const caster = room.combat.combatants.find((c) => c.id === zone.casterCombatantId);
        if (caster) {
          clearConcentrationLinks(io, room, caster, `改施新专注领域【${zone.name}】`);
          if (!caster.conditions.includes('专注')) {
            caster.conditions = [...caster.conditions, '专注'];
          }
          caster.concentrationLinks = [
            { targetCombatantId: caster.id, condition: '场地', hazardZoneId: zone.id },
          ];
          broadcastCombat(io, room);
        }
      }
      if (zone.silences) {
        resyncSilenceZones(io, room);
      }
      broadcastMapPatch(io, room);
      appendLog(io, room, {
        id: `hz-add-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: Date.now(),
        kind: 'system',
        visibility: 'public',
        senderName: zone.casterName || session.nickname,
        senderRole: session.role,
        content: `🌀 战场上生成了持续领域【${zone.name}】（${zone.sizeFt} 尺${
          zone.difficultTerrain ? ' · 困难地形' : ''
        }${zone.silences ? ' · 魔法沉默' : ''}${zone.blocksSight ? ' · 重度遮蔽' : ''}）！`,
      });
      ack?.({ ok: true, zoneId: zone.id });
    }
  );

  socket.on(
    'map:remove-hazard-zone',
    (payload: { zoneId: string }, ack?: (res: { ok: boolean }) => void) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx || !payload?.zoneId) {
        ack?.({ ok: false });
        return;
      }
      const { room, session } = ctx;
      const zones = room.battleMap.hazardZones || [];
      const found = zones.find((z) => z.id === payload.zoneId);
      if (!found) {
        ack?.({ ok: false });
        return;
      }
      const caster = found.casterCombatantId
        ? room.combat.combatants.find((c) => c.id === found.casterCombatantId)
        : undefined;
      if (session.role !== 'DM' && caster?.ownerClientId !== session.clientId) {
        ack?.({ ok: false });
        return;
      }
      room.battleMap.hazardZones = zones.filter((z) => z.id !== payload.zoneId);
      if (found.silences) {
        resyncSilenceZones(io, room);
      }
      broadcastMap(io, room);
      ack?.({ ok: true });
    }
  );
}
