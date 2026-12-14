import React, { useEffect, useRef, useState } from 'react';
import {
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
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MapToken } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { compressImageFile } from '../../utils/imageCompress';

type MapTool = 'select' | 'pan' | 'ruler';

const WORLD_W = 1600;
const WORLD_H = 1040;

export const BattleMapCanvas: React.FC = () => {
  const { battleMap, role, clientId, character, pushToast } = useVttStore();
  const socket = getSocket();

  const viewportRef = useRef<HTMLDivElement>(null);
  const mapUploadRef = useRef<HTMLInputElement>(null);

  const [tool, setTool] = useState<MapTool>('select');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 32, y: 24 });

  // Panning state
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);

  // Token dragging state
  const [draggingToken, setDraggingToken] = useState<{
    id: string;
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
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

  // Add token modal
  const [showAddToken, setShowAddToken] = useState(false);
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenKind, setNewTokenKind] = useState<'PC' | 'NPC' | 'Monster'>('Monster');
  const [newTokenSize, setNewTokenSize] = useState(1);
  const [newTokenColor, setNewTokenColor] = useState('#b91c1c');
  const [newTokenHidden, setNewTokenHidden] = useState(true);

  const gridSize = battleMap?.gridSize || 64;

  // Keyboard shortcuts: R = ruler, V = select, H = pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key.toLowerCase() === 'r') setTool((t) => (t === 'ruler' ? 'select' : 'ruler'));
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

    // Right-click drag on empty map activates instant 5ft ruler!
    if (e.button === 2) {
      e.preventDefault();
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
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

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (draggingToken) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const nextX = pt.x - draggingToken.offsetX;
      const nextY = pt.y - draggingToken.offsetY;
      setDraggingToken({ ...draggingToken, x: nextX, y: nextY });

      const now = Date.now();
      if (now - lastMoveEmitRef.current > 45) {
        lastMoveEmitRef.current = now;
        socket.emit('token:move', {
          tokenId: draggingToken.id,
          x: Math.round(nextX),
          y: Math.round(nextY),
        });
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

  const handleCanvasMouseUp = () => {
    if (draggingToken) {
      const token = battleMap?.tokens.find((t) => t.id === draggingToken.id);
      const size = token?.sizeInCells || 1;
      const finalX = snapCoord(draggingToken.x, size);
      const finalY = snapCoord(draggingToken.y, size);
      socket.emit('token:move', {
        tokenId: draggingToken.id,
        x: finalX,
        y: finalY,
      });
      setDraggingToken(null);
    }
    panStartRef.current = null;
    if (ruler) {
      setRuler(null);
    }
  };

  const handleTokenMouseDown = (e: React.MouseEvent, token: MapToken) => {
    e.stopPropagation();
    setContextMenu(null);

    if (e.button === 2) {
      e.preventDefault();
      if (role === 'DM' || token.ownerClientId === clientId) {
        setContextMenu({ token, clientX: e.clientX, clientY: e.clientY });
      }
      return;
    }

    if (tool === 'ruler') {
      const pt = screenToWorld(e.clientX, e.clientY);
      setRuler({ x1: token.x, y1: token.y, x2: pt.x, y2: pt.y });
      return;
    }

    const canMove =
      role === 'DM' || (token.kind === 'PC' && (!token.ownerClientId || token.ownerClientId === clientId));
    if (!canMove) {
      pushToast('只能拖动己方角色棋子', 'warn');
      return;
    }

    const pt = screenToWorld(e.clientX, e.clientY);
    setDraggingToken({
      id: token.id,
      x: token.x,
      y: token.y,
      offsetX: pt.x - token.x,
      offsetY: pt.y - token.y,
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

  const handleQuickAddMyPcToken = () => {
    socket.emit('token:add', {
      token: {
        name: character.name,
        kind: 'PC',
        ownerClientId: clientId,
        x: Math.round(gridSize * 3.5),
        y: Math.round(gridSize * 5.5),
        sizeInCells: 1,
        color: '#d97706',
        isHidden: false,
        label: character.name.slice(0, 2),
      },
    });
    pushToast(`已将【${character.name}】棋子放到战棋地图`, 'gold');
  };

  const handleCreateCustomToken = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTokenName.trim() || (newTokenKind === 'Monster' ? '怪物' : '角色');
    socket.emit('token:add', {
      token: {
        name,
        kind: role === 'DM' ? newTokenKind : 'PC',
        ownerClientId: newTokenKind === 'PC' ? clientId : undefined,
        x: Math.round(gridSize * 6.5),
        y: Math.round(gridSize * 5.5),
        sizeInCells: newTokenSize,
        color: newTokenColor,
        isHidden: role === 'DM' ? newTokenHidden : false,
        label: name.slice(0, 2),
      },
    });
    setNewTokenName('');
    setShowAddToken(false);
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
              title="选择与拖拽棋子 (V)"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                tool === 'select' ? 'bg-gold-500/20 text-gold-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              选择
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
          </div>

          <button
            type="button"
            onClick={() => setSnapToGrid((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${
              snapToGrid
                ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                : 'border-obsidian-700 bg-obsidian-950 text-slate-400'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            吸附网格
          </button>

          {/* Add Token */}
          <button
            type="button"
            onClick={handleQuickAddMyPcToken}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            <Plus className="h-3.5 w-3.5" />
            放置己方棋子
          </button>

          {role === 'DM' && (
            <>
              <button
                type="button"
                onClick={() => setShowAddToken((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-crimson-500/50 bg-crimson-900/40 px-2.5 py-1 font-semibold text-rose-200 hover:bg-crimson-700/50"
              >
                <Plus className="h-3.5 w-3.5" />
                添加怪物/NPC
              </button>

              <button
                type="button"
                onClick={() => mapUploadRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2.5 py-1 font-semibold text-gold-300 hover:bg-gold-500/25"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                上传地图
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

        {/* Right Controls: Grid size & Zoom */}
        <div className="flex items-center gap-2">
          {role === 'DM' && battleMap && (
            <div className="flex items-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1">
              <Grid className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-[11px] text-slate-400">网格</span>
              <input
                type="range"
                min={32}
                max={120}
                step={4}
                value={gridSize}
                onChange={(e) =>
                  socket.emit('map:update-config', { gridSize: Number(e.target.value) })
                }
                className="w-16 accent-gold-400"
              />
              <span className="font-mono text-[10px] text-gold-300">{gridSize}px</span>
            </div>
          )}

          <div className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-1.5 py-0.5">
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
      </div>

      {/* Map Name & Hint Bar */}
      <div className="flex items-center justify-between border-b border-obsidian-800 bg-obsidian-950/90 px-3 py-1 text-[11px] text-slate-400">
        <span className="truncate font-semibold text-slate-300">
          当前地图：{battleMap?.name || '加载中...'}
        </span>
        <span className="hidden sm:inline">
          提示：滚轮缩放 · 空白处左键拖拽平移 · 空白处<strong className="text-gold-400">右键拖拽测距</strong>
          {role === 'DM' && ' · 右键棋子可隐藏/显形怪物'}
        </span>
      </div>

      {/* Add Monster/NPC Popover */}
      {showAddToken && role === 'DM' && (
        <form
          onSubmit={handleCreateCustomToken}
          className="absolute left-3 top-24 z-30 w-72 space-y-2.5 rounded-xl border border-gold-500/40 bg-obsidian-900/95 p-3.5 text-xs shadow-2xl"
        >
          <div className="font-bold text-gold-300">新增棋子 Token</div>
          <input
            type="text"
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="名称（如：熊地精）"
            className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-slate-100"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={newTokenKind}
              onChange={(e) => setNewTokenKind(e.target.value as 'PC' | 'NPC' | 'Monster')}
              className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-100"
            >
              <option value="Monster">怪物 Monster</option>
              <option value="NPC">中立 NPC</option>
              <option value="PC">玩家 PC</option>
            </select>
            <select
              value={newTokenSize}
              onChange={(e) => setNewTokenSize(Number(e.target.value))}
              className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-100"
            >
              <option value={1}>中/小型 (1×1)</option>
              <option value={2}>大型 (2×2)</option>
              <option value={3}>巨型 (3×3)</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">颜色</span>
              <input
                type="color"
                value={newTokenColor}
                onChange={(e) => setNewTokenColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={newTokenHidden}
                onChange={(e) => setNewTokenHidden(e.target.checked)}
                className="accent-gold-400"
              />
              默认对玩家隐藏
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddToken(false)}
              className="rounded px-2.5 py-1 text-slate-400 hover:text-white"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-gold-500 px-3 py-1 font-bold text-obsidian-950 hover:bg-gold-400"
            >
              放置棋子
            </button>
          </div>
        </form>
      )}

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
          tool === 'ruler' ? 'cursor-crosshair' : tool === 'pan' ? 'cursor-grab' : 'cursor-default'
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
                className={`group absolute flex cursor-grab items-center justify-center rounded-full border-2 shadow-lg transition-shadow active:cursor-grabbing ${
                  token.isHidden
                    ? 'border-dashed border-purple-300 opacity-55'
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

                {/* Hidden Badge for DM */}
                {token.isHidden && role === 'DM' && (
                  <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-purple-700 text-white shadow">
                    <EyeOff className="h-3 w-3" />
                  </span>
                )}

                {/* Nameplate */}
                <div className="pointer-events-none absolute -bottom-5 whitespace-nowrap rounded bg-obsidian-950/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100 border border-obsidian-700/80 shadow">
                  {token.name}
                </div>
              </div>
            );
          })}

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
                    隐藏棋子（仅 DM 可见）
                  </>
                )}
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
        </div>
      )}
    </div>
  );
};
