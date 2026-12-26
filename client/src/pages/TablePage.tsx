import React, { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Crown,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelTopOpen,
  UserCircle2,
} from 'lucide-react';
import { useVttStore } from '../stores/useVttStore';
import { LeftSidebar } from '../components/layout/LeftSidebar';
import { RightSidebar } from '../components/layout/RightSidebar';
import { BattleMapCanvas } from '../components/map/BattleMapCanvas';
import { CharacterSheetView } from '../components/character/CharacterSheet';
import { CharacterDrawer } from '../components/character/CharacterDrawer';
import { WildShapeModal } from '../components/character/WildShapeModal';
import { DmConsole } from '../components/dm/DmConsole';
import { BestiaryPickerModal } from '../components/dm/BestiaryPickerModal';
import { DmBuffModal } from '../components/dm/DmBuffModal';
import { DmOverrideModal } from '../components/dm/DmOverrideModal';
import { DmPlayerSheetModal } from '../components/dm/DmPlayerSheetModal';
import { RoomSettingsModal } from '../components/dm/RoomSettingsModal';
import { CombatTurnDock } from '../components/combat/CombatTurnDock';
import { ReactionOverlayBanner } from '../components/combat/ReactionOverlayBanner';
import { HandoutAndOverlays } from '../components/handout/HandoutModal';

export const TablePage: React.FC = () => {
  const { role, activeTab, setActiveTab, setCharacterDrawerOpen, setRequestCheckModalOpen } =
    useVttStore();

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
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-gold-600/30 bg-obsidian-900/95 px-2.5">
          <div className="flex items-center gap-1.5">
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

            <nav className="ml-1 flex items-center gap-1 rounded-xl border border-obsidian-700/80 bg-obsidian-950 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'map'
                    ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                2D 战棋地图
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('character')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'character'
                    ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <UserCircle2 className="h-3.5 w-3.5" />
                完整人物卡
              </button>

              {/* Strictly DM-Only Tab */}
              {role === 'DM' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('dm')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === 'dm'
                      ? 'bg-gradient-to-r from-gold-600/35 to-amber-600/25 text-gold-300 border border-gold-400/60 shadow-gold'
                      : 'text-gold-400/80 hover:text-gold-300'
                  }`}
                >
                  <Crown className="h-3.5 w-3.5" />
                  DM 模组控制台
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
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

        {/* Active Center View */}
        <div className="relative flex-1 min-h-0 overflow-hidden">
          {activeTab === 'map' && <BattleMapCanvas />}
          {activeTab === 'character' && <CharacterSheetView />}
          {activeTab === 'dm' && role === 'DM' && <DmConsole />}
        </div>

        {/* BG3-Style Bottom Tactical Combat Turn Dock (PL Turn & DM Monster Stat Block) */}
        <CombatTurnDock />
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
      <ReactionOverlayBanner />
      <CharacterDrawer />
      <WildShapeModal />
      <HandoutAndOverlays />
      <BestiaryPickerModal />
      <DmOverrideModal />
      <DmBuffModal />
      <DmPlayerSheetModal />
      <RoomSettingsModal />
    </div>
  );
};
