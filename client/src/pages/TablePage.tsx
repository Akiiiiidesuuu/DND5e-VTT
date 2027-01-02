import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  BookOpen,
  Compass,
  Crown,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelTopOpen,
  UserCircle2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { formatGameClock5e } from '@dnd-vtt/shared';
import { useVttStore } from '../stores/useVttStore';
import { ambientAudioEngine } from '../utils/ambientAudioEngine';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { LeftSidebar } from '../components/layout/LeftSidebar';
import { RightSidebar } from '../components/layout/RightSidebar';
import { BattleMapCanvas } from '../components/map/BattleMapCanvas';
import { CharacterDrawer } from '../components/character/CharacterDrawer';
import { WildShapeModal } from '../components/character/WildShapeModal';
import { DmBuffModal } from '../components/dm/DmBuffModal';
import { DmOverrideModal } from '../components/dm/DmOverrideModal';
import { CombatTurnDock } from '../components/combat/CombatTurnDock';
import { ReactionOverlayBanner } from '../components/combat/ReactionOverlayBanner';
import { HandoutAndOverlays } from '../components/handout/HandoutModal';

// Code-split heavy secondary views & modals to keep initial map boot snappy
const CharacterSheetView = lazy(() =>
  import('../components/character/CharacterSheet').then((m) => ({ default: m.CharacterSheetView }))
);
const DmConsole = lazy(() =>
  import('../components/dm/DmConsole').then((m) => ({ default: m.DmConsole }))
);
const BestiaryPickerModal = lazy(() =>
  import('../components/dm/BestiaryPickerModal').then((m) => ({ default: m.BestiaryPickerModal }))
);
const DmPlayerSheetModal = lazy(() =>
  import('../components/dm/DmPlayerSheetModal').then((m) => ({ default: m.DmPlayerSheetModal }))
);
const DmToolboxModal = lazy(() =>
  import('../components/dm/DmToolboxModal').then((m) => ({ default: m.DmToolboxModal }))
);
const PartyHubModal = lazy(() =>
  import('../components/party/PartyHubModal').then((m) => ({ default: m.PartyHubModal }))
);
const RoomSettingsModal = lazy(() =>
  import('../components/dm/RoomSettingsModal').then((m) => ({ default: m.RoomSettingsModal }))
);

const LazyFallback: React.FC = () => (
  <div className="flex h-full w-full items-center justify-center bg-obsidian-950/80 text-xs text-gold-300/80">
    正在载入模块...
  </div>
);

export const TablePage: React.FC = () => {
  const {
    connected,
    reconnectingAttempt,
    reconnectFailed,
    retryConnection,
    leaveRoom,
    role,
    activeTab,
    setActiveTab,
    setCharacterDrawerOpen,
    setRequestCheckModalOpen,
    setDmToolboxOpen,
    setPartyHubOpen,
    bestiaryModalOpen,
    inspectedPlayerClientId,
    dmToolboxOpen,
    partyHubOpen,
    roomSettingsOpen,
    containersCount,
    gameClock,
    ambientAudio,
    localAudioMuted,
    setLocalAudioMuted,
    localSfxMuted,
    setLocalSfxMuted,
  } = useVttStore(
    useShallow((s) => ({
      connected: s.connected,
      reconnectingAttempt: s.reconnectingAttempt,
      reconnectFailed: s.reconnectFailed,
      retryConnection: s.retryConnection,
      leaveRoom: s.leaveRoom,
      role: s.role,
      activeTab: s.activeTab,
      setActiveTab: s.setActiveTab,
      setCharacterDrawerOpen: s.setCharacterDrawerOpen,
      setRequestCheckModalOpen: s.setRequestCheckModalOpen,
      setDmToolboxOpen: s.setDmToolboxOpen,
      setPartyHubOpen: s.setPartyHubOpen,
      bestiaryModalOpen: s.bestiaryModalOpen,
      inspectedPlayerClientId: s.inspectedPlayerClientId,
      dmToolboxOpen: s.dmToolboxOpen,
      partyHubOpen: s.partyHubOpen,
      roomSettingsOpen: s.roomSettingsOpen,
      containersCount: s.containers.length,
      gameClock: s.gameClock,
      ambientAudio: s.ambientAudio,
      localAudioMuted: s.localAudioMuted,
      setLocalAudioMuted: s.setLocalAudioMuted,
      localSfxMuted: s.localSfxMuted,
      setLocalSfxMuted: s.setLocalSfxMuted,
    }))
  );

  useEffect(() => {
    ambientAudioEngine.sync(
      ambientAudio.presetId,
      ambientAudio.playing,
      ambientAudio.volume,
      localAudioMuted
    );
  }, [ambientAudio.presetId, ambientAudio.playing, ambientAudio.volume, localAudioMuted]);

  useEffect(() => {
    return () => {
      ambientAudioEngine.stop();
    };
  }, []);

  const clockLabel = formatGameClock5e(gameClock).formatted;

  const [leftWidth, setLeftWidth] = useState(290);
  const [rightWidth, setRightWidth] = useState(340);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  const resizingRef = useRef<'left' | 'right' | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      if (resizingRef.current === 'left') {
        setLeftWidth(Math.max(220, Math.min(460, e.clientX)));
      } else {
        setRightWidth(Math.max(260, Math.min(500, window.innerWidth - e.clientX)));
      }
    };
    const onUp = () => {
      resizingRef.current = null;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
  }, []);

  const startResize = (side: 'left' | 'right') => {
    resizingRef.current = side;
    document.body.style.cursor = 'col-resize';
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-obsidian-950">
      {/* Left Sidebar: Room, Members, Initiative Tracker */}
      {!leftCollapsed && (
        <>
          <aside
            style={{ width: leftWidth }}
            className="h-full shrink-0 border-r border-gold-600/25 overflow-hidden"
          >
            <LeftSidebar />
          </aside>
          <div
            onMouseDown={() => startResize('left')}
            title="拖拽调整左侧栏宽度"
            className="w-1 shrink-0 cursor-col-resize bg-transparent transition hover:bg-gold-500/50"
          />
        </>
      )}

      {/* Center Stage: Top Tabs + Active View */}
      <main className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
        {/* Top Tab Navigation Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-gold-600/30 bg-obsidian-900/95 px-2.5 overflow-x-auto">
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLeftCollapsed((v) => !v)}
              title={leftCollapsed ? '展开左侧战斗栏' : '折叠左侧战斗栏'}
              className="rounded-lg border border-obsidian-700 bg-obsidian-950 p-1.5 text-slate-400 hover:border-gold-500/40 hover:text-gold-300"
            >
              {leftCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <nav className="ml-0.5 flex items-center gap-1 rounded-xl border border-obsidian-700/80 bg-obsidian-950 p-1 whitespace-nowrap">
              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  activeTab === 'map'
                    ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">2D </span>战棋地图
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('character')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  activeTab === 'character'
                    ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <UserCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">完整</span>人物卡
              </button>

              {/* Strictly DM-Only Tab */}
              {role === 'DM' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('dm')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    activeTab === 'dm'
                      ? 'bg-gradient-to-r from-gold-600/35 to-amber-600/25 text-gold-300 border border-gold-400/60 shadow-gold'
                      : 'text-gold-400/80 hover:text-gold-300'
                  }`}
                >
                  <Crown className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">DM </span>模组控制台
                </button>
              )}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            {/* Compact Clock + Audio Mute + DM Toolbox / 5e Screen Pill */}
            <button
              type="button"
              onClick={() => setDmToolboxOpen(true)}
              title={
                role === 'DM'
                  ? '打开 DM 跑团工具箱（遭遇计算器、分赃、群体/对抗/盲骰检定、巢穴动作、吞咽、时钟、氛围音、5e 帷幕）'
                  : '查看冒险时钟、氛围音与 5e 规则速查表'
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-obsidian-950 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:border-gold-400 hover:text-gold-200"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-gold-400" />
              <span>{role === 'DM' ? '工具箱' : '5e速查'}</span>
              <span className="hidden font-mono text-[10px] text-slate-400 2xl:inline">
                {clockLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPartyHubOpen(true)}
              title="冒险志：商店与战利品宝箱、任务板与 NPC 态度档案、战报 MVP 与一键导出"
              className="relative inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-obsidian-950 px-2.5 py-1.5 text-xs font-bold text-emerald-200 transition hover:border-emerald-400 hover:text-emerald-100"
            >
              <Compass className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>冒险志</span>
              {containersCount > 0 && (
                <span className="rounded-full bg-gold-400 px-1 text-[9px] font-extrabold text-obsidian-950">
                  {containersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setLocalSfxMuted(!localSfxMuted)}
              title={localSfxMuted ? '交互音效已静音（点击开启掷骰/回合提示音）' : '交互音效已开启（点击静音）'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-bold transition ${
                localSfxMuted
                  ? 'border-obsidian-700 bg-obsidian-950 text-slate-500'
                  : 'border-gold-500/40 bg-obsidian-950 text-gold-300 hover:border-gold-400'
              }`}
            >
              {localSfxMuted ? '🔕' : '🔔'}
            </button>

            {ambientAudio.playing && ambientAudio.presetId !== 'none' && (
              <button
                type="button"
                onClick={() => setLocalAudioMuted(!localAudioMuted)}
                title={localAudioMuted ? '点击恢复房间氛围音' : '点击本地静音氛围音'}
                className={`rounded-lg border p-1.5 transition ${
                  localAudioMuted
                    ? 'border-rose-500/50 bg-crimson-950/50 text-rose-300'
                    : 'border-purple-400/50 bg-purple-950/50 text-purple-200 animate-pulse'
                }`}
              >
                {localAudioMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            )}

            {/* DM One-Click Request Check Button */}
            {role === 'DM' && (
              <button
                type="button"
                onClick={() => setRequestCheckModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400/60 bg-gold-500/20 px-2.5 py-1.5 text-xs font-bold text-gold-300 shadow-gold transition hover:bg-gold-500/30"
              >
                <BellRing className="h-3.5 w-3.5" />
                点名检定
              </button>
            )}

            {/* Independent Character Drawer Button for quick map+sheet dual usage */}
            {activeTab !== 'character' && (
              <button
                type="button"
                onClick={() => setCharacterDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
              >
                <PanelTopOpen className="h-3.5 w-3.5" />
                浮窗人物卡
              </button>
            )}

            <button
              type="button"
              onClick={() => setRightCollapsed((v) => !v)}
              title={rightCollapsed ? '展开右侧掷骰日志栏' : '折叠右侧掷骰日志栏'}
              className="rounded-lg border border-obsidian-700 bg-obsidian-950 p-1.5 text-slate-400 hover:border-gold-500/40 hover:text-gold-300"
            >
              {rightCollapsed ? (
                <PanelRightOpen className="h-4 w-4" />
              ) : (
                <PanelRightClose className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Connection Drop Reconnect Banner */}
        {!connected && (
          <div
            className={`flex shrink-0 flex-wrap items-center justify-center gap-2 border-b px-3 py-1.5 text-xs font-bold ${
              reconnectFailed
                ? 'border-crimson-500/60 bg-crimson-950/90 text-rose-200'
                : 'border-amber-500/40 bg-amber-950/90 text-amber-200'
            }`}
          >
            <WifiOff
              className={`h-3.5 w-3.5 ${
                reconnectFailed ? 'text-rose-400' : 'animate-pulse text-amber-400'
              }`}
            />
            <span>
              {reconnectFailed
                ? '与桌台服务器断开连接，自动重连已停止，请检查网络后重试。'
                : `与桌台服务器连接暂时中断，正在自动重连${reconnectingAttempt > 0 ? `（第 ${reconnectingAttempt} 次）` : ''}…`}
            </span>
            <button
              type="button"
              onClick={retryConnection}
              className="rounded-md border border-gold-400/60 bg-gold-500/20 px-2 py-0.5 text-[11px] font-bold text-gold-200 hover:bg-gold-500/35"
            >
              立即重连
            </button>
            {reconnectFailed && (
              <button
                type="button"
                onClick={() => leaveRoom({ silent: true })}
                className="rounded-md border border-obsidian-600 bg-obsidian-900 px-2 py-0.5 text-[11px] font-semibold text-slate-300 hover:text-white"
              >
                返回大厅
              </button>
            )}
          </div>
        )}

        {/* Active Center View */}
        <div className="relative flex-1 min-h-0 overflow-hidden">
          {activeTab === 'map' && (
            <ErrorBoundary>
              <BattleMapCanvas />
            </ErrorBoundary>
          )}
          {activeTab === 'character' && (
            <ErrorBoundary>
              <Suspense fallback={<LazyFallback />}>
                <CharacterSheetView />
              </Suspense>
            </ErrorBoundary>
          )}
          {activeTab === 'dm' && role === 'DM' && (
            <ErrorBoundary>
              <Suspense fallback={<LazyFallback />}>
                <DmConsole />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>

        {/* BG3-Style Bottom Tactical Combat Turn Dock (PL Turn & DM Monster Stat Block) */}
        <ErrorBoundary>
          <CombatTurnDock />
        </ErrorBoundary>
      </main>

      {/* Right Sidebar: Dice & Log Feed */}
      {!rightCollapsed && (
        <>
          <div
            onMouseDown={() => startResize('right')}
            title="拖拽调整右侧栏宽度"
            className="w-1 shrink-0 cursor-col-resize bg-transparent transition hover:bg-gold-500/50"
          />
          <aside
            style={{ width: rightWidth }}
            className="h-full shrink-0 border-l border-gold-600/25 overflow-hidden"
          >
            <RightSidebar />
          </aside>
        </>
      )}

      {/* Overlays: Floating Character Drawer, Handout Modal, Concentration Alert, Reaction Banner, Toasts */}
      <ErrorBoundary>
        <ReactionOverlayBanner />
        <CharacterDrawer />
        <WildShapeModal />
        <HandoutAndOverlays />
        <Suspense fallback={null}>
          {bestiaryModalOpen && <BestiaryPickerModal />}
          {inspectedPlayerClientId && <DmPlayerSheetModal />}
          {dmToolboxOpen && <DmToolboxModal />}
          {partyHubOpen && <PartyHubModal />}
          {roomSettingsOpen && <RoomSettingsModal />}
        </Suspense>
        <DmOverrideModal />
        <DmBuffModal />
      </ErrorBoundary>
    </div>
  );
};
