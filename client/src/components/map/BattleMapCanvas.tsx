import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookOpen,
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
  calcRulerDistance5e,
  calcTokenDistance3dFt,
  calcTokenDistanceFt,
  calcTokenMoveCostFt,
  createDefaultTurnEconomy,
  evaluateCompanionEligibility5e,
  FACTION_META,
  findCombatantForToken,
  findSrdMonsterById,
  findTokenForCombatant,
  getEffectiveFaction,
  isCombatantDead,
  isCombatantHostileToParty,
  isTargetAllyOf,
  isTokenInsideAoeTemplate,
  resolveMonsterStatBlock,
  snapTokenCoordToGrid5e,
  type AmbientLightLevel,
  type AoeTemplateGeometry,
  type Combatant,
  type FactionType,
  type MapToken,
  type MapWallKind,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { compressImageFile } from '../../utils/imageCompress';
import { FogOfWarCanvas } from './FogOfWarCanvas';
import { MapTokenItem } from './MapTokenItem';

type MapTool =
  | 'select'
  | 'target'
  | 'pan'
  | 'ruler'
  | 'ping'
  | 'draw'
  | 'fog-reveal'
  | 'fog-hide'
  | 'terrain-add'
  | 'terrain-erase'
  | 'wall-draw'
  | 'trap-place';

type RulerShape = 'distance' | 'sphere' | 'cone' | 'cube' | 'line';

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
    characterBuilt,
    canPlFreeEdit,
    setActiveTab,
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
  } = useVttStore(
    useShallow((s) => ({
      battleMap: s.battleMap,
      combat: s.combat,
      mapPings: s.mapPings,
      role: s.role,
      clientId: s.clientId,
      members: s.members,
      character: s.character,
      characterBuilt: s.characterBuilt,
      canPlFreeEdit: s.canPlFreeEdit,
      setActiveTab: s.setActiveTab,
      selectedTargetIds: s.selectedTargetIds,
      toggleSelectedTarget: s.toggleSelectedTarget,
      clearSelectedTargets: s.clearSelectedTargets,
      aoePlacement: s.aoePlacement,
      setAoePlacement: s.setAoePlacement,
      pendingTeleport: s.pendingTeleport,
      setPendingTeleport: s.setPendingTeleport,
      cancelPendingTeleport: s.cancelPendingTeleport,
      dmMoveMode: s.dmMoveMode,
      setDmMoveMode: s.setDmMoveMode,
      setBestiaryModalOpen: s.setBestiaryModalOpen,
      module: s.module,
      pushToast: s.pushToast,
    }))
  );
  const socket = getSocket();

  const viewportRef = useRef<HTMLDivElement>(null);
  const mapUploadRef = useRef<HTMLInputElement>(null);
  const mapMenuRef = useRef<HTMLDivElement>(null);
  const layerMenuRef = useRef<HTMLDivElement>(null);
  const tacticalMenuRef = useRef<HTMLDivElement>(null);
  const companionMenuRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<MapTool>('select');
  const [rulerShape, setRulerShape] = useState<RulerShape>('distance');
  const [rulerVariant, setRulerVariant] = useState<'standard' | '5-10-5'>('standard');
  const [drawColor, setDrawColor] = useState('#f59e0b');
  const [brushRadius, setBrushRadius] = useState(1);
  const [activeStroke, setActiveStroke] = useState<Array<{ x: number; y: number }> | null>(null);
  const [wallDraftKind, setWallDraftKind] = useState<MapWallKind>('wall');
  const [wallDrawingLine, setWallDrawingLine] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [trapDraft, setTrapDraft] = useState({
    name: '隐蔽落石陷阱',
    detectDc: 14,
    disarmDc: 14,
    saveAbility: 'dex' as 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha',
    saveDc: 13,
    damageExpr: '2d6',
    damageType: '穿刺',
  });
  const paintActiveRef = useRef(false);
  const paintedCellsRef = useRef<Set<string>>(new Set());
  const pendingPaintBatchRef = useRef<string[]>([]);
  const pendingPaintToolRef = useRef<MapTool | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const latestPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const [mapImgError, setMapImgError] = useState(false);
  const [companionMenuOpen, setCompanionMenuOpen] = useState(false);
  const [tacticalMenuOpen, setTacticalMenuOpen] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);

  useEffect(() => {
    if (!mapMenuOpen && !layerMenuOpen && !tacticalMenuOpen && !companionMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (mapMenuOpen && mapMenuRef.current && !mapMenuRef.current.contains(t)) {
        setMapMenuOpen(false);
      }
      if (layerMenuOpen && layerMenuRef.current && !layerMenuRef.current.contains(t)) {
        setLayerMenuOpen(false);
      }
      if (tacticalMenuOpen && tacticalMenuRef.current && !tacticalMenuRef.current.contains(t)) {
        setTacticalMenuOpen(false);
      }
      if (companionMenuOpen && companionMenuRef.current && !companionMenuRef.current.contains(t)) {
        setCompanionMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMapMenuOpen(false);
        setLayerMenuOpen(false);
        setTacticalMenuOpen(false);
        setCompanionMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mapMenuOpen, layerMenuOpen, tacticalMenuOpen, companionMenuOpen]);
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 32, y: 24 });

  // Fog Undo stack (up to 10 snapshots) & Deleted Token 30s Undo slot
  const fogHistoryRef = useRef<string[][]>([]);
  const [fogUndoCount, setFogUndoCount] = useState(0);
  const [lastDeletedToken, setLastDeletedToken] = useState<MapToken | null>(null);
  const deletedTokenTimerRef = useRef<number | null>(null);

  const pushFogUndoSnapshot = useCallback(() => {
    const curCells = useVttStore.getState().battleMap?.fog?.revealedCells || [];
    fogHistoryRef.current = [...fogHistoryRef.current.slice(-9), [...curCells]];
    setFogUndoCount(fogHistoryRef.current.length);
  }, []);

  const handleUndoFog = useCallback(() => {
    const prev = fogHistoryRef.current.pop();
    setFogUndoCount(fogHistoryRef.current.length);
    if (!prev) {
      pushToast('没有可撤销的迷雾操作', 'info');
      return;
    }
    socket.emit('map:update-fog', { enabled: true, setCells: prev });
    pushToast('↩️ 已撤销上一步战争迷雾涂抹', 'gold');
  }, [socket, pushToast]);

  useEffect(() => {
    if (role !== 'DM') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (
          (tool === 'fog-reveal' || tool === 'fog-hide') &&
          fogHistoryRef.current.length > 0
        ) {
          e.preventDefault();
          handleUndoFog();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [role, tool, handleUndoFog]);

  useEffect(() => {
    fogHistoryRef.current = [];
    setFogUndoCount(0);
  }, [battleMap?.id]);

  useEffect(() => {
    return () => {
      if (deletedTokenTimerRef.current) window.clearTimeout(deletedTokenTimerRef.current);
    };
  }, []);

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
  const [gridSizeDraft, setGridSizeDraft] = useState<number>(gridSize);
  const gridSizeTimerRef = useRef<number | null>(null);
  useEffect(() => {
    setGridSizeDraft(gridSize);
  }, [gridSize]);
  useEffect(() => {
    return () => {
      if (gridSizeTimerRef.current) window.clearTimeout(gridSizeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setMapImgError(false);
  }, [battleMap?.imageUrl]);

  const fitMapToViewport = useCallback(() => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 120 || rect.height < 120) {
      setZoom(0.85);
      setPan({ x: 32, y: 24 });
      return;
    }
    const pad = 28;
    const fitZoom = Math.min((rect.width - pad * 2) / WORLD_W, (rect.height - pad * 2) / WORLD_H);
    const nextZoom = Math.max(0.35, Math.min(1.25, Number(fitZoom.toFixed(2))));
    const nextPanX = Math.round((rect.width - WORLD_W * nextZoom) / 2);
    const nextPanY = Math.round((rect.height - WORLD_H * nextZoom) / 2);
    setZoom(nextZoom);
    setPan({ x: nextPanX, y: nextPanY });
  }, []);

  // Scene / Map switch hygiene: clear all transient tools/cursors & auto-fit viewport so PLs never land in blank void!
  useEffect(() => {
    if (!battleMap?.id) return;
    setDraggingToken(null);
    setRuler(null);
    setContextMenu(null);
    setActiveStroke(null);
    setWallDrawingLine(null);
    setAoeCursor(null);
    setTpCursor(null);
    setMapImgError(false);
    paintActiveRef.current = false;
    paintedCellsRef.current.clear();
    pendingPaintBatchRef.current = [];
    pendingPaintToolRef.current = null;
    panStartRef.current = null;
    fitMapToViewport();
  }, [battleMap?.id, fitMapToViewport]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const combatantByTokenId = useMemo(() => {
    const map = new Map<string, Combatant>();
    for (const tok of battleMap?.tokens || []) {
      const matched = findCombatantForToken(tok, combat.combatants);
      if (matched) map.set(tok.id, matched);
    }
    return map;
  }, [battleMap?.tokens, combat.combatants]);

  // Compute live AoE template geometry & covered combatants whenever aoePlacement is active
  const aoeState = useMemo(() => {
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
      widthFt: aoePlacement.widthFt,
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
  }, [aoePlacement, battleMap, combat.combatants, aoeCursor, gridSize, role]);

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
    return snapTokenCoordToGrid5e(val, sizeInCells, gridSize);
  };

  const snapRulerPoint = (pt: { x: number; y: number }, shape: RulerShape) => {
    if (!snapToGrid) return { x: Math.round(pt.x), y: Math.round(pt.y) };
    // PHB p.204: AoE templates anchor on grid intersections; distance/line anchor on grid cell centers
    if (shape === 'sphere' || shape === 'cube' || shape === 'cone') {
      return {
        x: Math.round(pt.x / gridSize) * gridSize,
        y: Math.round(pt.y / gridSize) * gridSize,
      };
    }
    return {
      x: Math.floor(pt.x / gridSize) * gridSize + gridSize / 2,
      y: Math.floor(pt.y / gridSize) * gridSize + gridSize / 2,
    };
  };

  const zoomAroundViewportCenter = (delta: number) => {
    const nextZoom = Math.max(0.35, Math.min(2.2, Number((zoom + delta).toFixed(2))));
    if (nextZoom === zoom) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (rect) {
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const worldX = (cx - pan.x) / zoom;
      const worldY = (cy - pan.y) / zoom;
      setPan({
        x: Math.round(cx - worldX * nextZoom),
        y: Math.round(cy - worldY * nextZoom),
      });
    }
    setZoom(nextZoom);
  };

  const flushPendingPaintBatch = (force = false) => {
    const batch = pendingPaintBatchRef.current;
    const paintTool = pendingPaintToolRef.current;
    if (!paintTool || batch.length === 0) return;
    const now = Date.now();
    if (!force && now - lastMoveEmitRef.current < 80) return;
    lastMoveEmitRef.current = now;
    pendingPaintBatchRef.current = [];
    if (paintTool === 'fog-reveal') {
      socket.emit('map:update-fog', { enabled: true, revealCells: batch });
    } else if (paintTool === 'fog-hide') {
      socket.emit('map:update-fog', { enabled: true, hideCells: batch });
    } else if (paintTool === 'terrain-add') {
      socket.emit('map:update-terrain', { addCells: batch });
    } else if (paintTool === 'terrain-erase') {
      socket.emit('map:update-terrain', { removeCells: batch });
    }
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = viewportRef.current?.getBoundingClientRect();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    const nextZoom = Math.max(0.35, Math.min(2.2, Number((zoom + delta).toFixed(2))));
    if (nextZoom === zoom) return;
    if (rect) {
      // Cursor-anchored zoom: keep the world coordinate under the mouse pointer stationary!
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const worldX = (mouseX - pan.x) / zoom;
      const worldY = (mouseY - pan.y) / zoom;
      setPan({
        x: Math.round(mouseX - worldX * nextZoom),
        y: Math.round(mouseY - worldY * nextZoom),
      });
    }
    setZoom(nextZoom);
  };

  const wheelHandlerRef = useRef(handleWheel);
  wheelHandlerRef.current = handleWheel;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const listener = (e: WheelEvent) => wheelHandlerRef.current(e);
    el.addEventListener('wheel', listener, { passive: false });
    return () => el.removeEventListener('wheel', listener);
  }, []);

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
      const pt = snapRulerPoint(screenToWorld(e.clientX, e.clientY), rulerShape);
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

    if (tool === 'draw' && e.button === 0) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      setActiveStroke([pt]);
      return;
    }

    if (role === 'DM' && tool === 'wall-draw' && e.button === 0) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      const sx = snapToGrid ? Math.round(pt.x / gridSize) * gridSize : Math.round(pt.x);
      const sy = snapToGrid ? Math.round(pt.y / gridSize) * gridSize : Math.round(pt.y);
      setWallDrawingLine({ x1: sx, y1: sy, x2: sx, y2: sy });
      return;
    }

    if (role === 'DM' && tool === 'trap-place' && e.button === 0) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      const tx = snapToGrid ? Math.floor(pt.x / gridSize) * gridSize + gridSize / 2 : Math.round(pt.x);
      const ty = snapToGrid ? Math.floor(pt.y / gridSize) * gridSize + gridSize / 2 : Math.round(pt.y);
      socket.emit(
        'map:upsert-trap',
        {
          trap: {
            name: trapDraft.name || '隐藏陷阱',
            x: Math.round(tx),
            y: Math.round(ty),
            radiusCells: 0.7,
            detectDc: trapDraft.detectDc,
            disarmDc: trapDraft.disarmDc,
            saveAbility: trapDraft.saveAbility,
            saveDc: trapDraft.saveDc,
            damageExpr: trapDraft.damageExpr,
            damageType: trapDraft.damageType,
            saveHalfOnSuccess: true,
            revealed: false,
            oneShot: true,
          },
        },
        (res: { ok: boolean }) => {
          if (res?.ok) {
            pushToast(`💣 已埋设隐藏陷阱【${trapDraft.name}】（仅 DM 可见，PL 踩中自动提醒）！`, 'gold');
          }
        }
      );
      return;
    }

    if (
      role === 'DM' &&
      e.button === 0 &&
      (tool === 'fog-reveal' ||
        tool === 'fog-hide' ||
        tool === 'terrain-add' ||
        tool === 'terrain-erase')
    ) {
      e.preventDefault();
      if (tool === 'fog-reveal' || tool === 'fog-hide') {
        pushFogUndoSnapshot();
      }
      paintActiveRef.current = true;
      paintedCellsRef.current = new Set();
      pendingPaintBatchRef.current = [];
      pendingPaintToolRef.current = tool;
      const pt = screenToWorld(e.clientX, e.clientY);
      const gx = Math.floor(pt.x / gridSize);
      const gy = Math.floor(pt.y / gridSize);
      const maxCols = Math.ceil(WORLD_W / gridSize);
      const maxRows = Math.ceil(WORLD_H / gridSize);
      for (let dx = -(brushRadius - 1); dx <= brushRadius - 1; dx++) {
        for (let dy = -(brushRadius - 1); dy <= brushRadius - 1; dy++) {
          const cx = gx + dx;
          const cy = gy + dy;
          if (cx >= 0 && cy >= 0 && cx < maxCols && cy < maxRows) {
            const key = `${cx},${cy}`;
            paintedCellsRef.current.add(key);
            pendingPaintBatchRef.current.push(key);
          }
        }
      }
      flushPendingPaintBatch(true);
      return;
    }

    if (tool === 'ruler' && e.button === 0) {
      const pt = snapRulerPoint(screenToWorld(e.clientX, e.clientY), rulerShape);
      setRuler({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  // Compute live combat movement preview (for PL on own turn AND DM in 规则移动 mode without Ctrl!)
  const plDragMovePreview = useMemo(() => {
    if (!draggingToken || !draggingToken.moved || !battleMap) return null;
    if (draggingToken.freeDrag) return null;
    if (combat.combatants.length === 0 || combat.activeTurnIndex < 0) return null;
    const active = combat.combatants[combat.activeTurnIndex];
    if (!active) return null;
    const token = battleMap.tokens.find((t) => t.id === draggingToken.id);
    if (!token) return null;
    if (role === 'PL' && token.kind === 'Companion') return null;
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
  }, [draggingToken, battleMap, combat.combatants, combat.activeTurnIndex, role, gridSize, snapToGrid, character.speed]);

  const processCanvasPointerMove = (e: { clientX: number; clientY: number }) => {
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

    if (wallDrawingLine) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const sx = snapToGrid ? Math.round(pt.x / gridSize) * gridSize : Math.round(pt.x);
      const sy = snapToGrid ? Math.round(pt.y / gridSize) * gridSize : Math.round(pt.y);
      setWallDrawingLine((prev) => (prev ? { ...prev, x2: sx, y2: sy } : null));
      return;
    }

    if (activeStroke) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const last = activeStroke[activeStroke.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 6) {
        setActiveStroke((prev) => (prev ? [...prev, pt] : null));
      }
      return;
    }

    if (paintActiveRef.current && role === 'DM') {
      const pt = screenToWorld(e.clientX, e.clientY);
      const gx = Math.floor(pt.x / gridSize);
      const gy = Math.floor(pt.y / gridSize);
      const maxCols = Math.ceil(WORLD_W / gridSize);
      const maxRows = Math.ceil(WORLD_H / gridSize);
      for (let dx = -(brushRadius - 1); dx <= brushRadius - 1; dx++) {
        for (let dy = -(brushRadius - 1); dy <= brushRadius - 1; dy++) {
          const cx = gx + dx;
          const cy = gy + dy;
          if (cx >= 0 && cy >= 0 && cx < maxCols && cy < maxRows) {
            const key = `${cx},${cy}`;
            if (!paintedCellsRef.current.has(key)) {
              paintedCellsRef.current.add(key);
              pendingPaintBatchRef.current.push(key);
            }
          }
        }
      }
      flushPendingPaintBatch(false);
      return;
    }

    if (ruler) {
      const pt = snapRulerPoint(screenToWorld(e.clientX, e.clientY), rulerShape);
      setRuler((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (panStartRef.current) {
      const dx = e.clientX - panStartRef.current.mx;
      const dy = e.clientY - panStartRef.current.my;
      setPan({ x: panStartRef.current.px + dx, y: panStartRef.current.py + dy });
    }
  };

  const processMoveRef = useRef(processCanvasPointerMove);
  processMoveRef.current = processCanvasPointerMove;

  // Coalesce high-frequency 120Hz mousemove updates to at most 1 React commit per animation frame
  const handleCanvasMouseMove = (e: { clientX: number; clientY: number }) => {
    latestPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      const pt = latestPointerRef.current;
      if (pt) processMoveRef.current(pt);
    });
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

  const handleCanvasMouseUp = (e: { shiftKey?: boolean }) => {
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
        useVttStore.getState().optimisticMoveToken(draggingToken.id, finalX, finalY);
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
          lockTargetByToken(token, Boolean(e.shiftKey));
        }
      }
      setDraggingToken(null);
    }
    if (wallDrawingLine) {
      if (Math.hypot(wallDrawingLine.x2 - wallDrawingLine.x1, wallDrawingLine.y2 - wallDrawingLine.y1) >= 12) {
        socket.emit('map:add-wall', {
          x1: wallDrawingLine.x1,
          y1: wallDrawingLine.y1,
          x2: wallDrawingLine.x2,
          y2: wallDrawingLine.y2,
          kind: wallDraftKind,
        });
      }
      setWallDrawingLine(null);
    }
    if (activeStroke) {
      if (activeStroke.length >= 2) {
        socket.emit('map:add-drawing', { color: drawColor, width: 3, points: activeStroke });
      }
      setActiveStroke(null);
    }
    if (paintActiveRef.current) {
      flushPendingPaintBatch(true);
    }
    paintActiveRef.current = false;
    paintedCellsRef.current.clear();
    pendingPaintToolRef.current = null;
    panStartRef.current = null;
    if (ruler) {
      setRuler(null);
    }
  };

  // Window-level pointer listeners so dragging / panning / drawing never aborts when cursor leaves viewport
  const mouseMoveRef = useRef(handleCanvasMouseMove);
  mouseMoveRef.current = handleCanvasMouseMove;
  const mouseUpRef = useRef(handleCanvasMouseUp);
  mouseUpRef.current = handleCanvasMouseUp;
  const isPointerActive = Boolean(
    draggingToken || wallDrawingLine || activeStroke || ruler || panStartRef.current || paintActiveRef.current
  );
  useEffect(() => {
    if (!isPointerActive) return;
    const onWinMove = (e: MouseEvent) => mouseMoveRef.current(e);
    const onWinUp = (e: MouseEvent) => mouseUpRef.current(e);
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    };
  }, [isPointerActive]);

  const handleTokenMouseDown = (e: React.MouseEvent, token: MapToken) => {
    if (pendingTeleport) {
      e.stopPropagation();
      e.preventDefault();
      if (e.button === 2) {
        cancelPendingTeleport();
        setTpCursor(null);
      } else if (e.button === 0) {
        confirmTeleport();
      }
      return;
    }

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

    // Pass through to canvas when using drawing, fog, terrain, wall, trap, ping, or pan tools
    if (
      tool === 'draw' ||
      tool === 'fog-reveal' ||
      tool === 'fog-hide' ||
      tool === 'terrain-add' ||
      tool === 'terrain-erase' ||
      tool === 'wall-draw' ||
      tool === 'trap-place' ||
      tool === 'ping' ||
      tool === 'pan'
    ) {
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
      role === 'DM' ||
      ((token.kind === 'PC' || token.kind === 'Companion') &&
        (!token.ownerClientId || token.ownerClientId === clientId));
    if (!canMove) {
      // BG3 UX: PL left-clicking a monster/NPC token directly locks it as target!
      lockTargetByToken(token, e.shiftKey);
      return;
    }

    // Strict turn check for PL PC token dragging during active combat (Companions move freely under PL control)
    const isDmFreeDrag = role === 'DM' && (dmMoveMode === 'free' || e.ctrlKey);
    const isCompanionFreeMove = role === 'PL' && token.kind === 'Companion';
    if (
      role === 'PL' &&
      !isCompanionFreeMove &&
      combat.combatants.length > 0 &&
      combat.activeTurnIndex >= 0
    ) {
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
      freeDrag: isDmFreeDrag || isCompanionFreeMove,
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
    if (role === 'PL' && !characterBuilt) {
      pushToast('🧙 请先通过「引导车卡向导」创建你的人物卡再放置棋子！', 'warn');
      setActiveTab('character');
      return;
    }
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

  // Compute 5e distance for ruler (supports PHB 5ft standard & DMG 5-10-5 alternating diagonal!)
  const rulerStats = ruler
    ? (() => {
        const dxCells = Math.abs(ruler.x2 - ruler.x1) / gridSize;
        const dyCells = Math.abs(ruler.y2 - ruler.y1) / gridSize;
        const { cells, feet } = calcRulerDistance5e(dxCells, dyCells, rulerVariant);
        const renderPx = Math.max(gridSize * 0.5, (feet / 5) * gridSize);
        return { dnd5eCells: cells, feet5e: feet, renderPx };
      })()
    : null;

  const tokenMouseDownRef = useRef(handleTokenMouseDown);
  tokenMouseDownRef.current = handleTokenMouseDown;
  const stableTokenMouseDown = useCallback((e: React.MouseEvent, token: MapToken) => {
    tokenMouseDownRef.current(e, token);
  }, []);

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-obsidian-950">
      {/* Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700/80 bg-obsidian-900/95 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Core Mode Switch */}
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
              <span className="hidden sm:inline">选择</span>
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
              <span className="hidden sm:inline">锁目标</span>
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
              <span className="hidden sm:inline">平移</span>
            </button>
          </div>

          {/* Folded Tactical Tools (Ruler / Ping / Draw) */}
          <div ref={tacticalMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setTacticalMenuOpen((v) => !v)}
              title="测距模板(R)、信号打点(P)、自由画笔标注"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                tool === 'ruler' || tool === 'ping' || tool === 'draw' || tacticalMenuOpen
                  ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-300 hover:border-gold-500/40 hover:text-gold-200'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              {tool === 'ruler'
                ? '测距中'
                : tool === 'ping'
                  ? '打点中'
                  : tool === 'draw'
                    ? '画笔中'
                    : '战术工具'}{' '}
              ▾
            </button>
            {tacticalMenuOpen && (
              <div className="absolute left-0 top-8 z-40 w-44 space-y-1 rounded-xl border border-gold-500/40 bg-obsidian-950 p-1.5 text-xs shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setTool('ruler');
                    setTacticalMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                    tool === 'ruler' ? 'bg-gold-500/20 font-bold text-gold-200' : 'text-slate-200 hover:bg-obsidian-800'
                  }`}
                >
                  <span>📏 测距 / 范围尺</span>
                  <span className="font-mono text-[10px] text-slate-400">R</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTool('ping');
                    setTacticalMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                    tool === 'ping' ? 'bg-gold-500/20 font-bold text-gold-200' : 'text-slate-200 hover:bg-obsidian-800'
                  }`}
                >
                  <span>📍 地图打点信号</span>
                  <span className="font-mono text-[10px] text-slate-400">P</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTool((t) => (t === 'draw' ? 'select' : 'draw'));
                    setTacticalMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                    tool === 'draw' ? 'bg-amber-500/20 font-bold text-amber-200' : 'text-slate-200 hover:bg-obsidian-800'
                  }`}
                >
                  <span>✏️ 自由画笔标注</span>
                </button>
                {(tool === 'ruler' || tool === 'ping' || tool === 'draw') && (
                  <button
                    type="button"
                    onClick={() => {
                      setTool('select');
                      setTacticalMenuOpen(false);
                    }}
                    className="w-full rounded-lg border-t border-obsidian-800 pt-1.5 text-center text-[11px] text-slate-400 hover:text-white"
                  >
                    返回选择模式 (V)
                  </button>
                )}
              </div>
            )}
          </div>

          {tool === 'ruler' && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-gold-500/35 bg-obsidian-950 px-1.5 py-0.5 text-[11px]">
              {(
                [
                  ['distance', '直尺'],
                  ['sphere', '球形'],
                  ['cone', '锥形'],
                  ['cube', '立方'],
                  ['line', '线形'],
                ] as const
              ).map(([sh, lbl]) => (
                <button
                  key={sh}
                  type="button"
                  onClick={() => setRulerShape(sh)}
                  className={`rounded px-1.5 py-0.5 font-semibold ${
                    rulerShape === sh
                      ? 'bg-gold-500/25 text-gold-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          {tool === 'draw' && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-obsidian-950 px-1.5 py-0.5 text-[11px]">
              {['#f59e0b', '#ef4444', '#38bdf8', '#22c55e', '#c084fc'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDrawColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-3.5 w-3.5 rounded-full border ${
                    drawColor === c ? 'border-white scale-110' : 'border-obsidian-700'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => socket.emit('map:undo-drawing')}
                className="ml-1 rounded bg-obsidian-800 px-1.5 py-0.5 text-slate-300 hover:text-white"
              >
                撤销
              </button>
              {role === 'DM' && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await useVttStore.getState().requestConfirm({
                      title: '清空全部画笔涂鸦？',
                      message: '确定要清除当前地图上的所有自由绘制标记吗？此操作无法撤销。',
                      confirmLabel: '确认清屏',
                      tone: 'danger',
                    });
                    if (ok) socket.emit('map:clear-drawings');
                  }}
                  className="rounded bg-crimson-900/60 px-1.5 py-0.5 text-rose-200 hover:bg-crimson-700"
                >
                  清屏
                </button>
              )}
              <button
                type="button"
                onClick={() => setTool('select')}
                className="rounded bg-obsidian-800 px-1.5 py-0.5 text-slate-200 hover:text-white"
              >
                完成
              </button>
            </div>
          )}

          {role === 'DM' &&
            (tool === 'fog-reveal' ||
              tool === 'fog-hide' ||
              tool === 'terrain-add' ||
              tool === 'terrain-erase' ||
              tool === 'wall-draw' ||
              tool === 'trap-place') && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-950/35 px-2 py-0.5 text-[11px] text-purple-200">
                <span className="font-bold">
                  {tool === 'fog-reveal'
                    ? '🌫️ 擦除迷雾'
                    : tool === 'fog-hide'
                      ? '🌫️ 涂抹迷雾'
                      : tool === 'terrain-add'
                        ? '⛰️ 绘制困难地形'
                        : tool === 'terrain-erase'
                          ? '⛰️ 擦除困难地形'
                          : tool === 'wall-draw'
                            ? `🧱 绘制${
                                wallDraftKind === 'wall'
                                  ? '实心墙体'
                                  : wallDraftKind === 'door'
                                    ? '普通门'
                                    : wallDraftKind === 'locked_door'
                                      ? '上锁门'
                                      : '暗门'
                              }（拖拽画线）`
                            : `💣 埋设陷阱：${trapDraft.name}（左键点击落点）`}
                </span>
                {(tool === 'fog-reveal' ||
                  tool === 'fog-hide' ||
                  tool === 'terrain-add' ||
                  tool === 'terrain-erase') && (
                  <>
                    <span>笔刷</span>
                    {[1, 2, 3].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setBrushRadius(r)}
                        className={`rounded px-1.5 py-0.5 font-mono ${
                          brushRadius === r
                            ? 'bg-gold-500 text-obsidian-950 font-bold'
                            : 'bg-obsidian-900 text-slate-300'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setTool('select')}
                  className="rounded bg-obsidian-800 px-1.5 py-0.5 text-slate-200 hover:text-white"
                >
                  完成
                </button>
              </div>
            )}

          {/* PL-Only Add/Locate PC Token + Companion Tokens */}
          {role === 'PL' && (
            <>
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

              {(() => {
                const myCompanions = (battleMap?.tokens || []).filter(
                  (t) => t.kind === 'Companion' && t.ownerClientId === clientId
                );
                const myPcCombatant = combat.combatants.find(
                  (c) => c.type === 'pc' && c.ownerClientId === clientId
                );
                const companionElig = evaluateCompanionEligibility5e(
                  characterBuilt ? character : null,
                  myPcCombatant,
                  canPlFreeEdit()
                );
                const anyAllowed = Object.values(companionElig).some((v) => v.allowed);
                if (!anyAllowed && myCompanions.length === 0) return null;
                return (
                  <div ref={companionMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setCompanionMenuOpen((v) => !v)}
                      title="管理与放置符合 5e 规则前置条件的魔宠、坐骑、召唤兽或灵体武器（每人最多 4 枚）"
                      className="inline-flex items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2 py-1 font-semibold text-purple-200 hover:bg-purple-500/25"
                    >
                      🦉 从属 ({myCompanions.length}/4) ▾
                    </button>
                    {companionMenuOpen && (
                      <div className="absolute left-0 top-8 z-40 w-64 rounded-xl border border-purple-500/40 bg-obsidian-950 p-2 text-xs shadow-2xl space-y-1.5">
                        {myCompanions.length > 0 && (
                          <div className="space-y-1 border-b border-obsidian-800 pb-1.5">
                            <div className="text-[10px] font-bold text-purple-300">
                              已放置从属棋子（可直接拖拽）
                            </div>
                            {myCompanions.map((ct) => (
                              <div
                                key={ct.id}
                                className="flex items-center justify-between gap-1 rounded-lg bg-obsidian-900 px-2 py-1"
                              >
                                <span className="truncate text-[11px] text-slate-200">{ct.name}</span>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const vw = viewportRef.current?.clientWidth || 800;
                                      const vh = viewportRef.current?.clientHeight || 540;
                                      setPan({ x: vw / 2 - ct.x * zoom, y: vh / 2 - ct.y * zoom });
                                      setCompanionMenuOpen(false);
                                    }}
                                    className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-obsidian-700"
                                  >
                                    定位
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => socket.emit('token:remove', { tokenId: ct.id })}
                                    className="rounded bg-crimson-900/60 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-crimson-700"
                                  >
                                    移除
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="text-[10px] font-bold text-slate-400">
                          可放置从属棋子（按 5e 法术/特性/物品校验）
                        </div>
                        {(
                          [
                            ['familiar', '🦉 魔宠（猫头鹰等）', '#a855f7', 1],
                            ['mount', '🐴 坐骑 / 战马', '#d97706', 2],
                            ['summon', '🐺 召唤野兽/元素', '#10b981', 1],
                            ['spiritual_weapon', '⚔️ 灵体武器', '#38bdf8', 1],
                          ] as const
                        ).map(([kind, label, color, sz]) => {
                          const elig = companionElig[kind];
                          const disabled = myCompanions.length >= 4 || !elig.allowed;
                          return (
                            <button
                              key={kind}
                              type="button"
                              disabled={disabled}
                              title={!elig.allowed ? elig.reason : `放置${label}`}
                              onClick={() => {
                                const baseX = myExistingPcToken ? myExistingPcToken.x + gridSize : 256;
                                const baseY = myExistingPcToken ? myExistingPcToken.y : 256;
                                socket.emit(
                                  'token:add',
                                  {
                                    token: {
                                      name: `${character.name}·${label.replace(/^[^\s]+\s/, '')}`,
                                      kind: 'Companion',
                                      companionKind: kind,
                                      ownerClientId: clientId,
                                      x: baseX,
                                      y: baseY,
                                      sizeInCells: sz,
                                      color,
                                      isHidden: false,
                                      label: label.slice(0, 2),
                                    },
                                  },
                                  (res: { ok: boolean; error?: string }) => {
                                    if (res?.ok) pushToast(`已放置从属棋子：${label}`, 'gold');
                                    else if (res?.error) pushToast(res.error, 'error');
                                  }
                                );
                                setCompanionMenuOpen(false);
                              }}
                              className="flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left text-slate-200 hover:bg-obsidian-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <span>{label}</span>
                              {!elig.allowed && elig.reason && (
                                <span className="text-[9px] text-slate-400">{elig.reason}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}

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

        {/* Right Controls: DM Move Mode + DM Layers Dropdown + View Settings Dropdown */}
        <div className="flex items-center gap-1.5">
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

          {/* DM Tactical Layers Popover (Fog, Terrain, Lighting, Hazard Zones) */}
          {role === 'DM' && (
            <div ref={layerMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setLayerMenuOpen((v) => !v)}
                title="管理战争迷雾、困难地形、环境光照、光源与法术持续场地"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                  layerMenuOpen ||
                  battleMap?.fog?.enabled ||
                  (battleMap?.lighting?.ambient && battleMap.lighting.ambient !== 'bright') ||
                  (battleMap?.hazardZones || []).length > 0
                    ? 'border-purple-400/70 bg-purple-950/45 text-purple-200'
                    : 'border-obsidian-700 bg-obsidian-950 text-slate-300 hover:border-purple-400/50 hover:text-purple-200'
                }`}
              >
                🗺️ 图层 ▾
              </button>
              {layerMenuOpen && (
                <div className="absolute right-0 top-9 z-40 max-h-[72vh] w-72 space-y-2.5 overflow-y-auto rounded-xl border border-purple-500/45 bg-obsidian-950 p-3 text-xs shadow-2xl">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-purple-200">🌫️ 战争迷雾 (Fog)</span>
                      <button
                        type="button"
                        onClick={() =>
                          socket.emit('map:update-fog', {
                            enabled: !battleMap?.fog?.enabled,
                          })
                        }
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          battleMap?.fog?.enabled
                            ? 'bg-purple-500/30 text-purple-200 border border-purple-400/60'
                            : 'bg-obsidian-800 text-slate-400'
                        }`}
                      >
                        {battleMap?.fog?.enabled ? '已开启' : '未开启'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setTool('fog-reveal');
                          setLayerMenuOpen(false);
                        }}
                        className="rounded bg-obsidian-850 px-2 py-1 text-emerald-200 hover:bg-obsidian-800"
                      >
                        擦除揭开
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTool('fog-hide');
                          setLayerMenuOpen(false);
                        }}
                        className="rounded bg-obsidian-850 px-2 py-1 text-slate-300 hover:bg-obsidian-800"
                      >
                        重新覆盖
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '全图揭开战争迷雾？',
                            message: '确定要一次性揭开整张地图的所有迷雾吗？所有隐藏区域将立刻对玩家可见。',
                            confirmLabel: '确认全图揭开',
                            tone: 'danger',
                          });
                          if (ok) {
                            pushFogUndoSnapshot();
                            socket.emit('map:update-fog', { enabled: true, revealAll: true });
                          }
                        }}
                        className="rounded bg-obsidian-900 px-2 py-1 text-slate-300 hover:text-white"
                      >
                        全图揭开
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '全图重新遮蔽迷雾？',
                            message: '确定要清空所有已探索区域并重新全图遮蔽战争迷雾吗？',
                            confirmLabel: '确认全图遮蔽',
                            tone: 'danger',
                          });
                          if (ok) {
                            pushFogUndoSnapshot();
                            socket.emit('map:update-fog', { enabled: true, hideAll: true });
                          }
                        }}
                        className="rounded bg-obsidian-900 px-2 py-1 text-rose-300 hover:text-rose-200"
                      >
                        全图遮蔽
                      </button>
                    </div>
                    {fogUndoCount > 0 && (
                      <button
                        type="button"
                        onClick={handleUndoFog}
                        title="快捷键 Ctrl+Z（迷雾画笔模式下）"
                        className="w-full rounded border border-gold-500/40 bg-gold-500/15 py-1 text-[10px] font-bold text-gold-200 hover:bg-gold-500/30"
                      >
                        ↩️ 撤销上一步迷雾 ({fogUndoCount})
                      </button>
                    )}
                    <label className="flex cursor-pointer items-center justify-between rounded bg-obsidian-900/90 px-2 py-1 text-[10px] text-sky-200">
                      <span>👁️ 玩家移动自动揭雾（受墙门遮挡）</span>
                      <input
                        type="checkbox"
                        checked={Boolean(battleMap?.autoFogVision)}
                        onChange={(e) =>
                          socket.emit('map:set-auto-fog-vision', { enabled: e.target.checked })
                        }
                        className="accent-sky-400"
                      />
                    </label>
                  </div>

                  {/* V27: Tactical Walls & Doors */}
                  <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-200">🧱 墙体与门</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {(battleMap?.walls || []).length} 段
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px]">
                      {(
                        [
                          ['wall', '🧱 画墙体'],
                          ['door', '🚪 普通门'],
                          ['locked_door', '🔒 上锁门'],
                          ['secret_door', '🔮 暗门'],
                        ] as Array<[MapWallKind, string]>
                      ).map(([wk, lbl]) => (
                        <button
                          key={wk}
                          type="button"
                          onClick={() => {
                            setWallDraftKind(wk);
                            setTool('wall-draw');
                            setLayerMenuOpen(false);
                          }}
                          className="rounded bg-obsidian-850 px-2 py-1 text-slate-200 hover:bg-obsidian-800"
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {(battleMap?.walls || []).length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '清空全部墙体与门？',
                            message: `确定要删除当前地图上的全部 ${(battleMap?.walls || []).length} 段墙体与门吗？`,
                            confirmLabel: '确认清空',
                            tone: 'danger',
                          });
                          if (ok) socket.emit('map:clear-walls');
                        }}
                        className="w-full rounded bg-obsidian-900 py-1 text-[10px] text-rose-300 hover:bg-obsidian-800"
                      >
                        清空全部墙体与门
                      </button>
                    )}
                  </div>

                  {/* V27: Secret Map Traps */}
                  <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-rose-200">💣 隐藏陷阱</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {(battleMap?.traps || []).length} 处
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px]">
                      <input
                        type="text"
                        value={trapDraft.name}
                        onChange={(e) => setTrapDraft((p) => ({ ...p, name: e.target.value }))}
                        placeholder="陷阱名称"
                        className="col-span-2 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-slate-100"
                      />
                      <label className="flex items-center justify-between rounded bg-obsidian-900 px-1.5 py-0.5 text-slate-400">
                        察觉DC
                        <input
                          type="number"
                          value={trapDraft.detectDc}
                          onChange={(e) =>
                            setTrapDraft((p) => ({ ...p, detectDc: Number(e.target.value) || 14 }))
                          }
                          className="w-10 bg-transparent text-right font-mono text-gold-300 focus:outline-none"
                        />
                      </label>
                      <label className="flex items-center justify-between rounded bg-obsidian-900 px-1.5 py-0.5 text-slate-400">
                        豁免DC
                        <input
                          type="number"
                          value={trapDraft.saveDc}
                          onChange={(e) =>
                            setTrapDraft((p) => ({ ...p, saveDc: Number(e.target.value) || 13 }))
                          }
                          className="w-10 bg-transparent text-right font-mono text-rose-300 focus:outline-none"
                        />
                      </label>
                      <input
                        type="text"
                        value={trapDraft.damageExpr}
                        onChange={(e) => setTrapDraft((p) => ({ ...p, damageExpr: e.target.value }))}
                        placeholder="伤害 如 2d6"
                        className="rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 font-mono text-amber-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setTool('trap-place');
                          setLayerMenuOpen(false);
                        }}
                        className="rounded bg-crimson-800/80 px-2 py-1 font-bold text-rose-100 hover:bg-crimson-700"
                      >
                        💣 地图埋设
                      </button>
                    </div>
                    {(battleMap?.traps || []).length > 0 && (
                      <div className="space-y-1">
                        {(battleMap?.traps || []).map((tr) => (
                          <div
                            key={tr.id}
                            className="flex items-center justify-between gap-1 rounded bg-obsidian-900 px-2 py-1 text-[10px]"
                          >
                            <span className="truncate text-rose-200">
                              {tr.disarmed ? '🔧' : tr.revealed ? '👁️' : '💣'} {tr.name}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {!tr.disarmed && (
                                <button
                                  type="button"
                                  onClick={() => socket.emit('map:trigger-trap', { trapId: tr.id })}
                                  className="rounded bg-crimson-900/70 px-1 text-rose-200 hover:bg-crimson-700"
                                  title="立即触发"
                                >
                                  触发
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => socket.emit('map:remove-trap', { trapId: tr.id })}
                                className="text-slate-400 hover:text-rose-300"
                                title="删除陷阱"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-amber-200">⛰️ 困难地形层</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {(battleMap?.difficultTerrainCells || []).length} 格
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setTool('terrain-add');
                          setLayerMenuOpen(false);
                        }}
                        className="rounded bg-amber-950/60 px-1.5 py-1 text-amber-200 hover:bg-amber-900/70"
                      >
                        绘制
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTool('terrain-erase');
                          setLayerMenuOpen(false);
                        }}
                        className="rounded bg-obsidian-850 px-1.5 py-1 text-slate-300 hover:bg-obsidian-800"
                      >
                        擦除
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '清空全部困难地形？',
                            message: '确定要清除地图上所有已绘制的困难地形格吗？',
                            confirmLabel: '确认清空',
                            tone: 'danger',
                          });
                          if (ok) socket.emit('map:update-terrain', { clearAll: true });
                        }}
                        className="rounded bg-obsidian-900 px-1.5 py-1 text-rose-300 hover:text-rose-200"
                      >
                        清空
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-sky-200">🔦 环境光照与光源</span>
                      <span className="text-[10px] text-slate-400">
                        光源 {(battleMap?.lighting?.sources || []).length}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[10px]">
                      {(
                        [
                          ['bright', '☀️ 明亮'],
                          ['dim', '🌆 微光'],
                          ['darkness', '🌑 黑暗'],
                        ] as Array<[AmbientLightLevel, string]>
                      ).map(([lvl, lbl]) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => socket.emit('map:update-lighting', { ambient: lvl })}
                          className={`rounded px-1.5 py-1 font-semibold ${
                            (battleMap?.lighting?.ambient || 'bright') === lvl
                              ? 'border border-gold-400 bg-gold-500/20 text-gold-200'
                              : 'bg-obsidian-900 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {(battleMap?.lighting?.sources || []).length > 0 && (
                      <div className="space-y-1 pt-1">
                        {(battleMap?.lighting?.sources || []).map((src) => (
                          <div
                            key={src.id}
                            className="flex items-center justify-between gap-1 rounded bg-obsidian-900 px-2 py-1 text-[10px]"
                          >
                            <span className="truncate text-amber-200">
                              🔥 {src.name} ({src.brightRadiusFt}/{src.brightRadiusFt + src.dimRadiusFt}尺)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                socket.emit('map:update-lighting', { removeSourceId: src.id })
                              }
                              className="shrink-0 text-slate-400 hover:text-rose-300"
                              title="熄灭此光源"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await useVttStore.getState().requestConfirm({
                              title: '熄灭全部动态光源？',
                              message: '确定要移除当前地图上的所有火把、提灯与光亮术光源吗？',
                              confirmLabel: '确认熄灭',
                              tone: 'danger',
                            });
                            if (ok) socket.emit('map:update-lighting', { clearSources: true });
                          }}
                          className="w-full rounded bg-obsidian-900 py-1 text-[10px] text-rose-300 hover:bg-obsidian-800"
                        >
                          熄灭全部光源
                        </button>
                      </div>
                    )}
                  </div>

                  {(battleMap?.hazardZones || []).length > 0 && (
                    <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-rose-200">🌀 持续法术场地</span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {(battleMap?.hazardZones || []).length}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {(battleMap?.hazardZones || []).map((hz) => (
                          <div
                            key={hz.id}
                            className="flex items-center justify-between gap-1 rounded bg-obsidian-900 px-2 py-1 text-[10px]"
                          >
                            <span className="truncate text-slate-200">
                              {hz.name} ({hz.sizeFt}尺)
                            </span>
                            <button
                              type="button"
                              onClick={() => socket.emit('map:remove-hazard-zone', { zoneId: hz.id })}
                              className="shrink-0 text-slate-400 hover:text-rose-300"
                              title="移除此法术场地"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Compact View & Map Settings Dropdown */}
          <div ref={mapMenuRef} className="relative flex items-center gap-1.5">
            <span className="hidden rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-[11px] text-slate-300 sm:inline">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setMapMenuOpen((v) => !v)}
              title="展开地图视角、网格、吸附与底图上传设置"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                mapMenuOpen
                  ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-300 hover:border-gold-500/40 hover:text-gold-200'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              视图 ▾
            </button>

            {mapMenuOpen && (
              <div className="absolute right-0 top-9 z-40 w-60 space-y-2.5 rounded-xl border border-gold-500/45 bg-obsidian-950 p-3 text-xs shadow-2xl">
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
                  <span className="text-slate-300">5e 对角测距</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRulerVariant((v) => (v === 'standard' ? '5-10-5' : 'standard'))
                    }
                    className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-[11px] font-bold text-gold-200 hover:border-gold-500/50"
                  >
                    {rulerVariant === 'standard' ? '标准 5尺/格' : 'DMG 5-10-5'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-300">画布缩放</span>
                  <div className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() => zoomAroundViewportCenter(-0.15)}
                      className="p-1 text-slate-300 hover:text-gold-300"
                      title="以视口中心缩小"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-10 text-center font-mono text-[11px] text-slate-200">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => zoomAroundViewportCenter(0.15)}
                      className="p-1 text-slate-300 hover:text-gold-300"
                      title="以视口中心放大"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={fitMapToViewport}
                      className="p-1 text-slate-400 hover:text-gold-300"
                      title="自适应居中画布"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {role === 'DM' && battleMap && (
                  <>
                    <div className="space-y-1 border-t border-obsidian-800 pt-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1 text-slate-300">
                          <Grid className="h-3.5 w-3.5 text-slate-400" />
                          网格大小 (1格=5尺)
                        </span>
                        <span className="font-mono text-gold-300">{gridSizeDraft}px</span>
                      </div>
                      <input
                        type="range"
                        min={32}
                        max={120}
                        step={4}
                        value={gridSizeDraft}
                        onChange={(e) => {
                          const nextVal = Number(e.target.value);
                          setGridSizeDraft(nextVal);
                          if (gridSizeTimerRef.current) window.clearTimeout(gridSizeTimerRef.current);
                          gridSizeTimerRef.current = window.setTimeout(() => {
                            socket.emit('map:update-config', { gridSize: nextVal });
                          }, 120);
                        }}
                        className="w-full accent-gold-400"
                      />
                    </div>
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
                  </>
                )}
              </div>
            )}
          </div>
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
        onMouseDown={handleCanvasMouseDown}
        onMouseMove={handleCanvasMouseMove}
        onMouseUp={handleCanvasMouseUp}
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
          {/* Background Map Image (with error fallback to clean tactical grid) */}
          {battleMap?.imageUrl && !mapImgError && (
            <img
              src={battleMap.imageUrl}
              alt={battleMap.name}
              draggable={false}
              onError={() => setMapImgError(true)}
              className="pointer-events-none absolute inset-0 h-full w-full rounded-xl object-contain object-left-top"
            />
          )}
          {battleMap?.imageUrl && mapImgError && (
            <div className="pointer-events-none absolute left-4 top-4 z-[8] rounded-lg border border-amber-500/50 bg-obsidian-950/90 px-3 py-1.5 text-xs font-semibold text-amber-200 shadow">
              ⚠️ 地图底图加载失败，已自动降级为战术网格（DM 可在「视图」中重新上传底图）
            </div>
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

          {/* Tokens Layer (Memoized MapTokenItem prevents 20+ token re-render jank!) */}
          {(() => {
            const disableTokenPointer =
              tool === 'draw' ||
              tool === 'fog-reveal' ||
              tool === 'fog-hide' ||
              tool === 'terrain-add' ||
              tool === 'terrain-erase' ||
              tool === 'wall-draw' ||
              tool === 'trap-place' ||
              tool === 'ping' ||
              tool === 'pan';
            const actorCmbForDist =
              role === 'DM'
                ? combat.activeTurnIndex >= 0
                  ? combat.combatants[combat.activeTurnIndex]
                  : undefined
                : combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId);
            const actorTokForDist =
              actorCmbForDist && battleMap
                ? findTokenForCombatant(actorCmbForDist, battleMap.tokens)
                : undefined;

            return (battleMap?.tokens || []).map((token) => {
              const isDragging = draggingToken?.id === token.id;
              const posX = isDragging ? draggingToken.x : token.x;
              const posY = isDragging ? draggingToken.y : token.y;
              const matchedCmb = combatantByTokenId.get(token.id);
              const isTargeted = Boolean(matchedCmb && selectedTargetIds.includes(matchedCmb.id));
              const isInAoePreview = Boolean(matchedCmb && aoeState?.coveredIds.includes(matchedCmb.id));
              const distFt =
                isTargeted && actorTokForDist && actorTokForDist.id !== token.id
                  ? calcTokenDistance3dFt(actorTokForDist, token, gridSize)
                  : null;
              return (
                <MapTokenItem
                  key={token.id}
                  token={token}
                  posX={posX}
                  posY={posY}
                  gridSize={gridSize}
                  isDragging={isDragging}
                  disablePointerEvents={disableTokenPointer}
                  role={role}
                  linkedCombatant={matchedCmb}
                  isTargeted={isTargeted}
                  isInAoePreview={isInAoePreview}
                  distFt={distFt}
                  onTokenMouseDown={stableTokenMouseDown}
                />
              );
            });
          })()}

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
              className="pointer-events-none absolute inset-0 z-[35]"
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

              {/* 5e Cone (PHB p.204 width = distance => half-angle atan(0.5) ≈ 26.57°, unified with ruler!) */}
              {aoeState.geom.shape === 'cone' && (() => {
                const r = aoeState.sizePx;
                const halfAngle = Math.atan(0.5);
                const a1 = aoeState.geom.angleRad - halfAngle;
                const a2 = aoeState.geom.angleRad + halfAngle;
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
              {aoeState.geom.shape === 'line' && (() => {
                const len = aoeState.sizePx;
                const w = ((aoeState.geom.widthFt || 5) / 5) * gridSize;
                const deg = (aoeState.geom.angleRad * 180) / Math.PI;
                return (
                  <g transform={`translate(${aoeState.geom.originX}, ${aoeState.geom.originY}) rotate(${deg})`}>
                    <rect
                      x={0}
                      y={-w / 2}
                      width={len}
                      height={w}
                      rx={4 / zoom}
                      fill="rgba(56, 189, 248, 0.26)"
                      stroke="#38bdf8"
                      strokeWidth={3 / zoom}
                      strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                    />
                  </g>
                );
              })()}
            </svg>
          )}

          {/* V25: Persistent Map Hazard Zones & Spell Auras (Spirit Guardians, Web, Grease, Darkness, Silence, Wall of Fire) */}
          {battleMap && (battleMap.hazardZones || []).length > 0 && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-20"
            >
              {(battleMap.hazardZones || []).map((z) => {
                let cx = z.x;
                let cy = z.y;
                if (z.attachedToCombatantId) {
                  const anchorCmb = combat.combatants.find((c) => c.id === z.attachedToCombatantId);
                  const anchorTok = anchorCmb
                    ? battleMap.tokens.find(
                        (t) =>
                          (anchorCmb.ownerClientId && t.ownerClientId === anchorCmb.ownerClientId) ||
                          (anchorCmb.entityId && t.entityId === anchorCmb.entityId) ||
                          t.name === anchorCmb.name
                      )
                    : undefined;
                  if (anchorTok) {
                    cx = anchorTok.x;
                    cy = anchorTok.y;
                  }
                }
                const sizePx = (z.sizeFt / 5) * gridSize;
                const widthPx = ((z.widthFt || 5) / 5) * gridSize;
                return (
                  <g key={z.id}>
                    {(z.shape === 'sphere' || z.shape === 'aura') && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={sizePx}
                        fill={z.color}
                        fillOpacity={z.blocksSight ? 0.58 : 0.22}
                        stroke={z.color}
                        strokeWidth={2.5 / zoom}
                        strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                      />
                    )}
                    {z.shape === 'cube' && (
                      <rect
                        x={cx - sizePx / 2}
                        y={cy - sizePx / 2}
                        width={sizePx}
                        height={sizePx}
                        rx={6 / zoom}
                        fill={z.color}
                        fillOpacity={0.22}
                        stroke={z.color}
                        strokeWidth={2.5 / zoom}
                        strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                      />
                    )}
                    {z.shape === 'line' && (
                      <g transform={`translate(${cx}, ${cy}) rotate(${z.angleDeg || 0})`}>
                        <rect
                          x={0}
                          y={-widthPx / 2}
                          width={sizePx}
                          height={widthPx}
                          rx={4 / zoom}
                          fill={z.color}
                          fillOpacity={0.32}
                          stroke={z.color}
                          strokeWidth={2.5 / zoom}
                          strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                        />
                      </g>
                    )}
                    <text
                      x={cx}
                      y={cy - (z.shape === 'line' ? widthPx / 2 + 10 / zoom : sizePx - 14 / zoom)}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={11 / zoom}
                      fontWeight="bold"
                    >
                      🌀 {z.name}
                    </text>
                  </g>
                );
              })}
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

          {/* V26 Tier-3: Painted Difficult Terrain Layer */}
          {battleMap && (battleMap.difficultTerrainCells || []).length > 0 && (
            <svg width={WORLD_W} height={WORLD_H} className="pointer-events-none absolute inset-0 z-[5]">
              <defs>
                <pattern id="diff-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="12" stroke="#f59e0b" strokeWidth="2.5" strokeOpacity="0.45" />
                </pattern>
              </defs>
              {(battleMap.difficultTerrainCells || []).map((key) => {
                const [gx, gy] = key.split(',').map(Number);
                if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
                return (
                  <rect
                    key={key}
                    x={gx * gridSize}
                    y={gy * gridSize}
                    width={gridSize}
                    height={gridSize}
                    fill="url(#diff-hatch)"
                    stroke="#f59e0b"
                    strokeOpacity={0.38}
                    strokeWidth={1}
                  />
                );
              })}
            </svg>
          )}

          {/* V26 Tier-3: Ambient Lighting & Dynamic Light Sources Overlay */}
          {battleMap?.lighting &&
            (battleMap.lighting.ambient !== 'bright' || (battleMap.lighting.sources || []).length > 0) && (
              <svg width={WORLD_W} height={WORLD_H} className="pointer-events-none absolute inset-0 z-[22]">
                <defs>
                  <mask id="vtt-light-mask">
                    <rect x={0} y={0} width={WORLD_W} height={WORLD_H} fill="white" />
                    {(battleMap.lighting.sources || []).map((src) => {
                      const att = src.attachedTokenId
                        ? battleMap.tokens.find((t) => t.id === src.attachedTokenId)
                        : undefined;
                      const sx = att ? att.x : src.x;
                      const sy = att ? att.y : src.y;
                      const brightPx = (src.brightRadiusFt / 5) * gridSize;
                      const totalPx = ((src.brightRadiusFt + src.dimRadiusFt) / 5) * gridSize;
                      return (
                        <g key={src.id}>
                          <circle cx={sx} cy={sy} r={totalPx} fill="#666666" />
                          <circle cx={sx} cy={sy} r={brightPx} fill="black" />
                        </g>
                      );
                    })}
                  </mask>
                </defs>
                {battleMap.lighting.ambient !== 'bright' && (
                  <rect
                    x={0}
                    y={0}
                    width={WORLD_W}
                    height={WORLD_H}
                    fill="#02040a"
                    fillOpacity={
                      battleMap.lighting.ambient === 'darkness'
                        ? role === 'DM'
                          ? 0.42
                          : 0.78
                        : role === 'DM'
                          ? 0.2
                          : 0.4
                    }
                    mask="url(#vtt-light-mask)"
                  />
                )}
                {(battleMap.lighting.sources || []).map((src) => {
                  const att = src.attachedTokenId
                    ? battleMap.tokens.find((t) => t.id === src.attachedTokenId)
                    : undefined;
                  const sx = att ? att.x : src.x;
                  const sy = att ? att.y : src.y;
                  const brightPx = (src.brightRadiusFt / 5) * gridSize;
                  const totalPx = ((src.brightRadiusFt + src.dimRadiusFt) / 5) * gridSize;
                  return (
                    <g key={`glow-${src.id}`}>
                      <circle
                        cx={sx}
                        cy={sy}
                        r={totalPx}
                        fill="none"
                        stroke={src.color || '#fbbf24'}
                        strokeOpacity={0.35}
                        strokeDasharray="6 6"
                        strokeWidth={1.5 / zoom}
                      />
                      <circle
                        cx={sx}
                        cy={sy}
                        r={brightPx}
                        fill={src.color || '#fbbf24'}
                        fillOpacity={0.08}
                        stroke={src.color || '#fbbf24'}
                        strokeOpacity={0.55}
                        strokeWidth={1.5 / zoom}
                      />
                    </g>
                  );
                })}
              </svg>
            )}

          {/* V26 Tier-3: Hardware-Accelerated Canvas Fog of War Overlay */}
          {battleMap?.fog?.enabled && (
            <FogOfWarCanvas
              width={WORLD_W}
              height={WORLD_H}
              gridSize={gridSize}
              revealedCells={battleMap.fog.revealedCells || []}
              role={role}
            />
          )}

          {/* V26 Tier-3: Freehand Tactical Drawings Overlay */}
          {((battleMap?.drawings || []).length > 0 || activeStroke) && (
            <svg width={WORLD_W} height={WORLD_H} className="pointer-events-none absolute inset-0 z-[28]">
              {(battleMap?.drawings || []).map((st) => (
                <polyline
                  key={st.id}
                  points={st.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={st.color}
                  strokeWidth={st.width / zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={0.9}
                />
              ))}
              {activeStroke && activeStroke.length >= 2 && (
                <polyline
                  points={activeStroke.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={drawColor}
                  strokeWidth={3 / zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          )}

          {/* 5ft Distance & Free Geometry Ruler SVG Overlay */}
          {/* V27: Tactical Walls & Clickable Doors SVG Layer */}
          {((battleMap?.walls && battleMap.walls.length > 0) || wallDrawingLine) && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-20"
            >
              {(battleMap?.walls || []).map((w) => {
                const isDoor = w.kind !== 'wall';
                const strokeColor = w.isForceWall
                  ? '#38bdf8'
                  : w.kind === 'wall'
                    ? '#94a3b8'
                    : w.kind === 'locked_door'
                      ? '#f59e0b'
                      : w.kind === 'secret_door'
                        ? '#c084fc'
                        : '#d97706';
                const midX = (w.x1 + w.x2) / 2;
                const midY = (w.y1 + w.y2) / 2;
                return (
                  <g key={w.id}>
                    {w.isForceWall && (
                      <line
                        x1={w.x1}
                        y1={w.y1}
                        x2={w.x2}
                        y2={w.y2}
                        stroke="#818cf8"
                        strokeWidth={12}
                        strokeLinecap="round"
                        opacity={0.35}
                      />
                    )}
                    <line
                      x1={w.x1}
                      y1={w.y1}
                      x2={w.x2}
                      y2={w.y2}
                      stroke={strokeColor}
                      strokeWidth={w.isOpen ? 3 : 6}
                      strokeLinecap="round"
                      strokeDasharray={
                        w.isForceWall
                          ? '10 5'
                          : w.isOpen || w.kind === 'secret_door'
                            ? '8 6'
                            : undefined
                      }
                      opacity={w.isOpen ? 0.4 : 0.92}
                    />
                    {isDoor && (
                      <g
                        transform={`translate(${midX}, ${midY})`}
                        className="pointer-events-auto cursor-pointer"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          socket.emit('map:toggle-door', { wallId: w.id });
                        }}
                        onContextMenu={async (ev) => {
                          if (role !== 'DM') return;
                          ev.preventDefault();
                          ev.stopPropagation();
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '删除此门？',
                            message: '确定要从地图中移除这扇门吗？',
                            confirmLabel: '删除',
                            tone: 'danger',
                          });
                          if (ok) socket.emit('map:remove-wall', { wallId: w.id });
                        }}
                      >
                        <circle
                          r={12}
                          fill={w.isOpen ? '#064e3b' : '#1e1b2e'}
                          stroke={strokeColor}
                          strokeWidth={2}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={11}
                          fill="#f8fafc"
                        >
                          {w.isOpen ? '🔓' : w.kind === 'locked_door' ? '🔒' : w.kind === 'secret_door' ? '🔮' : '🚪'}
                        </text>
                      </g>
                    )}
                    {!isDoor && role === 'DM' && (
                      <line
                        x1={w.x1}
                        y1={w.y1}
                        x2={w.x2}
                        y2={w.y2}
                        stroke="transparent"
                        strokeWidth={14}
                        className="pointer-events-auto cursor-pointer"
                        onContextMenu={async (ev) => {
                          ev.preventDefault();
                          ev.stopPropagation();
                          const ok = await useVttStore.getState().requestConfirm({
                            title: '删除此段墙体？',
                            message: '确定要移除这段墙体吗？（右键测距请避开墙体，或按住测距工具使用左键）',
                            confirmLabel: '删除墙体',
                            tone: 'danger',
                          });
                          if (ok) socket.emit('map:remove-wall', { wallId: w.id });
                        }}
                      />
                    )}
                  </g>
                );
              })}
              {wallDrawingLine && (
                <line
                  x1={wallDrawingLine.x1}
                  y1={wallDrawingLine.y1}
                  x2={wallDrawingLine.x2}
                  y2={wallDrawingLine.y2}
                  stroke="#facc15"
                  strokeWidth={5}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
              )}
            </svg>
          )}

          {/* V27: Secret Map Traps Layer (DM sees all; PL only sees revealed traps) */}
          {(battleMap?.traps || []).map((tr) => {
            if (role !== 'DM' && !tr.revealed) return null;
            const radPx = Math.max(0.45, tr.radiusCells || 0.7) * gridSize;
            return (
              <div
                key={tr.id}
                style={{
                  left: tr.x,
                  top: tr.y,
                  width: radPx * 2,
                  height: radPx * 2,
                  transform: 'translate(-50%, -50%)',
                }}
                onClick={async (ev) => {
                  if (role !== 'DM') return;
                  ev.stopPropagation();
                  if (!tr.disarmed) {
                    const ok = await useVttStore.getState().requestConfirm({
                      title: `触发陷阱【${tr.name}】？`,
                      message: `将对陷阱范围内的单位立刻发起豁免/伤害结算${
                        tr.damageExpr ? `（${tr.damageExpr} ${tr.damageType || '穿刺'}）` : ''
                      }。确认触发吗？`,
                      confirmLabel: '确认触发',
                      tone: 'danger',
                    });
                    if (ok) socket.emit('map:trigger-trap', { trapId: tr.id });
                  }
                }}
                title={`${tr.name} · 察觉 DC ${tr.detectDc} · 解除 DC ${tr.disarmDc}${
                  tr.damageExpr ? ` · ${tr.damageExpr} ${tr.damageType || '穿刺'}` : ''
                }${role === 'DM' ? '（点击触发，含二次确认）' : ''}`}
                className={`absolute z-[15] flex items-center justify-center rounded-full border-2 border-dashed text-xs font-bold shadow ${
                  role === 'DM' ? 'cursor-pointer' : 'pointer-events-none'
                } ${
                  tr.disarmed
                    ? 'border-emerald-400/60 bg-emerald-950/35 text-emerald-300'
                    : tr.revealed
                      ? 'border-rose-400 bg-crimson-950/45 text-rose-200'
                      : 'border-amber-400/75 bg-amber-950/35 text-amber-200 opacity-80'
                }`}
              >
                <span className="select-none">{tr.disarmed ? '🔧' : '💣'}</span>
              </div>
            );
          })}

          {ruler && rulerStats && (
            <svg
              width={WORLD_W}
              height={WORLD_H}
              className="pointer-events-none absolute inset-0 z-40"
            >
              {rulerShape === 'sphere' && (
                <circle
                  cx={ruler.x1}
                  cy={ruler.y1}
                  r={rulerStats.renderPx}
                  fill="rgba(243, 217, 139, 0.16)"
                  stroke="#f3d98b"
                  strokeWidth={2.5 / zoom}
                  strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                />
              )}
              {rulerShape === 'cube' && (() => {
                const side = Math.max(gridSize, rulerStats.renderPx);
                return (
                  <rect
                    x={ruler.x1 - side / 2}
                    y={ruler.y1 - side / 2}
                    width={side}
                    height={side}
                    fill="rgba(243, 217, 139, 0.16)"
                    stroke="#f3d98b"
                    strokeWidth={2.5 / zoom}
                    strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                  />
                );
              })()}
              {rulerShape === 'cone' && (() => {
                const len = Math.max(gridSize, rulerStats.renderPx);
                const ang = Math.atan2(ruler.y2 - ruler.y1, ruler.x2 - ruler.x1);
                const half = Math.atan(0.5);
                const p1x = ruler.x1 + Math.cos(ang - half) * len;
                const p1y = ruler.y1 + Math.sin(ang - half) * len;
                const p2x = ruler.x1 + Math.cos(ang + half) * len;
                const p2y = ruler.y1 + Math.sin(ang + half) * len;
                return (
                  <polygon
                    points={`${ruler.x1},${ruler.y1} ${p1x},${p1y} ${p2x},${p2y}`}
                    fill="rgba(243, 217, 139, 0.16)"
                    stroke="#f3d98b"
                    strokeWidth={2.5 / zoom}
                    strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                  />
                );
              })()}
              {rulerShape === 'line' && (() => {
                const len = Math.max(gridSize, rulerStats.renderPx);
                const deg = (Math.atan2(ruler.y2 - ruler.y1, ruler.x2 - ruler.x1) * 180) / Math.PI;
                return (
                  <g transform={`translate(${ruler.x1}, ${ruler.y1}) rotate(${deg})`}>
                    <rect
                      x={0}
                      y={-gridSize / 2}
                      width={len}
                      height={gridSize}
                      fill="rgba(56, 189, 248, 0.2)"
                      stroke="#38bdf8"
                      strokeWidth={2.5 / zoom}
                      strokeDasharray={`${8 / zoom} ${5 / zoom}`}
                    />
                  </g>
                );
              })()}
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
                  x={-88 / zoom}
                  y={-15 / zoom}
                  width={176 / zoom}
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
                  fontSize={12 / zoom}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {rulerShape === 'sphere'
                    ? '半径 '
                    : rulerShape === 'cube'
                      ? '边长 '
                      : rulerShape === 'cone'
                        ? '锥长 '
                        : rulerShape === 'line'
                          ? '线长 '
                          : ''}
                  {rulerStats.feet5e} 尺 ({rulerStats.dnd5eCells} 格)
                </text>
              </g>
            </svg>
          )}
        </div>
      </div>

      {/* Token Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{
            left: Math.max(8, Math.min(contextMenu.clientX, window.innerWidth - 208)),
            top: Math.max(8, Math.min(contextMenu.clientY, window.innerHeight - 380)),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 max-h-[72vh] w-48 overflow-y-auto rounded-xl border border-gold-500/40 bg-obsidian-900 p-1.5 text-xs shadow-2xl"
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
              <div className="mt-1 border-t border-obsidian-800 px-2 py-1">
                <div className="mb-1 text-[10px] font-bold text-slate-400">
                  阵营态度{contextMenu.token.factionGroup ? ` · ${contextMenu.token.factionGroup}` : ''}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(['ally', 'neutral', 'hostile', 'third_party'] as FactionType[]).map((fac) => {
                    const fm = FACTION_META[fac];
                    const curFac = getEffectiveFaction(
                      findCombatantForToken(contextMenu.token, combat.combatants) || contextMenu.token
                    );
                    return (
                      <button
                        key={fac}
                        type="button"
                        onClick={() => {
                          socket.emit('combat:set-faction', {
                            tokenId: contextMenu.token.id,
                            faction: fac,
                            joinInitiative: fac === 'hostile' || fac === 'third_party',
                          });
                          setContextMenu(null);
                        }}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                          curFac === fac
                            ? fm.badgeClass
                            : 'border-obsidian-800 bg-obsidian-950 text-slate-300 hover:text-white'
                        }`}
                      >
                        {fm.emoji} {fm.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const tok = contextMenu.token;
                    setContextMenu(null);
                    const grp = await useVttStore.getState().requestPrompt({
                      title: `设置阵营分组 · ${tok.name}`,
                      message: '输入阵营分组名（如：城镇卫兵、散塔林会），用于一键同组翻脸入战：',
                      defaultValue: tok.factionGroup || '',
                      placeholder: '留空则清除分组',
                      confirmLabel: '保存分组',
                    });
                    if (grp !== null) {
                      const curFac = getEffectiveFaction(
                        findCombatantForToken(tok, combat.combatants) || tok
                      );
                      socket.emit('combat:set-faction', {
                        tokenId: tok.id,
                        faction: curFac,
                        factionGroup: grp.trim(),
                      });
                    }
                  }}
                  className="mt-1 w-full rounded bg-obsidian-950 px-2 py-1 text-[10px] text-amber-200 hover:bg-obsidian-800"
                >
                  🏷️ 设置阵营分组
                </button>
              </div>
              {contextMenu.token.kind !== 'PC' && (() => {
                const linkedCmb = findCombatantForToken(contextMenu.token, combat.combatants);
                if (!linkedCmb) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      useVttStore.getState().setInspectedMonsterId(linkedCmb.id);
                      setContextMenu(null);
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-200 hover:bg-obsidian-800"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-rose-300" />
                    查看怪物/NPC 数据卡
                  </button>
                );
              })()}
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
                  {[1, 2, 3, 4].map((sz) => (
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

          {/* V26 Tier-3: Elevation / Flight & Torch Light Controls in Token Context Menu */}
          {(role === 'DM' || contextMenu.token.ownerClientId === clientId) && (
            <div className="my-1 space-y-1 border-t border-obsidian-800 pt-1.5 px-2">
              <div className="flex items-center justify-between text-[11px] text-sky-200">
                <span>🪽 高度 {contextMenu.token.elevationFt || 0}尺</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      socket.emit('token:set-elevation', {
                        tokenId: contextMenu.token.id,
                        elevationFt: (contextMenu.token.elevationFt || 0) + 10,
                      });
                      setContextMenu(null);
                    }}
                    className="rounded bg-sky-900/70 px-1.5 py-0.5 font-mono text-[10px] text-sky-100 hover:bg-sky-800"
                  >
                    +10
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      socket.emit('token:set-elevation', {
                        tokenId: contextMenu.token.id,
                        elevationFt: Math.max(0, (contextMenu.token.elevationFt || 0) - 10),
                      });
                      setContextMenu(null);
                    }}
                    className="rounded bg-obsidian-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:bg-obsidian-700"
                  >
                    -10
                  </button>
                  {(contextMenu.token.elevationFt || 0) >= 10 && (
                    <button
                      type="button"
                      title="结算 5e 坠落伤害 (1d6/10尺 钝击 + 倒地)"
                      onClick={() => {
                        socket.emit('token:set-elevation', {
                          tokenId: contextMenu.token.id,
                          elevationFt: 0,
                          dropFall: true,
                        });
                        setContextMenu(null);
                      }}
                      className="rounded bg-crimson-900/80 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 hover:bg-crimson-700"
                    >
                      坠落
                    </button>
                  )}
                </div>
              </div>
              <div className="flex gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    socket.emit('map:update-lighting', {
                      addSource: {
                        name: `${contextMenu.token.name}·火把`,
                        x: contextMenu.token.x,
                        y: contextMenu.token.y,
                        brightRadiusFt: 20,
                        dimRadiusFt: 20,
                        attachedTokenId: contextMenu.token.id,
                        color: '#f59e0b',
                        durationMinutes: 60,
                      },
                    });
                    setContextMenu(null);
                  }}
                  className="flex-1 rounded bg-amber-950/60 px-1.5 py-1 text-amber-200 hover:bg-amber-900/70"
                >
                  🔥 火把(20/40)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    socket.emit('map:update-lighting', {
                      addSource: {
                        name: `${contextMenu.token.name}·光亮术`,
                        x: contextMenu.token.x,
                        y: contextMenu.token.y,
                        brightRadiusFt: 20,
                        dimRadiusFt: 20,
                        attachedTokenId: contextMenu.token.id,
                        color: '#7dd3fc',
                        durationMinutes: 60,
                      },
                    });
                    setContextMenu(null);
                  }}
                  className="flex-1 rounded bg-sky-950/60 px-1.5 py-1 text-sky-200 hover:bg-sky-900/70"
                >
                  ✨ 光亮术
                </button>
              </div>
            </div>
          )}

          {/* V28: Mounted Combat (Mount / Dismount) in Token Context Menu */}
          {(() => {
            const tok = contextMenu.token;
            const myPcTok = battleMap?.tokens.find(
              (t) => t.kind === 'PC' && t.ownerClientId === clientId
            );
            const canControlTok = role === 'DM' || tok.ownerClientId === clientId;
            if (tok.mountedOnTokenId && canControlTok) {
              return (
                <button
                  type="button"
                  onClick={() => {
                    socket.emit(
                      'token:mount-toggle',
                      { riderTokenId: tok.id, mountTokenId: null },
                      (res: { ok: boolean; error?: string }) => {
                        if (!res?.ok && res?.error) pushToast(`🚫 ${res.error}`, 'error');
                      }
                    );
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-amber-900/40"
                >
                  🚶 下马（消耗半速）
                </button>
              );
            }
            // Right-clicked a Mount while user's PC token is within 5ft
            if (
              tok.kind === 'Companion' &&
              tok.companionKind === 'mount' &&
              myPcTok &&
              !myPcTok.mountedOnTokenId &&
              battleMap
            ) {
              return (
                <button
                  type="button"
                  onClick={() => {
                    socket.emit(
                      'token:mount-toggle',
                      { riderTokenId: myPcTok.id, mountTokenId: tok.id },
                      (res: { ok: boolean; error?: string }) => {
                        if (!res?.ok && res?.error) pushToast(`🚫 ${res.error}`, 'error');
                      }
                    );
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-amber-900/40"
                >
                  🐴 骑乘此坐骑（5 尺内）
                </button>
              );
            }
            // Right-clicked a PC token while a nearby Mount token is within 5ft
            if (tok.kind === 'PC' && !tok.mountedOnTokenId && canControlTok && battleMap) {
              const nearbyMount = battleMap.tokens.find(
                (m) =>
                  m.id !== tok.id &&
                  m.kind === 'Companion' &&
                  m.companionKind === 'mount' &&
                  calcTokenDistanceFt(tok, m, battleMap.gridSize) <= 5
              );
              if (nearbyMount) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      socket.emit(
                        'token:mount-toggle',
                        { riderTokenId: tok.id, mountTokenId: nearbyMount.id },
                        (res: { ok: boolean; error?: string }) => {
                          if (!res?.ok && res?.error) pushToast(`🚫 ${res.error}`, 'error');
                        }
                      );
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-amber-900/40"
                  >
                    🐴 上马骑乘【{nearbyMount.name}】
                  </button>
                );
              }
            }
            return null;
          })()}

          {(role === 'DM' || contextMenu.token.ownerClientId === clientId) && (
            <button
              type="button"
              onClick={async () => {
                const tok = contextMenu.token;
                setContextMenu(null);
                const ok = await useVttStore.getState().requestConfirm({
                  title: `移除棋子【${tok.name}】？`,
                  message: '确定要从战棋地图上移除该棋子吗？',
                  confirmLabel: '确认移除',
                  tone: 'danger',
                });
                if (ok) {
                  setLastDeletedToken(tok);
                  if (deletedTokenTimerRef.current) window.clearTimeout(deletedTokenTimerRef.current);
                  deletedTokenTimerRef.current = window.setTimeout(() => {
                    setLastDeletedToken(null);
                  }, 30_000);
                  socket.emit('token:remove', { tokenId: tok.id });
                }
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-crimson-900/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              移除此棋子
            </button>
          )}
        </div>
      )}

      {/* 30s Deleted Token Undo Pill */}
      {lastDeletedToken && (
        <div className="absolute bottom-3 left-3 z-30 flex items-center gap-2 rounded-xl border border-gold-400/60 bg-obsidian-950/95 px-3 py-1.5 text-xs shadow-2xl">
          <span className="text-slate-300">
            已移除棋子【<strong className="text-gold-300">{lastDeletedToken.name}</strong>】
          </span>
          <button
            type="button"
            onClick={() => {
              const { id: _oldId, ...rest } = lastDeletedToken;
              socket.emit('token:add', { token: rest }, (res: { ok?: boolean }) => {
                if (res?.ok) {
                  pushToast(`↩️ 已恢复棋子【${lastDeletedToken.name}】`, 'gold');
                }
              });
              setLastDeletedToken(null);
              if (deletedTokenTimerRef.current) window.clearTimeout(deletedTokenTimerRef.current);
            }}
            className="rounded-md bg-gold-500 px-2 py-0.5 text-[11px] font-bold text-obsidian-950 hover:bg-gold-400"
          >
            ↩️ 撤销删除
          </button>
          <button
            type="button"
            onClick={() => setLastDeletedToken(null)}
            className="text-slate-500 hover:text-slate-200"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};
