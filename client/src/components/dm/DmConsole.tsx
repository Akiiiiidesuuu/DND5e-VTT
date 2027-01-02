import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  BookOpen,
  Crown,
  Download,
  Edit3,
  EyeOff,
  GitBranch,
  Map as MapIcon,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Upload,
  X,
} from 'lucide-react';
import {
  SAMPLE_GOBLIN_MODULE,
  sanitizeModulePackage5e,
  type ModuleEntity,
  type ModulePackage,
  type SceneStatus,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { loadSavedDmModule, useVttStore } from '../../stores/useVttStore';
import { downloadJsonFile } from '../../utils/imageCompress';
import { AssetDropSlot } from './AssetDropSlot';
import { EntityStatBlockModal } from './EntityStatBlockModal';
import { StoryFlowGraph } from './StoryFlowGraph';

export const DmConsole: React.FC = () => {
  const {
    role,
    module,
    activeSceneId,
    setActiveTab,
    setRequestCheckModalOpen,
    saveStatus,
    lastSavedAt,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      module: s.module,
      activeSceneId: s.activeSceneId,
      setActiveTab: s.setActiveTab,
      setRequestCheckModalOpen: s.setRequestCheckModalOpen,
      saveStatus: s.saveStatus,
      lastSavedAt: s.lastSavedAt,
      pushToast: s.pushToast,
    }))
  );
  const socket = getSocket();
  const fileRef = useRef<HTMLInputElement>(null);

  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(activeSceneId);
  const [sceneHistory, setSceneHistory] = useState<string[]>([]);
  const [activeSceneHistory, setActiveSceneHistory] = useState<string[]>([]);
  const [sceneSearch, setSceneSearch] = useState('');
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [editingScene, setEditingScene] = useState(false);
  const [inspectEntity, setInspectEntity] = useState<ModuleEntity | null>(null);

  const navigateToScene = (nextId: string, opts?: { focus?: boolean; skipHistory?: boolean }) => {
    if (!nextId) return;
    if (!opts?.skipHistory && selectedSceneId && selectedSceneId !== nextId) {
      setSceneHistory((prev) => [...prev.slice(-24), selectedSceneId]);
    }
    setSelectedSceneId(nextId);
    if (opts?.focus) {
      setFocusTrigger((n) => n + 1);
    }
  };

  const handleGoBackScene = () => {
    if (!module || sceneHistory.length === 0) return;
    const validHistory = sceneHistory.filter((id) => module.scenes.some((s) => s.id === id));
    if (validHistory.length === 0) {
      setSceneHistory([]);
      return;
    }
    const prevId = validHistory[validHistory.length - 1];
    setSceneHistory(validHistory.slice(0, -1));
    setSelectedSceneId(prevId);
    setFocusTrigger((n) => n + 1);
  };

  const matchedScenes = useMemo(() => {
    if (!module) return [];
    const q = sceneSearch.trim().toLowerCase();
    if (!q) return [];
    return module.scenes.filter((s) => {
      if (s.title.toLowerCase().includes(q)) return true;
      if (s.chapter.toLowerCase().includes(q)) return true;
      if (s.readAloud.toLowerCase().includes(q)) return true;
      if (s.dmSecrets.toLowerCase().includes(q)) return true;
      const entNames = s.linkedEntityIds
        .map((id) => module.entities.find((e) => e.id === id)?.name || '')
        .join(' ')
        .toLowerCase();
      return entNames.includes(q);
    });
  }, [module, sceneSearch]);

  const prevSceneInHistory =
    module && sceneHistory.length > 0
      ? module.scenes.find((s) => s.id === sceneHistory[sceneHistory.length - 1]) || null
      : null;

  const prevActiveSceneInHistory =
    module && activeSceneHistory.length > 0
      ? module.scenes.find((s) => s.id === activeSceneHistory[activeSceneHistory.length - 1]) || null
      : null;

  // Sync selectedSceneId when activeSceneId or module loads
  useEffect(() => {
    if (!module) return;
    if (!selectedSceneId || !module.scenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(activeSceneId || module.scenes[0]?.id || null);
    }
  }, [module, activeSceneId, selectedSceneId]);

  // Extra hard guard: never render anything for non-DM
  if (role !== 'DM') {
    return null;
  }

  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingModRef = useRef<{ mod: ModulePackage; activeId: string | null } | null>(null);

  const flushPendingModulePush = () => {
    if (pushTimerRef.current) {
      clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    if (pendingModRef.current) {
      const pending = pendingModRef.current;
      pendingModRef.current = null;
      socket.emit('dm:module-set', {
        module: pending.mod,
        activeSceneId: pending.activeId,
      });
    }
  };

  useEffect(() => {
    window.addEventListener('beforeunload', flushPendingModulePush);
    return () => {
      window.removeEventListener('beforeunload', flushPendingModulePush);
      flushPendingModulePush();
    };
  }, []);

  const pushModuleToServer = (nextMod: ModulePackage, nextActiveId?: string | null) => {
    pendingModRef.current = null;
    if (pushTimerRef.current) {
      clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    socket.emit('dm:module-set', {
      module: nextMod,
      activeSceneId: nextActiveId !== undefined ? nextActiveId : activeSceneId,
    });
  };

  const handleLoadSample = async () => {
    if (module) {
      const ok = await useVttStore.getState().requestConfirm({
        title: '覆盖当前模组？',
        message: `载入示例模组将覆盖当前正在运行的《${module.meta.title}》（包含现场绑定的地图与笔记），建议先导出备份。确定继续吗？`,
        confirmLabel: '确认覆盖载入',
        tone: 'danger',
      });
      if (!ok) return;
    }
    const cloned = JSON.parse(JSON.stringify(SAMPLE_GOBLIN_MODULE)) as ModulePackage;
    pushModuleToServer(cloned, cloned.scenes[0]?.id || null);
    setSelectedSceneId(cloned.scenes[0]?.id || null);
    pushToast('已载入示例模组《翡翠林道伏击战》！可立即测试一键切图、朗读与拉先攻', 'gold');
  };

  const handleLoadLocalDraft = async () => {
    const draft = loadSavedDmModule();
    if (!draft) {
      pushToast('本地暂无已保存的模组草稿', 'warn');
      return;
    }
    if (module) {
      const ok = await useVttStore.getState().requestConfirm({
        title: '用本地草稿覆盖当前模组？',
        message: `确定要用本地草稿《${draft.meta.title}》覆盖当前运行模组《${module.meta.title}》吗？（注：本地草稿不含超大图，完整还原请导入导出的 JSON）`,
        confirmLabel: '确认恢复草稿',
        tone: 'danger',
      });
      if (!ok) return;
    }
    pushModuleToServer(draft, draft.scenes[0]?.id || null);
    setSelectedSceneId(draft.scenes[0]?.id || null);
    pushToast(`已恢复上次保存的模组：${draft.meta.title}`, 'gold');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = sanitizeModulePackage5e(JSON.parse(await file.text()));
      if (module) {
        const ok = await useVttStore.getState().requestConfirm({
          title: '覆盖当前模组？',
          message: `确定要用导入的《${parsed.meta.title}》覆盖当前房间模组《${module.meta.title}》吗？`,
          confirmLabel: '确认覆盖导入',
          tone: 'danger',
        });
        if (!ok) return;
      }
      pushModuleToServer(parsed, parsed.scenes[0]?.id || null);
      setSelectedSceneId(parsed.scenes[0]?.id || null);
      pushToast(`模组《${parsed.meta.title}》导入成功！`, 'gold');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '模组 JSON 解析失败', 'error');
    }
  };

  const handleExportJson = () => {
    if (!module) return;
    downloadJsonFile(module, `${module.meta.title || 'dnd-module'}.json`);
    pushToast('模组 JSON 已导出（包含你现场绑定的图片与文本微调）', 'gold');
  };

  const currentScene = module?.scenes.find((s) => s.id === selectedSceneId) || null;
  const linkedMap =
    module && currentScene?.linkedMapId
      ? module.maps.find((m) => m.id === currentScene.linkedMapId) || null
      : null;
  const linkedEntities =
    module && currentScene
      ? currentScene.linkedEntityIds
          .map((id) => module.entities.find((e) => e.id === id))
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
      : [];

  const handleUpdateSceneField = (patch: Partial<NonNullable<typeof currentScene>>) => {
    if (!module || !currentScene) return;
    const nextMod: ModulePackage = {
      ...module,
      scenes: module.scenes.map((s) => (s.id === currentScene.id ? { ...s, ...patch } : s)),
    };
    // Update local UI immediately and debounce server sync by 500ms (flushed on unmount / beforeunload!)
    useVttStore.setState({ module: nextMod, saveStatus: 'saving' });
    pendingModRef.current = { mod: nextMod, activeId: activeSceneId };
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    pushTimerRef.current = setTimeout(() => {
      flushPendingModulePush();
    }, 500);
  };

  const handleBindMapImage = (mapId: string, dataUrl: string) => {
    if (!module) return;
    const nextMod: ModulePackage = {
      ...module,
      maps: module.maps.map((m) => (m.id === mapId ? { ...m, imageUrl: dataUrl } : m)),
    };
    pushModuleToServer(nextMod);
    pushToast('已为该地图绑定本地底图！点击「一键切换场景与地图」即可同步全员', 'gold');
  };

  const handleBindEntityAvatar = (entityId: string, dataUrl: string) => {
    if (!module) return;
    const nextMod: ModulePackage = {
      ...module,
      entities: module.entities.map((e) => (e.id === entityId ? { ...e, avatar: dataUrl } : e)),
    };
    pushModuleToServer(nextMod);
    pushToast('已绑定实体头像！', 'gold');
  };

  const handleToggleSceneStatus = (sceneId: string, status: SceneStatus) => {
    socket.emit('dm:scene-set-status', { sceneId, status });
  };

  const handleOneClickSwitchSceneAndMap = (sceneId: string, jumpToMapTab = false, skipActiveHistory = false) => {
    if (!skipActiveHistory && activeSceneId && activeSceneId !== sceneId) {
      setActiveSceneHistory((prev) => [...prev.slice(-14), activeSceneId]);
    }
    socket.emit('dm:scene-activate', {
      sceneId,
      switchMap: true,
      spawnPresetTokens: true,
      keepPcTokens: true,
    });
    navigateToScene(sceneId, { focus: true });
    pushToast('已切换场景与战棋地图（预设怪物已默认设为隐藏）', 'gold');
    if (jumpToMapTab) setActiveTab('map');
  };

  const handleRevertRoomMapToPrevScene = () => {
    if (!prevActiveSceneInHistory) return;
    const targetId = prevActiveSceneInHistory.id;
    setActiveSceneHistory((prev) => prev.slice(0, -1));
    handleOneClickSwitchSceneAndMap(targetId, false, true);
    pushToast(`↩️ 已将全员场景与地图回退至【${prevActiveSceneInHistory.title}】！`, 'gold');
  };

  const handleSendReadAloud = () => {
    if (!currentScene?.readAloud.trim()) return;
    socket.emit('dm:send-read-aloud', {
      title: '地下城主旁白',
      content: currentScene.readAloud,
    });
    pushToast('朗读文本已以无剧透羊皮纸卡片广播到公共日志！', 'gold');
  };

  const handlePullInitiative = () => {
    if (!currentScene) return;
    const monsters = linkedEntities.filter((e) => e.role === 'Monster');
    if (monsters.length === 0) {
      pushToast('当前场景未关联敌对怪物实体', 'warn');
      return;
    }
    socket.emit('dm:pull-scene-initiative', {
      sceneId: currentScene.id,
      entityIds: monsters.map((m) => m.id),
    });
    pushToast(`已将 ${monsters.length} 只怪物一键拉入左侧先攻追踪器并自动投掷先攻！`, 'gold');
  };

  const handlePushHandout = (title: string, content: string, imageUrl?: string) => {
    socket.emit('dm:push-handout', { title, content, imageUrl });
    pushToast(`线索《${title}》已推送到所有玩家屏幕！`, 'gold');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-obsidian-950">
      {/* Top DM Module Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-500/30 bg-obsidian-900/95 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Crown className="h-4 w-4 shrink-0 text-gold-400" />
          <span className="font-fantasy text-sm font-bold text-gold-300 truncate">
            {module ? module.meta.title : 'DM 模组控制台'}
          </span>
          {module?.meta.levelRange && (
            <span className="rounded bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold text-gold-300">
              推荐等级 {module.meta.levelRange}
            </span>
          )}
          {module && (
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                saveStatus === 'error'
                  ? 'border-rose-500/60 bg-crimson-950/50 text-rose-200'
                  : saveStatus === 'saving'
                    ? 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                    : 'border-obsidian-700 bg-obsidian-950 text-slate-400'
              }`}
            >
              {saveStatus === 'error'
                ? '⚠️ 本地缓存失败'
                : saveStatus === 'saving'
                  ? '⏳ 同步中…'
                  : lastSavedAt
                    ? `✓ 已保存 ${new Date(lastSavedAt).toTimeString().slice(0, 5)}`
                    : '✓ 自动同步'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-gold-600 to-gold-500 px-3 py-1.5 font-bold text-obsidian-950 shadow-gold hover:brightness-110"
          >
            <Sparkles className="h-3.5 w-3.5" />
            载入示例模组（哥布林伏击）
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2.5 py-1.5 font-semibold text-gold-300 hover:bg-gold-500/25"
          >
            <Upload className="h-3.5 w-3.5" />
            导入模组 JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            className="hidden"
          />
          {module && (
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-1.5 text-slate-200 hover:border-gold-500/40 hover:text-gold-300"
            >
              <Download className="h-3.5 w-3.5" />
              导出模组 JSON
            </button>
          )}
        </div>
      </div>

      {/* Empty State when no module loaded */}
      {!module ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="fantasy-panel max-w-lg rounded-2xl p-8 space-y-4">
            <Crown className="mx-auto h-12 w-12 text-gold-400" />
            <h3 className="font-fantasy text-xl font-bold text-gold-300">
              尚未加载跑团模组包
            </h3>
            <p className="text-xs leading-relaxed text-slate-400">
              支持导入标准 <code className="text-gold-300">.json</code> 模组包，亦可在右侧场景内绑定本地地图底图与角色立绘。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-4 py-2.5 text-xs font-bold text-obsidian-950 shadow-gold hover:bg-gold-400"
              >
                <Sparkles className="h-4 w-4" />
                立即体验内置《翡翠林道伏击战》
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-obsidian-700 bg-obsidian-850 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-gold-500/50"
              >
                <Download className="h-4 w-4" />
                选择本地 .json 文件
              </button>
              <button
                type="button"
                onClick={handleLoadLocalDraft}
                className="text-xs text-slate-400 underline hover:text-gold-300"
              >
                恢复上次草稿
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Split Panel: Left Story Flow DAG | Right Active Scene Controller */
        <div className="flex flex-1 min-h-0">
          {/* Left: Story Flow DAG */}
          <div className="flex w-[44%] min-w-[300px] flex-col border-r border-gold-600/25">
            <div className="flex items-center justify-between border-b border-obsidian-700/70 bg-obsidian-900/80 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 font-bold text-gold-300">
                <GitBranch className="h-4 w-4" />
                可视化剧情分支树（Story Flow）
              </span>
              <span className="text-[10px] text-slate-400">共 {module.scenes.length} 幕</span>
            </div>

            {/* V21: Real-Time Scene Search Bar */}
            <div className="border-b border-obsidian-800 bg-obsidian-950/90 px-3 py-2 space-y-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={sceneSearch}
                  onChange={(e) => setSceneSearch(e.target.value)}
                  placeholder="搜索场景标题、章节、NPC/怪物、朗读或秘闻..."
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-400 focus:outline-none"
                />
                {sceneSearch && (
                  <button
                    type="button"
                    onClick={() => setSceneSearch('')}
                    className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {sceneSearch.trim() && (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-gold-500/30 bg-obsidian-900/95 p-1.5">
                  {matchedScenes.length === 0 ? (
                    <div className="px-2 py-1 text-[11px] text-slate-500">
                      未找到包含“{sceneSearch.trim()}”的场景
                    </div>
                  ) : (
                    matchedScenes.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => navigateToScene(sc.id, { focus: true })}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] transition ${
                          sc.id === selectedSceneId
                            ? 'bg-gold-500/20 text-gold-200 font-bold'
                            : 'text-slate-200 hover:bg-obsidian-800'
                        }`}
                      >
                        <span className="truncate">
                          <span className="mr-1.5 text-[10px] text-gold-400">[{sc.chapter}]</span>
                          {sc.title}
                        </span>
                        {sc.id === activeSceneId && (
                          <span className="shrink-0 rounded bg-emerald-500/20 px-1 text-[9px] text-emerald-300">
                            进行中
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {module.meta.dmNotes && (
              <div className="border-b border-obsidian-800 bg-purple-950/25 px-3 py-2 text-[11px] text-purple-200/90">
                <strong className="text-purple-300">DM 备团总注：</strong>
                {module.meta.dmNotes}
              </div>
            )}

            <div className="flex-1 min-h-0">
              <StoryFlowGraph
                scenes={module.scenes}
                selectedSceneId={selectedSceneId}
                activeSceneId={activeSceneId}
                matchedSceneIds={matchedScenes.map((s) => s.id)}
                hasActiveSearch={Boolean(sceneSearch.trim())}
                focusTrigger={focusTrigger}
                onSelectScene={(id) => navigateToScene(id)}
                onToggleComplete={handleToggleSceneStatus}
              />
            </div>
          </div>

          {/* Right: Current Scene Controller */}
          <div className="flex-1 overflow-y-auto p-4 text-xs">
            {!currentScene ? (
              <div className="py-20 text-center text-slate-500">请从左侧剧情树选择一个场景节点</div>
            ) : (
              <div className="space-y-4">
                {/* Scene Header */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-obsidian-700/80 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold text-gold-300">
                        {currentScene.chapter}
                      </span>
                      {currentScene.id === activeSceneId && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          ● 全员当前所在场景
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 font-fantasy text-xl font-bold text-white">
                      {currentScene.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!prevSceneInHistory}
                      onClick={handleGoBackScene}
                      title={
                        prevSceneInHistory
                          ? `返回上次查看的场景：${prevSceneInHistory.title}`
                          : '暂无上一场景浏览记录'
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/45 bg-sky-950/50 px-2.5 py-1.5 font-semibold text-sky-200 hover:bg-sky-900/60 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      返回上一场景
                    </button>
                    {prevActiveSceneInHistory && (
                      <button
                        type="button"
                        onClick={handleRevertRoomMapToPrevScene}
                        title={`将全员当前场景与战棋地图一起回退到：${prevActiveSceneInHistory.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-950/45 px-2.5 py-1.5 font-semibold text-amber-200 hover:bg-amber-900/55"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        回退全员地图
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingScene((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold ${
                        editingScene
                          ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                          : 'border-obsidian-700 bg-obsidian-900 text-slate-300 hover:text-gold-300'
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {editingScene ? '完成文本微调' : '微调本幕文本'}
                    </button>
                  </div>
                </div>

                {/* One-Click Stage Controls */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => handleOneClickSwitchSceneAndMap(currentScene.id, false)}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-3 py-2.5 font-bold text-obsidian-950 shadow-gold transition hover:brightness-110"
                  >
                    <MapIcon className="h-4 w-4" />
                    一键切换场景与地图
                  </button>

                  <button
                    type="button"
                    onClick={handleSendReadAloud}
                    disabled={!currentScene.readAloud.trim()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-500/20 px-3 py-2.5 font-bold text-amber-200 transition hover:bg-amber-500/30 disabled:opacity-40"
                  >
                    <BookOpen className="h-4 w-4" />
                    发送朗读文本
                  </button>

                  <button
                    type="button"
                    onClick={handlePullInitiative}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/60 bg-crimson-900/50 px-3 py-2.5 font-bold text-rose-200 transition hover:bg-crimson-700/70"
                  >
                    <Swords className="h-4 w-4" />
                    一键拉入先攻 ({linkedEntities.filter((e) => e.role === 'Monster').length})
                  </button>
                </div>

                {/* Linked Map & Pure-Text Drop Slot */}
                {linkedMap && (
                  <div className="fantasy-panel rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gold-300">
                        关联战棋地图：{linkedMap.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOneClickSwitchSceneAndMap(currentScene.id, true)}
                        className="text-[11px] font-semibold text-sky-300 hover:underline"
                      >
                        切图并跳转到战棋画布 →
                      </button>
                    </div>
                    <AssetDropSlot
                      label={`为「${linkedMap.name}」绑定本地底图`}
                      imageUrl={linkedMap.imageUrl}
                      onBindImage={(url) => handleBindMapImage(linkedMap.id, url)}
                    />
                    <div className="text-[11px] text-slate-400">
                      预设棋子：{linkedMap.presetTokens.length} 个
                    </div>
                  </div>
                )}

                {/* Read-Aloud Parchment Card */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-300">朗读文本</span>
                    <button
                      type="button"
                      onClick={handleSendReadAloud}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-gold-300 hover:underline"
                    >
                      <Send className="h-3 w-3" />
                      发送到右侧公共日志
                    </button>
                  </div>
                  {editingScene ? (
                    <textarea
                      rows={4}
                      value={currentScene.readAloud}
                      onChange={(e) => handleUpdateSceneField({ readAloud: e.target.value })}
                      className="w-full rounded-xl border border-gold-500/50 bg-obsidian-900 p-3 text-slate-100"
                    />
                  ) : (
                    <div className="parchment-card rounded-xl p-3.5 font-serif text-sm leading-relaxed whitespace-pre-wrap">
                      {currentScene.readAloud || '（本场景暂无朗读文本）'}
                    </div>
                  )}
                </div>

                {/* DM Secrets (Strictly DM-only) */}
                <div className="rounded-xl border border-purple-500/40 bg-purple-950/25 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-purple-300">
                      <EyeOff className="h-4 w-4" />
                      DM 秘闻与检定 DC
                    </div>
                    <button
                      type="button"
                      onClick={() => setRequestCheckModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gold-400/50 bg-gold-500/15 px-2 py-1 text-[11px] font-bold text-gold-300 hover:bg-gold-500/25"
                    >
                      <BellRing className="h-3 w-3" />
                      向 PL 发起检定
                    </button>
                  </div>
                  {editingScene ? (
                    <textarea
                      rows={4}
                      value={currentScene.dmSecrets}
                      onChange={(e) => handleUpdateSceneField({ dmSecrets: e.target.value })}
                      className="w-full rounded-lg border border-purple-500/40 bg-obsidian-950 p-2.5 text-slate-200"
                    />
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed text-purple-100/90">
                      {currentScene.dmSecrets || '暂无额外 DM 秘闻'}
                    </p>
                  )}
                </div>

                {/* Linked Entities (Monsters & NPCs) */}
                {linkedEntities.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-gold-300">
                      本幕登场角色 / 怪物
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {linkedEntities.map((ent) => (
                        <div
                          key={ent.id}
                          onClick={() => setInspectEntity(ent)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') setInspectEntity(ent);
                          }}
                          className="group flex cursor-pointer items-start gap-3 rounded-xl border border-obsidian-700 bg-obsidian-900/90 p-2.5 transition hover:border-gold-500/60 hover:bg-obsidian-850"
                        >
                          <div onClick={(e) => e.stopPropagation()}>
                            <AssetDropSlot
                              label={ent.name}
                              imageUrl={ent.avatar}
                              compact
                              onBindImage={(url) => handleBindEntityAvatar(ent.id, url)}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-bold text-slate-100 group-hover:text-gold-200">
                                {ent.role === 'Monster' ? (
                                  <Skull className="h-3.5 w-3.5 text-rose-400" />
                                ) : (
                                  <Shield className="h-3.5 w-3.5 text-sky-400" />
                                )}
                                {ent.name}
                                <span className="rounded border border-gold-500/30 bg-gold-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
                                  查看数据卡
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono text-[11px]">
                                <span className="rounded bg-crimson-900/60 px-1.5 py-0.5 text-rose-200">
                                  HP {ent.hp}
                                </span>
                                <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-sky-300">
                                  AC {ent.ac}
                                </span>
                                <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-gold-300">
                                  先攻 {ent.initBonus >= 0 ? `+${ent.initBonus}` : ent.initBonus}
                                </span>
                              </div>
                            </div>
                            {ent.actions && (
                              <p className="mt-1 truncate text-[11px] text-slate-300">
                                <strong className="text-gold-400">动作：</strong>
                                {ent.actions}
                              </p>
                            )}
                            {ent.personality && (
                              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                                <strong className="text-slate-300">扮演：</strong>
                                {ent.personality}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Handouts */}
                {currentScene.handouts.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-gold-300">本幕可推送线索（Handouts）</div>
                    <div className="space-y-2">
                      {currentScene.handouts.map((ho, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-3 rounded-xl border border-gold-500/35 bg-obsidian-900/90 p-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-gold-200">
                              <ScrollText className="h-3.5 w-3.5 text-gold-400" />
                              {ho.title}
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                              {ho.content}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handlePushHandout(ho.title, ho.content, ho.imageUrl)}
                            className="shrink-0 rounded-lg bg-gold-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-gold-400"
                          >
                            推送线索
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Branch Jumps */}
                <div className="rounded-xl border border-obsidian-700 bg-obsidian-900/80 p-3">
                  <div className="mb-2 font-bold text-slate-200">
                    快速跳转分支（根据玩家选择切入下一节点）
                  </div>
                  {currentScene.branches.length === 0 ? (
                    <div className="text-slate-500">本场景为当前剧情线的末端节点。</div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {currentScene.branches.map((br, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            handleToggleSceneStatus(currentScene.id, 'completed');
                            navigateToScene(br.targetSceneId, { focus: true });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-gold-500/50 bg-gold-500/15 px-3.5 py-2 font-semibold text-gold-200 transition hover:bg-gold-500/30"
                        >
                          {br.label}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Entity Full 5e StatBlock Preview Modal */}
      <EntityStatBlockModal entity={inspectEntity} onClose={() => setInspectEntity(null)} />
    </div>
  );
};
