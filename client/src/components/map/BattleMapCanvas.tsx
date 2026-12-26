import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Grid,
  Hand,
  ImagePlus,
  Magnet,
  Maximize2,
  MousePointer2,
  Plus,
  Ruler,
  SlidersHorizontal,
  Swords,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildStatBlockFromEntity,
  calcTokenDistanceFt,
  calcTokenMoveCostFt,
  createDefaultTurnEconomy,
  findCombatantForToken,
  findSrdMonsterById,
  findTokenForCombatant,
  HEALTH_TIER_META,
  isCombatantDead,
  isTargetAllyOf,
  isTokenInsideAoeTemplate,
  resolveMonsterStatBlock,
  type AoeTemplateGeometry,
  type MapToken,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { compressImageFile } from '../../utils/imageCompress';

type MapTool = 'select' | 'target' | 'pan' | 'ruler' | 'ping';

const WORLD_W = 1600;
const WORLD_H = 1040;

export const BattleMapCanvas: React.FC = () => {
  const {
    battleMap,
    combat,
    mapPings,
    role,
    clientId,
    members,
    character,
    selectedTargetIds,
    toggleSelectedTarget,
    clearSelectedTargets,
    aoePlacement,
    setAoePlacement,
    pendingTeleport,
    setPendingTeleport,
    cancelPendingTeleport,
    dmMoveMode,
    setDmMoveMode,
    setBestiaryModalOpen,
    module,
    pushToast,
  } = useVttStore();
  const socket = getSocket();

  const viewportRef = useRef<HTMLDivElement>(null);
  const mapUploadRef = useRef<HTMLInputElement>(null);
  const mapMenuRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<MapTool>('select');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);

  useEffect(() => {
    if (!mapMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (mapMenuRef.current && !mapMenuRef.current.contains(e.target as Node)) {
        setMapMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMapMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mapMenuOpen]);
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 32, y: 24 });

  // Panning state
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);

  // Token dragging state
  const [draggingToken, setDraggingToken] = useState<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    freeDrag?: boolean;
  } | null>(null);
  const lastMoveEmitRef = useRef(0);

  // Ruler state (works in ruler tool OR right-click drag on empty map!)
  const [ruler, setRuler] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Context menu for tokens
  const [contextMenu, setContextMenu] = useState<{
    token: MapToken;
    clientX: number;
    clientY: number;
  } | null>(null);

  // BG3 Interactive AoE cursor in world coordinates
  const [aoeCursor, setAoeCursor] = useState<{ x: number; y: number } | null>(null);
  // V21: Misty Step / Teleport cursor in world coordinates
  const [tpCursor, setTpCursor] = useState<{ x: number; y: number } | null>(null);

  const gridSize = battleMap?.gridSize || 64;

  // Compute live AoE template geometry & covered combatants whenever aoePlacement is active
  const aoeState = (() => {
    if (!aoePlacement || !battleMap) return null;
    const pxPerFt = gridSize / 5;
    const actorCmb = aoePlacement.actorCombatantId
      ? combat.combatants.find((c) => c.id === aoePlacement.actorCombatantId)
      : undefined;
    const actorTok = actorCmb
      ? findTokenForCombatant(actorCmb, battleMap.tokens)
      : undefined;

    const fallbackX = actorTok ? actorTok.x + gridSize * 2 : WORLD_W / 2;
    const fallbackY = actorTok ? actorTok.y : WORLD_H / 2;
    const cursorX = aoeCursor ? aoeCursor.x : fallbackX;
    const cursorY = aoeCursor ? aoeCursor.y : fallbackY;

    let originX = cursorX;
    let originY = cursorY;
    let angleRad = 0;

    if (aoePlacement.originMode === 'self' && actorTok) {
      originX = actorTok.x;
      originY = actorTok.y;
      angleRad = Math.atan2(cursorY - originY, cursorX - originX);
    } else if (actorTok && aoePlacement.castRangeFt > 0) {
      const maxPx = aoePlacement.castRangeFt * pxPerFt;
      const dx = cursorX - actorTok.x;
      const dy = cursorY - actorTok.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxPx && dist > 0) {
        originX = actorTok.x + (dx / dist) * maxPx;
        originY = actorTok.y + (dy / dist) * maxPx;
      }
      angleRad = Math.atan2(originY - actorTok.y, originX - actorTok.x);
    }

    const geom: AoeTemplateGeometry = {
      shape: aoePlacement.shape,
      sizeFt: aoePlacement.sizeFt,
      originMode: aoePlacement.originMode,
      originX,
      originY,
      angleRad,
    };

    const coveredIds: string[] = [];
    const coveredNames: string[] = [];
    for (const tok of battleMap.tokens) {
      if (tok.isHidden && role !== 'DM') continue;
      const cmb = findCombatantForToken(tok, combat.combatants);
      if (!cmb) continue;
      if (aoePlacement.excludeCaster && cmb.id === aoePlacement.actorCombatantId) continue;
      if (actorCmb && aoePlacement.dispositionFilter) {
        if (aoePlacement.dispositionFilter === 'enemy' && isTargetAllyOf(actorCmb, cmb)) continue;
        if (aoePlacement.dispositionFilter === 'ally' && !isTargetAllyOf(actorCmb, cmb)) continue;
        if (
          aoePlacement.dispositionFilter === 'ally_other' &&
          (cmb.id === actorCmb.id || !isTargetAllyOf(actorCmb, cmb))
        ) {
          continue;
        }
      }
      if (
        aoePlacement.dispositionFilter !== 'ally' &&
        cmb.type === 'monster' &&
        isCombatantDead(cmb)
      ) {
        continue;
      }
      if (isTokenInsideAoeTemplate(tok, geom, gridSize)) {
        if (!coveredIds.includes(cmb.id)) {
          if (!aoePlacement.maxTargets || coveredIds.length < aoePlacement.maxTargets) {
            coveredIds.push(cmb.id);
            coveredNames.push(cmb.name);
          }
        }
      }
    }

    return {
      geom,
      actorTok,
      castRangePx: aoePlacement.castRangeFt * pxPerFt,
      sizePx: aoePlacement.sizeFt * pxPerFt,
      coveredIds,
      coveredNames,
    };
  })();

  const confirmAoePlacement = () => {
    if (!aoePlacement || !aoeState) return;
    const ids = aoeState.coveredIds;
    const geom = aoeState.geom;
    const cb = aoePlacement.onConfirm;
    setAoePlacement(null);
    setAoeCursor(null);
    // Sync captured AoE targets into selectedTargetIds for visual clarity
    clearSelectedTargets();
    ids.forEach((id) => toggleSelectedTarget(id, true));
    cb(ids, geom);
  };

  // V21: Compute live Misty Step / Teleport preview geometry & occupancy check
  const teleportState = (() => {
    if (!pendingTeleport || !battleMap) return null;
    const tok = battleMap.tokens.find((t) => t.id === pendingTeleport.tokenId);
    if (!tok) return null;
    const size = Math.max(1, tok.sizeInCells || 1);
    const half = (size * gridSize) / 2;
    const rawPt = tpCursor || { x: tok.x, y: tok.y };
    const destX = Math.max(half, Math.min(WORLD_W - half, Math.round((rawPt.x - half) / gridSize) * gridSize + half));
    const destY = Math.max(half, Math.min(WORLD_H - half, Math.round((rawPt.y - half) / gridSize) * gridSize + half));
    const distPx = Math.hypot(destX - tok.x, destY - tok.y);
    const distFt = Math.round((distPx / gridSize) * 5);
    const outOfRange = distFt > pendingTeleport.maxDistanceFt + 2;

    const destColMin = Math.floor((destX - half + 1) / gridSize);
    const destColMax = destColMin + size - 1;
    const destRowMin = Math.floor((destY - half + 1) / gridSize);
    const destRowMax = destRowMin + size - 1;
    const blocker = battleMap.tokens.find((other) => {
      if (other.id === tok.id) return false;
      if (other.isHidden && role !== 'DM') return false;
      const otherCmb = findCombatantForToken(other, combat.combatants);
      if (otherCmb && otherCmb.type === 'monster' && isCombatantDead(otherCmb)) return false;
      const oSize = Math.max(1, other.sizeInCells || 1);
      const oHalf = (oSize * gridSize) / 2;
      const oColMin = Math.floor((other.x - oHalf + 1) / gridSize);
      const oColMax = oColMin + oSize - 1;
      const oRowMin = Math.floor((other.y - oHalf + 1) / gridSize);
      const oRowMax = oRowMin + oSize - 1;
      return !(
        destColMax < oColMin ||
        destColMin > oColMax ||
        destRowMax < oRowMin ||
        destRowMin > oRowMax
      );
    });

    return {
      tok,
      destX,
      destY,
      distFt,
      radiusPx: (pendingTeleport.maxDistanceFt / 5) * gridSize,
      outOfRange,
      blockerName: blocker?.name,
      valid: !outOfRange && !blocker,
    };
  })();

  const confirmTeleport = () => {
    if (!pendingTeleport || !teleportState) return;
    if (teleportState.outOfRange) {
      pushToast(`🚫 目标格距离 ${teleportState.distFt} 尺，超出 ${pendingTeleport.maxDistanceFt} 尺瞬移范围！`, 'error');
      return;
    }
    if (teleportState.blockerName) {
      pushToast(`🚫 目标格已被【${teleportState.blockerName}】占据，请选择未占据的空地！`, 'error');
      return;
    }
    socket.emit(
      'token:teleport',
      {
        tokenId: pendingTeleport.tokenId,
        x: teleportState.destX,
        y: teleportState.destY,
        maxDistanceFt: pendingTeleport.maxDistanceFt,
        spellName: pendingTeleport.sourceSpellName,
      },
      (res: { ok: boolean; distanceFt?: number; error?: string }) => {
        if (res?.ok) {
          pushToast(`✨ 【${pendingTeleport.sourceSpellName}】瞬移成功（${res.distanceFt ?? teleportState.distFt} 尺，免移动力、免借机）！`, 'gold');
          setPendingTeleport(null);
          setTpCursor(null);
        } else {
          pushToast(`🚫 ${res?.error || '瞬移失败'}`, 'error');
        }
      }
    );
  };

  // Keyboard shortcuts: R = ruler, V = select, H = pan, Esc = cancel AoE or Teleport placement
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useVttStore.getState().pendingTeleport) {
        useVttStore.getState().cancelPendingTeleport();
        setTpCursor(null);
        return;
      }
      if (e.key === 'Escape' && useVttStore.getState().aoePlacement) {
        useVttStore.getState().setAoePlacement(null);
        setAoeCursor(null);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key.toLowerCase() === 'r') setTool((t) => (t === 'ruler' ? 'select' : 'ruler'));
      if (e.key.toLowerCase() === 'p') setTool((t) => (t === 'ping' ? 'select' : 'ping'));
      if (e.key.toLowerCase() === 'v') setTool('select');
      if (e.key.toLowerCase() === 'h') setTool('pan');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close context menu on global click
  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const snapCoord = (val: number, sizeInCells: number) => {
    if (!snapToGrid) return Math.round(val);
    const half = (sizeInCells * gridSize) / 2;
    const cellOrigin = Math.round((val - half) / gridSize) * gridSize;
    return Math.round(cellOrigin + half);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom((z) => Math.max(0.35, Math.min(2.2, Number((z + delta).toFixed(2)))));
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    setContextMenu(null);

    // V21 Misty Step / Teleport Mode: Left-click teleports, Right-click cancels & refunds!
    if (pendingTeleport) {
      e.preventDefault();
      if (e.button === 2) {
        cancelPendingTeleport();
        setTpCursor(null);
        return;
      }
      if (e.button === 0) {
        confirmTeleport();
        return;
      }
    }

    // BG3 AoE Placement Mode: Left-click confirms, Right-click cancels!
    if (aoePlacement) {
      e.preventDefault();
      if (e.button === 2) {
        setAoePlacement(null);
        setAoeCursor(null);
        pushToast('已取消范围模板瞄准', 'info');
        return;
      }
      if (e.button === 0) {
        confirmAoePlacement();
        return;
      }
    }

    // Right-click drag on empty map activates instant 5ft ruler!
    if (e.button === 2) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      return;
    }

    // Alt + Left-click OR Ping tool sends a tactical radar ping to all players!
    if (e.button === 0 && (e.altKey || tool === 'ping')) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      socket.emit('map:ping', { x: pt.x, y: pt.y });
      return;
    }

    if (e.button === 1 || tool === 'pan' || (tool === 'select' && e.button === 0)) {
      panStartRef.current = {
        mx: e.clientX,
        my: e.clientY,
        px: pan.x,
        py: pan.y,
      };
      return;
    }

    if (tool === 'ruler' && e.button === 0) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  // Compute live combat movement preview (for PL on own turn AND DM in 规则移动 mode without Ctrl!)
  const plDragMovePreview = (() => {
    if (!draggingToken || !draggingToken.moved || !battleMap) return null;
    if (draggingToken.freeDrag) return null;
    if (combat.combatants.length === 0 || combat.activeTurnIndex < 0) return null;
    const active = combat.combatants[combat.activeTurnIndex];
    if (!active) return null;
    const token = battleMap.tokens.find((t) => t.id === draggingToken.id);
    if (!token) return null;
    if (role === 'DM') {
      const tokCmb = findCombatantForToken(token, combat.combatants);
      if (!tokCmb || tokCmb.id !== active.id) return null;
    }
    const size = token.sizeInCells || 1;
    const previewX = snapCoord(draggingToken.x, size);
    const previewY = snapCoord(draggingToken.y, size);
    const moveEval = calcTokenMoveCostFt(
      draggingToken.startX,
      draggingToken.startY,
      previewX,
      previewY,
      gridSize,
      active.conditions
    );
    const eco =
      active.turnEconomy ||
      createDefaultTurnEconomy(
        active.type === 'monster' ? active.statBlock?.speed || 30 : character.speed || 30
      );
    const remaining = eco.movementRemaining;
    const overBudget = Boolean(moveEval.immobilizedReason) || moveEval.costFt > remaining;
    return {
      startX: draggingToken.startX,
      startY: draggingToken.startY,
      previewX,
      previewY,
      costFt: moveEval.costFt,
      remaining,
      afterRemaining: Math.max(0, remaining - (Number.isFinite(moveEval.costFt) ? moveEval.costFt : 0)),
      isCrawling: moveEval.isCrawling,
      immobilizedReason: moveEval.immobilizedReason,
      overBudget,
    };
  })();

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (pendingTeleport) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setTpCursor(pt);
      return;
    }
    if (aoePlacement) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setAoeCursor(pt);
      return;
    }

    if (draggingToken) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const nextX = pt.x - draggingToken.offsetX;
      const nextY = pt.y - draggingToken.offsetY;
      const moved =
        draggingToken.moved ||
        Math.hypot(nextX - draggingToken.startX, nextY - draggingToken.startY) > 6;
      setDraggingToken({ ...draggingToken, x: nextX, y: nextY, moved });

      // During active combat in Rule Mode (PL or DM without Ctrl/Free Mode), validate & deduct on drop!
      const isRuleCombatMove =
        !draggingToken.freeDrag && combat.combatants.length > 0 && combat.activeTurnIndex >= 0;
      if (moved && !isRuleCombatMove) {
        const now = Date.now();
        if (now - lastMoveEmitRef.current > 45) {
          lastMoveEmitRef.current = now;
          socket.emit('token:move', {
            tokenId: draggingToken.id,
            x: Math.round(nextX),
            y: Math.round(nextY),
            dmFreeMode: role === 'DM' && Boolean(draggingToken.freeDrag),
          });
        }
      }
      return;
    }

    if (ruler) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (panStartRef.current) {
      const dx = e.clientX - panStartRef.current.mx;
      const dy = e.clientY - panStartRef.current.my;
      setPan({ x: panStartRef.current.px + dx, y: panStartRef.current.py + dy });
    }
  };

  const lockTargetByToken = (token: MapToken, multi: boolean) => {
    const matched = findCombatantForToken(token, combat.combatants);
    if (matched) {
      if (role === 'PL' && matched.type === 'monster' && isCombatantDead(matched)) {
        pushToast(`💀 【${matched.name}】已阵亡，无需锁定`, 'info');
        return;
      }
      toggleSelectedTarget(matched.id, multi);
      const willBeSelected = multi
        ? !selectedTargetIds.includes(matched.id)
        : !(selectedTargetIds.length === 1 && selectedTargetIds[0] === matched.id);
      pushToast(
        willBeSelected
          ? `🎯 已锁定目标：【${matched.name}】${multi ? '（多目标 AoE 模式）' : ''}`
          : `已取消锁定【${matched.name}】`,
        'gold'
      );
      return;
    }

    // If DM clicks a PC token whose player hasn't joined initiative yet, auto-pull them into combat & target!
    if (role === 'DM' && token.kind === 'PC' && token.ownerClientId) {
      socket.emit(
        'combat:add-all-online-pcs',
        { clientId: token.ownerClientId },
        (res: { ok: boolean; combatantId?: string }) => {
          if (res?.ok && res.combatantId) {
            toggleSelectedTarget(res.combatantId, multi);
            pushToast(`🎯 已将【${token.name}】拉入先攻并锁定为目标！`, 'gold');
          } else {
            pushToast(`【${token.name}】尚未入战，请先将其加入先攻追踪器`, 'warn');
          }
        }
      );
      return;
    }
    pushToast(`【${token.name}】尚未加入先攻追踪器，无法锁定为战斗目标`, 'warn');
  };

  const handleCanvasMouseUp = (e: React.MouseEvent) => {
    if (draggingToken) {
      const token = battleMap?.tokens.find((t) => t.id === draggingToken.id);
      if (draggingToken.moved) {
        if (plDragMovePreview?.overBudget) {
          pushToast(
            plDragMovePreview.immobilizedReason
              ? `🚫 无法移动：${plDragMovePreview.immobilizedReason}`
              : `🚫 移动距离 ${plDragMovePreview.costFt} 尺${plDragMovePreview.isCrawling ? '（倒地爬行×2）' : ''} 超出剩余移动力（${plDragMovePreview.remaining} 尺）！`,
            'error'
          );
          setDraggingToken(null);
          return;
        }
        const size = token?.sizeInCells || 1;
        const finalX = snapCoord(draggingToken.x, size);
        const finalY = snapCoord(draggingToken.y, size);
        socket.emit('token:move', {
          tokenId: draggingToken.id,
          x: finalX,
          y: finalY,
          dmRuleMode: role === 'DM' && !draggingToken.freeDrag,
          dmFreeMode: role === 'DM' && Boolean(draggingToken.freeDrag),
        });
      } else if (token) {
        // Click without drag: DM clicking a PC token (or anyone Shift-clicking) immediately targets!
        const activeCmb =
          combat.activeTurnIndex >= 0 ? combat.combatants[combat.activeTurnIndex] : undefined;
        if (e.shiftKey || (role === 'DM' && activeCmb?.type === 'monster' && token.kind === 'PC')) {
          lockTargetByToken(token, e.shiftKey);
        }
      }
      setDraggingToken(null);
    }
    panStartRef.current = null;
    if (ruler) {
      setRuler(null);
    }
  };

  const handleTokenMouseDown = (e: React.MouseEvent, token: MapToken) => {
    if (aoePlacement) {
      // Clicking on a token while aiming an AoE template confirms placement right there!
      e.stopPropagation();
      e.preventDefault();
      if (e.button === 2) {
        setAoePlacement(null);
        setAoeCursor(null);
      } else if (e.button === 0) {
        confirmAoePlacement();
      }
      return;
    }

    e.stopPropagation();
    setContextMenu(null);

    if (e.button === 2) {
      e.preventDefault();
      setContextMenu({ token, clientX: e.clientX, clientY: e.clientY });
      return;
    }

    if (tool === 'ruler') {
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler({ x1: token.x, y1: token.y, x2: pt.x, y2: pt.y });
      return;
    }

    if (tool === 'target' || e.shiftKey) {
      lockTargetByToken(token, e.shiftKey);
      return;
    }

    const canMove =
      role === 'DM' || (token.kind === 'PC' && (!token.ownerClientId || token.ownerClientId === clientId));
    if (!canMove) {
      // BG3 UX: PL left-clicking a monster/NPC token directly locks it as target!
      lockTargetByToken(token, e.shiftKey);
      return;
    }

    // Strict turn check for PL token dragging during active combat!
    const isDmFreeDrag = role === 'DM' && (dmMoveMode === 'free' || e.ctrlKey);
    if (role === 'PL' && combat.combatants.length > 0 && combat.activeTurnIndex >= 0) {
      const active = combat.combatants[combat.activeTurnIndex];
      const tokCmb = findCombatantForToken(token, combat.combatants);
      const isMyTurn =
        Boolean(active) &&
        (active.ownerClientId === clientId || (tokCmb && tokCmb.id === active.id));
      if (!isMyTurn) {
        pushToast(`⏳ 当前是【${active?.name || '他人'}】的回合，仅可在自己的回合移动棋子`, 'warn');
        return;
      }
      const eco = active.turnEconomy || createDefaultTurnEconomy(character.speed || 30);
      if (eco.movementRemaining <= 0) {
        pushToast('🚫 本回合剩余移动力已为 0（可使用疾走增加移动力）', 'error');
        return;
      }
    } else if (
      role === 'DM' &&
      !isDmFreeDrag &&
      combat.combatants.length > 0 &&
      combat.activeTurnIndex >= 0
    ) {
      // DM in 规则移动 mode (not holding Ctrl): enforce active monster turn, alive check, & remaining movement!
      const active = combat.combatants[combat.activeTurnIndex];
      const tokCmb = findCombatantForToken(token, combat.combatants);
      // Allow clicking a PC token during a monster's turn to target it directly (without drag)
      if (tokCmb && tokCmb.type === 'monster' && (tokCmb.hp ?? 0) <= 0) {
        pushToast(`💀 【${tokCmb.name}】已阵亡，规则模式下无法移动（按住 Ctrl 或切至自由场控可调整）`, 'warn');
        return;
      }
      if (tokCmb && active && tokCmb.id !== active.id) {
        if (active.type === 'monster' && token.kind === 'PC') {
          lockTargetByToken(token, e.shiftKey);
          return;
        }
        pushToast(
          `⏳ 当前是【${active.name}】的回合（规则模式仅可移动当前行动单位；按住 Ctrl 或切至「自由场控」可自由调整）`,
          'warn'
        );
        return;
      }
      if (active && tokCmb && tokCmb.id === active.id) {
        const eco = active.turnEconomy || createDefaultTurnEconomy(active.statBlock?.speed || 30);
        if (eco.movementRemaining <= 0) {
          pushToast(
            `🚫 【${active.name}】本回合剩余移动力已为 0（可点击疾走，或按住 Ctrl 自由调整）`,
            'error'
          );
          return;
        }
      }
    }

    const pt = screenToWorld(e.clientX, e.clientY);
    setDraggingToken({
      id: token.id,
      x: token.x,
      y: token.y,
      startX: token.x,
      startY: token.y,
      offsetX: pt.x - token.x,
      offsetY: pt.y - token.y,
      moved: false,
      freeDrag: isDmFreeDrag,
    });
  };

  const handleUploadMap = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1800, 0.84);
      socket.emit('map:update-config', {
        name: file.name.replace(/\.[^.]+$/, ''),
        imageUrl: dataUrl,
      });
      pushToast('地图底图已上传并同步给全员！', 'gold');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '图片上传失败', 'error');
    }
  };

  const myExistingPcToken =
    role !== 'DM'
      ? battleMap?.tokens.find((t) => t.kind === 'PC' && t.ownerClientId === clientId)
      : undefined;

  const handleQuickAddMyPcToken = () => {
    if (myExistingPcToken) {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (rect) {
        setPan({
          x: Math.round(rect.width / 2 - myExistingPcToken.x * zoom),
          y: Math.round(rect.height / 2 - myExistingPcToken.y * zoom),
        });
      }
      pushToast(
        `📍 已为你居中定位角色棋子【${myExistingPcToken.name}】（每名玩家最多放置 1 枚角色棋子）`,
        'info'
      );
      return;
    }

    socket.emit(
      'token:add',
      {
        token: {
          name: character.name,
          kind: 'PC',
          ownerClientId: clientId,
          x: Math.round(gridSize * 3.5),
          y: Math.round(gridSize * 5.5),
          sizeInCells: character.wildShapeForm?.sizeInCells || 1,
          color: '#d97706',
          isHidden: false,
          label: character.name.slice(0, 2),
        },
      },
      (res?: { ok: boolean; error?: string }) => {
        if (res?.ok !== false) {
          pushToast(`已将【${character.name}】棋子放到战棋地图`, 'gold');
        }
      }
    );
  };

  // Compute 5e distance for ruler (1 cell = 5 ft)
  const rulerStats = ruler
    ? (() => {
        const dxCells = Math.abs(ruler.x2 - ruler.x1) / gridSize;
        const dyCells = Math.abs(ruler.y2 - ruler.y1) / gridSize;
        const dnd5eCells = Math.round(Math.max(dxCells, dyCells) * 10) / 10;
        const euclidCells = Math.round(Math.hypot(dxCells, dyCells) * 10) / 10;
        const feet5e = Math.round(Math.max(dxCells, dyCells)) * 5;
        const feetExact = Math.round(euclidCells * 5);
        return { dnd5eCells, feet5e, feetExact };
      })()
    : null;

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-obsidian-950">
      {/* Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700/80 bg-obsidian-900/95 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Tool Mode Switch */}
          <div className="inline-flex rounded-lg border border-obsidian-700 bg-obsidian-950 p-0.5">
            <button
              type="button"
              onClick={() => setTool('select')}
              title="选择与拖拽棋子 (V)；PL 左键敌方/Shift+点击任意棋子可直接锁目标"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'select' ? 'bg-gold-500/20 text-gold-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              选择
            </button>
            <button
              type="button"
              onClick={() => setTool('target')}
              title="锁目标模式：点击任意棋子锁定单目标，Shift+点击多选 AoE 目标"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'target' ? 'bg-crimson-700/70 text-rose-100' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              锁目标
            </button>
            <button
              type="button"
              onClick={() => setTool('pan')}
              title="平移地图 (H)"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'pan' ? 'bg-gold-500/20 text-gold-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              平移
            </button>
            <button
              type="button"
              onClick={() => setTool('ruler')}
              title="5尺测距工具 (R 或空白处右键拖拽)"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'ruler' ? 'bg-gold-500/20 text-gold-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              测距(R)
            </button>
            <button
              type="button"
              onClick={() => setTool('ping')}
              title="地图信号打点通知全员 (P 或 Alt+左键)"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'ping' ? 'bg-gold-500/20 text-gold-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              打点(P)
            </button>
          </div>

          {/* Add Token */}
          <button
            type="button"
            onClick={handleQuickAddMyPcToken}
            title={
              myExistingPcToken
                ? '你在地图上已有角色棋子，点击立即居中定位'
                : '将你的角色棋子放置到战棋地图（每名玩家最多 1 枚）'
            }
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            <Plus className="h-3.5 w-3.5" />
            {myExistingPcToken ? '定位己方棋子' : '放置己方棋子'}
          </button>

          {role === 'DM' && (
            <>
              <button
                type="button"
                onClick={() => setBestiaryModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-crimson-500/50 bg-crimson-900/40 px-2.5 py-1 font-semibold text-rose-200 hover:bg-crimson-700/50"
              >
                <Plus className="h-3.5 w-3.5" />
                添加怪物/NPC
              </button>
              <input
                ref={mapUploadRef}
                type="file"
                accept="image/*"
                onChange={handleUploadMap}
                className="hidden"
              />
            </>
          )}
        </div>

        {/* Right Controls: Compact Map Settings & View Dropdown */}
        <div ref={mapMenuRef} className="relative flex items-center gap-1.5">
          {role === 'DM' && (
            <button
              type="button"
              onClick={() => setDmMoveMode(dmMoveMode === 'rules' ? 'free' : 'rules')}
              title="点击切换 DM 移动模式（规则移动 / 自由场控）"
              className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                dmMoveMode === 'free'
                  ? 'border-gold-400/60 bg-gold-500/20 text-gold-200'
                  : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
              }`}
            >
              {dmMoveMode === 'free' ? '👑 自由场控' : '⚔️ 规则移动'}
            </button>
          )}
          <span className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-[11px] text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setMapMenuOpen((v) => !v)}
            title="展开地图视角、网格、吸附与底图上传设置"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition ${
              mapMenuOpen
                ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                : 'border-obsidian-700 bg-obsidian-950 text-slate-300 hover:border-gold-500/40 hover:text-gold-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            地图设置 ▾
          </button>

          {mapMenuOpen && (
            <div className="absolute right-0 top-9 z-40 w-64 space-y-2.5 rounded-xl border border-gold-500/45 bg-obsidian-950 p-3 text-xs shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">棋子吸附网格</span>
                <button
                  type="button"
                  onClick={() => setSnapToGrid((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                    snapToGrid
                      ? 'border-gold-500/50 bg-gold-500/20 text-gold-200'
                      : 'border-obsidian-700 bg-obsidian-900 text-slate-400'
                  }`}
                >
                  <Magnet className="h-3 w-3" />
                  {snapToGrid ? '已开启' : '已关闭'}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-300">画布缩放</span>
                <div className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
                    className="p-1 text-slate-300 hover:text-gold-300"
                    title="缩小"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-10 text-center font-mono text-[11px] text-slate-200">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                    className="p-1 text-slate-300 hover:text-gold-300"
                    title="放大"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(0.85);
                      setPan({ x: 32, y: 24 });
                    }}
                    className="p-1 text-slate-400 hover:text-gold-300"
                    title="重置视角"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {role === 'DM' && battleMap && (
                <div className="space-y-1 border-t border-obsidian-800 pt-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1 text-slate-300">
                      <Grid className="h-3.5 w-3.5 text-slate-400" />
                      网格大小 (1格=5尺)
                    </span>
                    <span className="font-mono text-gold-300">{gridSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={32}
                    max={120}
                    step={4}
                    value={gridSize}
                    onChange={(e) =>
                      socket.emit('map:update-config', { gridSize: Number(e.target.value) })
                    }
                    className="w-full accent-gold-400"
                  />
                </div>
              )}

              {role === 'DM' && (
                <button
                  type="button"
                  onClick={() => {
                    mapUploadRef.current?.click();
                    setMapMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-gold-500/45 bg-gold-500/15 py-1.5 font-semibold text-gold-200 hover:bg-gold-500/25"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  上传本地地图底图
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* DM Free Move Mode Notice Banner */}
      {role === 'DM' && dmMoveMode === 'free' && !aoePlacement && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-500/50 bg-gold-500/15 px-3 py-1.5 text-xs text-gold-200">
          <span className="font-bold">
            👑 自由场控模式：可自由调整任意棋子位置
          </span>
          <button
            type="button"
            onClick={() => setDmMoveMode('rules')}
            className="rounded-md border border-emerald-400/60 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/35"
          >
            切回 ⚔️ 规则移动
          </button>
        </div>
      )}

      {/* V21 Misty Step / Teleport Interactive Banner */}
      {pendingTeleport && teleportState && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-purple-400/80 bg-gradient-to-r from-purple-950/95 via-obsidian-900 to-sky-950/90 px-3 py-2 text-xs shadow-lg">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-purple-500/30 px-2 py-0.5 font-extrabold text-purple-200 animate-pulse">
              ✨ 瞬移选点中
            </span>
            <span className="font-bold text-white">{pendingTeleport.sourceSpellName}</span>
            <span className="text-slate-300">
              （左键点击紫色 {pendingTeleport.maxDistanceFt} 尺范围内任意空地瞬移 · 免移动力、免借机 · 右键/Esc 取消）
            </span>
            <span
              className={`rounded-lg border px-2 py-0.5 font-mono font-bold ${
                teleportState.valid
                  ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
                  : 'border-rose-400/60 bg-crimson-900/60 text-rose-200'
              }`}
            >
              {teleportState.blockerName
                ? `❌ 已被【${teleportState.blockerName}】占据`
                : teleportState.outOfRange
                  ? `❌ 超出射程 (${teleportState.distFt}/${pendingTeleport.maxDistanceFt} 尺)`
                  : `✅ 可瞬移 · ${teleportState.distFt} 尺`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelPendingTeleport();
              setTpCursor(null);
            }}
            className="rounded-lg border border-obsidian-600 bg-obsidian-900 px-3 py-1 font-bold text-slate-200 hover:border-rose-400 hover:text-rose-200"
          >
            取消并退回消耗 (Esc)
          </button>
        </div>
      )}

      {/* BG3 Interactive AoE Placement Top Banner */}
      {aoePlacement && aoeState && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-amber-400/80 bg-gradient-to-r from-crimson-950/95 via-obsidian-900 to-amber-950/90 px-3 py-2 text-xs shadow-lg">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-amber-500/25 px-2 py-0.5 font-extrabold text-amber-200 animate-pulse">
              🎯 范围瞄准中
            </span>
            <span className="font-bold text-white">{aoePlacement.label}</span>
            <span className="text-slate-300">
              （{aoePlacement.originMode === 'self' ? '移动鼠标旋转方向' : '移动鼠标定位中心'} · 左键确认施放 · 右键/Esc取消）
            </span>
            <span className="rounded-lg border border-rose-400/60 bg-crimson-900/60 px-2 py-0.5 font-bold text-rose-100">
              当前覆盖 {aoeState.coveredIds.length} 个目标
              {aoeState.coveredNames.length > 0 ? `：${aoeState.coveredNames.join('、')}` : '（范围空）'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={confirmAoePlacement}
              className="rounded-lg bg-gold-400 px-3 py-1 font-extrabold text-obsidian-950 hover:bg-gold-300"
            >
              确认施放 ({aoeState.coveredIds.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setAoePlacement(null);
                setAoeCursor(null);
              }}
              className="rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1 text-slate-300 hover:text-white"
            >
              取消 (Esc)
            </button>
          </div>
        </div>
      )}

      {/* Map Name & Hint Bar */}
      <div className="flex items-center justify-between border-b border-obsidian-800 bg-obsidian-950/90 px-3 py-1 text-[11px] text-slate-400">
        <span className="truncate font-semibold text-slate-300">
          当前地图：{battleMap?.name || '加载中...'}
        </span>
        <span className="hidden sm:inline">
          提示：滚轮缩放 · <strong className="text-rose-300">点击敌方/Shift+点击多选锁目标</strong> ·{' '}
          <strong className="text-gold-400">Alt+左键打点</strong> ·{' '}
          <strong className="text-gold-400">右键拖拽测距</strong>
          {role === 'DM' && ' · 右键棋子隐藏/加先攻'}
        </span>
      </div>

      {/* Interactive Viewport */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onMouseDown={handleCanvasMouseDown}
        onMouseMove={handleCanvasMouseMove}
        onMouseUp={handleCanvasMouseUp}
        onMouseLeave={handleCanvasMouseUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative flex-1 overflow-hidden select-none ${
          tool === 'ruler' || tool === 'target'
            ? 'cursor-crosshair'
            : tool === 'pan'
              ? 'cursor-grab'
              : 'cursor-default'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.12) 1px, transparent 0)',
          backgroundSize: '24px 24px',
        }}
      >
        {/* Transformed World Stage */}
        <div
          style={{
            width: WORLD_W,
            height: WORLD_H,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="relative rounded-xl border border-gold-600/30 bg-obsidian-900 shadow-2xl"
        >
          {/* Background Map Image */}
          {battleMap?.imageUrl && (
            <img
              src={battleMap.imageUrl}
              alt={battleMap.name}
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full rounded-xl object-contain object-left-top"
            />
          )}

          {/* Tactical Square Grid Overlay */}
          {battleMap?.showGrid !== false && (
            <div
              className="pointer-events-none absolute inset-0 rounded-xl"
              style={{
                backgroundImage: `linear-gradient(to right, rgba(226, 190, 88, ${battleMap?.gridOpacity ?? 0.3}) 1px, transparent 1px),
                  linear-gradient(to bottom, rgba(226, 190, 88, ${battleMap?.gridOpacity ?? 0.3}) 1px, transparent 1px)`,
                backgroundSize: `${gridSize}px ${gridSize}px`,
              }}
            />
          )}

          {/* Tokens Layer */}
          {(battleMap?.tokens || []).map((token) => {
            const isDragging = draggingToken?.id === token.id;
            const posX = isDragging ? draggingToken.x : token.x;
            const posY = isDragging ? draggingToken.y : token.y;
            const diameter = Math.max(32, token.sizeInCells * gridSize - 8);
            const linkedCmbForStyle = findCombatantForToken(token, combat.combatants);
            const isDeadMonster = Boolean(
              linkedCmbForStyle &&
                linkedCmbForStyle.type === 'monster' &&
                isCombatantDead(linkedCmbForStyle)
            );
            const hasFaerieFire = Boolean(linkedCmbForStyle?.conditions?.includes('妖火'));
            const isInvisibleGhost = Boolean(
              linkedCmbForStyle?.conditions?.includes('隐形') && !hasFaerieFire
            );

            return (
              <div
                key={token.id}
                onMouseDown={(e) => handleTokenMouseDown(e, token)}
                style={{
                  left: posX,
                  top: posY,
                  width: diameter,
                  height: diameter,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`group absolute flex cursor-grab items-center justify-center rounded-full border-2 shadow-lg transition-all active:cursor-grabbing ${
                  isDeadMonster
                    ? 'border-slate-600 opacity-45 grayscale'
                    : token.isHidden
                      ? 'border-dashed border-purple-300 opacity-55'
                      : isInvisibleGhost
                        ? 'border-dashed border-cyan-300/90 opacity-50 ring-1 ring-cyan-400/55'
                        : hasFaerieFire
                          ? 'border-fuchsia-300 ring-2 ring-fuchsia-400/75'
                          : token.kind === 'PC'
                            ? 'border-gold-300 shadow-gold'
                            : token.kind === 'Monster'
                              ? 'border-rose-400'
                              : 'border-sky-300'
                } ${isDragging ? 'z-30 ring-4 ring-gold-400/50' : 'z-10 hover:z-20'}`}
              >
                <div
                  style={{ backgroundColor: token.color }}
                  className="flex h-full w-full items-center justify-center overflow-hidden rounded-full"
                >
                  {token.avatarUrl ? (
                    <img
                      src={token.avatarUrl}
                      alt={token.name}
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-bold text-white drop-shadow text-xs">
                      {token.label || token.name.slice(0, 2)}
                    </span>
                  )}
                </div>

                {/* Dead Corpse Overlay Badge */}
                {isDeadMonster && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-base font-extrabold text-rose-300">
                    💀
                  </span>
                )}

                {/* Hidden Badge for DM */}
                {token.isHidden && role === 'DM' && (
                  <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-purple-700 text-white shadow">
                    <EyeOff className="h-3 w-3" />
                  </span>
                )}

                {/* Invisible Ghost Badge (5e Invisibility visual indicator) */}
                {isInvisibleGhost && !isDeadMonster && (
                  <span
                    title="隐形状态（常规视觉不可见：攻击优势 / 被攻击劣势 / 离开触及免借机）"
                    className="pointer-events-none absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-cyan-300/70 bg-cyan-950/90 text-[10px] shadow"
                  >
                    👻
                  </span>
                )}

                {/* Linked Combatant Health Bar, BG3 Target Reticle Ring & 5e Distance Badge */}
                {(() => {
                  const matchedCmb = findCombatantForToken(token, combat.combatants);
                  if (!matchedCmb) return null;
                  const isTargeted = selectedTargetIds.includes(matchedCmb.id);
                  const isInAoePreview = Boolean(aoeState?.coveredIds.includes(matchedCmb.id));
                  const tier = HEALTH_TIER_META[matchedCmb.healthTier] || HEALTH_TIER_META.healthy;
                  const pct =
                    role !== 'DM' && matchedCmb.type === 'monster'
                      ? tier.barPercent
                      : Math.min(
                          100,
                          Math.max(
                            0,
                            ((matchedCmb.hp ?? 0) / Math.max(1, matchedCmb.maxHp ?? 1)) * 100
                          )
                        );
                  let distFt: number | null = null;
                  if (isTargeted && battleMap) {
                    const actorCmb =
                      role === 'DM'
                        ? combat.activeTurnIndex >= 0
                          ? combat.combatants[combat.activeTurnIndex]
                          : undefined
                        : combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId);
                    const actorTok = actorCmb
                      ? findTokenForCombatant(actorCmb, battleMap.tokens)
                      : undefined;
                    if (actorTok && actorTok.id !== token.id) {
                      distFt = calcTokenDistanceFt(actorTok, token, gridSize);
                    }
                  }
                  return (
                    <>
                      {isInAoePreview && (
                        <span className="pointer-events-none absolute -inset-2.5 rounded-full border-2 border-amber-300 bg-amber-400/20 shadow-[0_0_20px_rgba(251,191,36,0.85)] animate-pulse" />
                      )}
                      {isTargeted && !isInAoePreview && (
                        <>
                          <span className="pointer-events-none absolute -inset-2 rounded-full border-2 border-dashed border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.65)] animate-pulse" />
                          {distFt !== null && (
                            <span className="pointer-events-none absolute -top-7 whitespace-nowrap rounded-md border border-rose-400/70 bg-obsidian-950/95 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-rose-200 shadow">
                              🎯 {distFt}尺
                            </span>
                          )}
                        </>
                      )}
                      <div className="pointer-events-none absolute -top-2.5 h-1.5 w-full overflow-hidden rounded-full border border-obsidian-950 bg-obsidian-950/90">
                        <div
                          className={`h-full transition-all ${tier.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </>
                  );
                })()}

                {/* Nameplate */}
                <div className="pointer-events-none absolute -bottom-5 whitespace-nowrap rounded bg-obsidian-950/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100 border border-obsidian-700/80 shadow">
                  {token.name}
                </div>
              </div>
            );
          })}

          {/* Map Pings Layer */}
          {mapPings.map((ping) => (
            <div
              key={ping.id}
              style={{ left: ping.x, top: ping.y, transform: 'translate(-50%, -50%)' }}
              className="pointer-events-none absolute z-40 flex items-center justify-center"
            >
              <span
                style={{ borderColor: ping.color }}
                className="absolute h-16 w-16 rounded-full border-4 opacity-80 animate-ping"
              />
              <span
                style={{ backgroundColor: ping.color }}
                className="h-3.5 w-3.5 rounded-full shadow-lg"
              />
              <span className="absolute -bottom-6 whitespace-nowrap rounded bg-obsidian-950/90 px-2 py-0.5 text-[11px] font-bold text-gold-300 border border-gold-500/40 shadow">
                {ping.senderName} 标记此处
              </span>
            </div>
          ))}

          {/* BG3 Interactive 5e AoE Template SVG Overlay */}
          {aoePlacement && aoeState && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-35"
            >
              {/* Max Cast Range Circle around Caster (for point-targeted spheres/cubes) */}
              {aoePlacement.originMode === 'point' && aoeState.actorTok && aoeState.castRangePx > 0 && (
                <circle
                  cx={aoeState.actorTok.x}
                  cy={aoeState.actorTok.y}
                  r={aoeState.castRangePx}
                  fill="rgba(56, 189, 248, 0.04)"
                  stroke="rgba(56, 189, 248, 0.45)"
                  strokeWidth={2 / zoom}
                  strokeDasharray={`${10 / zoom} ${8 / zoom}`}
                />
              )}

              {/* Sphere / Aura Circle */}
              {(aoeState.geom.shape === 'sphere' || aoeState.geom.shape === 'aura') && (
                <circle
                  cx={aoeState.geom.originX}
                  cy={aoeState.geom.originY}
                  r={aoeState.sizePx}
                  fill="rgba(239, 68, 68, 0.22)"
                  stroke="#fbbf24"
                  strokeWidth={3 / zoom}
                  strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                />
              )}

              {/* Point-centered Cube */}
              {aoeState.geom.shape === 'cube' && aoeState.geom.originMode === 'point' && (
                <rect
                  x={aoeState.geom.originX - aoeState.sizePx / 2}
                  y={aoeState.geom.originY - aoeState.sizePx / 2}
                  width={aoeState.sizePx}
                  height={aoeState.sizePx}
                  fill="rgba(168, 85, 247, 0.22)"
                  stroke="#e879f9"
                  strokeWidth={3 / zoom}
                  strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                />
              )}

              {/* Self-anchored Directional Cube (e.g. Thunderwave 15ft cube) */}
              {aoeState.geom.shape === 'cube' && aoeState.geom.originMode === 'self' && (
                <g
                  transform={`translate(${aoeState.geom.originX}, ${aoeState.geom.originY}) rotate(${(aoeState.geom.angleRad * 180) / Math.PI})`}
                >
                  <rect
                    x={0}
                    y={-aoeState.sizePx / 2}
                    width={aoeState.sizePx}
                    height={aoeState.sizePx}
                    fill="rgba(56, 189, 248, 0.22)"
                    stroke="#38bdf8"
                    strokeWidth={3 / zoom}
                    strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                  />
                </g>
              )}

              {/* 5e Cone (60° sector from caster origin, e.g. Burning Hands 15ft / Fire Breath 30ft) */}
              {aoeState.geom.shape === 'cone' && (() => {
                const r = aoeState.sizePx;
                const a1 = aoeState.geom.angleRad - Math.PI / 6;
                const a2 = aoeState.geom.angleRad + Math.PI / 6;
                const x1 = aoeState.geom.originX + Math.cos(a1) * r;
                const y1 = aoeState.geom.originY + Math.sin(a1) * r;
                const x2 = aoeState.geom.originX + Math.cos(a2) * r;
                const y2 = aoeState.geom.originY + Math.sin(a2) * r;
                const d = `M ${aoeState.geom.originX} ${aoeState.geom.originY} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`;
                return (
                  <path
                    d={d}
                    fill="rgba(249, 115, 22, 0.25)"
                    stroke="#fb923c"
                    strokeWidth={3 / zoom}
                    strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                  />
                );
              })()}
            </svg>
          )}

          {/* V21 Misty Step / Teleport 30ft Arcane Range Overlay */}
          {pendingTeleport && teleportState && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-40"
            >
              <circle
                cx={teleportState.tok.x}
                cy={teleportState.tok.y}
                r={teleportState.radiusPx}
                fill="rgba(168, 85, 247, 0.12)"
                stroke="#c084fc"
                strokeWidth={3 / zoom}
                strokeDasharray={`${10 / zoom} ${6 / zoom}`}
              />
              <line
                x1={teleportState.tok.x}
                y1={teleportState.tok.y}
                x2={teleportState.destX}
                y2={teleportState.destY}
                stroke={teleportState.valid ? '#c084fc' : '#f43f5e'}
                strokeWidth={3 / zoom}
                strokeDasharray={`${6 / zoom} ${4 / zoom}`}
              />
              <rect
                x={teleportState.destX - ((teleportState.tok.sizeInCells || 1) * gridSize) / 2}
                y={teleportState.destY - ((teleportState.tok.sizeInCells || 1) * gridSize) / 2}
                width={(teleportState.tok.sizeInCells || 1) * gridSize}
                height={(teleportState.tok.sizeInCells || 1) * gridSize}
                rx={8 / zoom}
                fill={teleportState.valid ? 'rgba(192, 132, 252, 0.32)' : 'rgba(244, 63, 94, 0.32)'}
                stroke={teleportState.valid ? '#e9d5ff' : '#fda4af'}
                strokeWidth={2.5 / zoom}
              />
              <g transform={`translate(${teleportState.destX}, ${teleportState.destY - 26 / zoom})`}>
                <rect
                  x={-72 / zoom}
                  y={-13 / zoom}
                  width={144 / zoom}
                  height={24 / zoom}
                  rx={6 / zoom}
                  fill="#0b0d14"
                  stroke={teleportState.valid ? '#c084fc' : '#f43f5e'}
                  strokeWidth={1.6 / zoom}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={teleportState.valid ? '#e9d5ff' : '#fda4af'}
                  fontSize={11 / zoom}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {teleportState.blockerName
                    ? '格子被占据'
                    : teleportState.outOfRange
                      ? `超距 ${teleportState.distFt}尺`
                      : `✨ 瞬移 ${teleportState.distFt}尺`}
                </text>
              </g>
            </svg>
          )}

          {/* PL Combat Movement Trajectory Line & Live Cost Bubble */}
          {plDragMovePreview && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-40"
            >
              <line
                x1={plDragMovePreview.startX}
                y1={plDragMovePreview.startY}
                x2={plDragMovePreview.previewX}
                y2={plDragMovePreview.previewY}
                stroke={plDragMovePreview.overBudget ? '#f43f5e' : '#38bdf8'}
                strokeWidth={3.5 / zoom}
                strokeDasharray={`${8 / zoom} ${5 / zoom}`}
              />
              <circle
                cx={plDragMovePreview.startX}
                cy={plDragMovePreview.startY}
                r={5 / zoom}
                fill={plDragMovePreview.overBudget ? '#f43f5e' : '#38bdf8'}
              />
              <circle
                cx={plDragMovePreview.previewX}
                cy={plDragMovePreview.previewY}
                r={6 / zoom}
                fill="none"
                stroke={plDragMovePreview.overBudget ? '#f43f5e' : '#38bdf8'}
                strokeWidth={2.5 / zoom}
              />
              <g
                transform={`translate(${(plDragMovePreview.startX + plDragMovePreview.previewX) / 2}, ${
                  (plDragMovePreview.startY + plDragMovePreview.previewY) / 2 - 22 / zoom
                })`}
              >
                <rect
                  x={-96 / zoom}
                  y={-15 / zoom}
                  width={192 / zoom}
                  height={28 / zoom}
                  rx={7 / zoom}
                  fill="#090b10"
                  stroke={plDragMovePreview.overBudget ? '#f43f5e' : '#38bdf8'}
                  strokeWidth={1.8 / zoom}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={plDragMovePreview.overBudget ? '#fda4af' : '#bae6fd'}
                  fontSize={12 / zoom}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {plDragMovePreview.immobilizedReason
                    ? '移速为 0（不可移动）'
                    : plDragMovePreview.overBudget
                      ? `超额！需 ${plDragMovePreview.costFt}尺 / 剩 ${plDragMovePreview.remaining}尺`
                      : `移动 ${plDragMovePreview.costFt}尺${plDragMovePreview.isCrawling ? '(爬行×2)' : ''} · 剩 ${plDragMovePreview.afterRemaining}尺`}
                </text>
              </g>
            </svg>
          )}

          {/* 5ft Distance Ruler SVG Overlay */}
          {ruler && rulerStats && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-40"
            >
              <line
                x1={ruler.x1}
                y1={ruler.y1}
                x2={ruler.x2}
                y2={ruler.y2}
                stroke="#f3d98b"
                strokeWidth={3 / zoom}
                strokeDasharray={`${8 / zoom} ${6 / zoom}`}
              />
              <circle cx={ruler.x1} cy={ruler.y1} r={5 / zoom} fill="#f3d98b" />
              <circle cx={ruler.x2} cy={ruler.y2} r={5 / zoom} fill="#f3d98b" />
              <g
                transform={`translate(${(ruler.x1 + ruler.x2) / 2}, ${(ruler.y1 + ruler.y2) / 2 - 18 / zoom})`}
              >
                <rect
                  x={-72 / zoom}
                  y={-15 / zoom}
                  width={144 / zoom}
                  height={28 / zoom}
                  rx={6 / zoom}
                  fill="#090b10"
                  stroke="#e2be58"
                  strokeWidth={1.5 / zoom}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#f3d98b"
                  fontSize={13 / zoom}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {rulerStats.feet5e} 尺 ({Math.round(rulerStats.dnd5eCells)} 格)
                </text>
              </g>
            </svg>
          )}
        </div>
      </div>

      {/* Token Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.clientX, top: contextMenu.clientY }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 rounded-xl border border-gold-500/40 bg-obsidian-900 p-1.5 text-xs shadow-2xl"
        >
          <div className="border-b border-obsidian-700 px-2.5 py-1.5 font-bold text-gold-300 truncate">
            {contextMenu.token.name}
          </div>

          {(() => {
            const matchedCmb = findCombatantForToken(contextMenu.token, combat.combatants);
            const isTargeted = matchedCmb ? selectedTargetIds.includes(matchedCmb.id) : false;
            if (!matchedCmb && !(role === 'DM' && contextMenu.token.kind === 'PC' && contextMenu.token.ownerClientId)) {
              return null;
            }
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    lockTargetByToken(contextMenu.token, false);
                    setContextMenu(null);
                  }}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-bold text-rose-300 hover:bg-obsidian-800"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {isTargeted
                    ? '取消锁定此目标'
                    : matchedCmb
                      ? '锁定为当前目标'
                      : '拉入先攻并锁定为目标'}
                </button>
                {matchedCmb && (
                  <button
                    type="button"
                    onClick={() => {
                      lockTargetByToken(contextMenu.token, true);
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-obsidian-800"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {isTargeted ? '从多目标(AoE)移出' : '加入多目标(AoE)列表'}
                  </button>
                )}
              </>
            );
          })()}

          {role === 'DM' && (
            <>
              <button
                type="button"
                onClick={() => {
                  socket.emit('token:toggle-visibility', {
                    tokenId: contextMenu.token.id,
                    isHidden: !contextMenu.token.isHidden,
                  });
                  setContextMenu(null);
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-obsidian-800"
              >
                {contextMenu.token.isHidden ? (
                  <>
                    <Eye className="h-3.5 w-3.5 text-emerald-400" />
                    对所有玩家显形
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5 text-purple-400" />
                    隐藏棋子
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const tok = contextMenu.token;
                  if (tok.kind === 'PC') {
                    const matchedMember = tok.ownerClientId
                      ? members.find((m) => m.clientId === tok.ownerClientId)
                      : members.find(
                          (m) =>
                            m.role === 'PL' &&
                            (m.characterSummary?.name === tok.name || m.nickname === tok.name)
                        );
                    const sum = matchedMember?.characterSummary;
                    socket.emit('combat:add-combatant', {
                      name: sum?.name || tok.name,
                      type: 'pc',
                      ownerClientId: matchedMember?.clientId || tok.ownerClientId,
                      initBonus: sum?.initBonus ?? 0,
                      hp: sum?.hp ?? 10,
                      maxHp: sum?.maxHp ?? 10,
                      ac: sum?.ac ?? 12,
                      speed: sum?.speed ?? 30,
                      rollNow: true,
                      isHidden: false,
                    });
                    pushToast(
                      `已将玩家角色【${sum?.name || tok.name}】（HP ${sum?.hp ?? '?'}/${sum?.maxHp ?? '?'} · AC ${sum?.ac ?? '?'}）加入先攻并掷骰！`,
                      'gold'
                    );
                    setContextMenu(null);
                    return;
                  }

                  const srdPreset = findSrdMonsterById(tok.monsterPresetId);
                  const modEnt = tok.entityId
                    ? module?.entities.find((e) => e.id === tok.entityId)
                    : module?.entities.find(
                        (e) =>
                          e.name === tok.name ||
                          e.name === tok.name.replace(/\s*#?\d+\s*$/, '').trim()
                      );
                  const resolvedSb =
                    srdPreset
                      ? { ...srdPreset, name: tok.name }
                      : modEnt
                        ? buildStatBlockFromEntity(modEnt)
                        : resolveMonsterStatBlock({
                            id: tok.id,
                            name: tok.name,
                          });
                  socket.emit('combat:add-combatant', {
                    name: tok.name,
                    type: tok.kind === 'NPC' ? 'npc' : 'monster',
                    entityId: tok.entityId,
                    initBonus: resolvedSb.initBonus,
                    hp: resolvedSb.hp,
                    maxHp: resolvedSb.hp,
                    ac: resolvedSb.ac,
                    speed: resolvedSb.speed,
                    statBlock: resolvedSb,
                    rollNow: true,
                    isHidden: tok.isHidden,
                  });
                  pushToast(
                    `已按 5e 图鉴数据将【${tok.name}】（HP ${resolvedSb.hp} / AC ${resolvedSb.ac}）加入先攻并掷骰`,
                    'gold'
                  );
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-gold-300 hover:bg-obsidian-800"
              >
                <Swords className="h-3.5 w-3.5" />
                一键加入先攻并掷骰
              </button>

              <div className="my-1 flex items-center justify-between px-2.5 py-1 text-[11px] text-slate-400">
                <span>体型</span>
                <div className="flex gap-1">
                  {[1, 2, 3].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        socket.emit('token:update', {
                          tokenId: contextMenu.token.id,
                          patch: { sizeInCells: sz },
                        });
                        setContextMenu(null);
                      }}
                      className={`rounded px-1.5 py-0.5 font-mono ${
                        contextMenu.token.sizeInCells === sz
                          ? 'bg-gold-500 text-obsidian-950 font-bold'
                          : 'bg-obsidian-800 text-slate-300 hover:bg-obsidian-700'
                      }`}
                    >
                      {sz}×{sz}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {(role === 'DM' || contextMenu.token.ownerClientId === clientId) && (
            <button
              type="button"
              onClick={() => {
                socket.emit('token:remove', { tokenId: contextMenu.token.id });
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-crimson-900/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              移除此棋子
            </button>
          )}
        </div>
      )}
    </div>
  );
};
