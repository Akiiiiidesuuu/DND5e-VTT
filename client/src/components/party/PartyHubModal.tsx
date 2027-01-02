import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Compass,
  Download,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  FACTION_META,
  formatSessionRecapMarkdown5e,
  type FactionType,
  type InventoryItem,
  type RoomContainer,
  type RoomContainerItem,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

type HubTab = 'containers' | 'journal' | 'recap';

const QUICK_SHOP_PRESETS: Array<Omit<RoomContainerItem, 'id'>> = [
  { name: '治疗药水 (2d4+2)', kind: 'consumable', quantity: 5, priceGp: 50, description: '饮用回复 2d4+2 点生命值' },
  { name: '精良治疗药水 (4d4+4)', kind: 'consumable', quantity: 2, priceGp: 150, description: '饮用回复 4d4+4 点生命值' },
  { name: '治疗包 (10次)', kind: 'consumable', quantity: 3, priceGp: 5, description: '无需检定稳定 0 HP 昏迷盟友' },
  { name: '圣水', kind: 'consumable', quantity: 4, priceGp: 25, description: '投掷对邪魔或不死生物造成 2d6 光耀伤害' },
  { name: '炽火胶', kind: 'consumable', quantity: 3, priceGp: 50, description: '命中造成持续 1d4 火焰伤害' },
  { name: '魔法卷轴：护盾术', kind: 'consumable', quantity: 2, priceGp: 75, spellId: 'sp-shield', spellLevel: 1, description: '1 环反应法术卷轴' },
  { name: '魔法卷轴：火球术', kind: 'consumable', quantity: 1, priceGp: 300, spellId: 'sp-fireball', spellLevel: 3, description: '3 环法术卷轴' },
  { name: '+1 魔法长剑', kind: 'weapon', quantity: 1, priceGp: 500, damageExpr: '1d8+1', damageType: '挥砍', description: '命中与伤害 +1 的精锻魔法长剑' },
];

export const PartyHubModal: React.FC = () => {
  const {
    role,
    roomCode,
    module,
    character,
    containers,
    quests,
    knownNpcs,
    sessionStats,
    logs,
    partyHubOpen,
    setPartyHubOpen,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      roomCode: s.roomCode,
      module: s.module,
      character: s.character,
      containers: s.containers,
      quests: s.quests,
      knownNpcs: s.knownNpcs,
      sessionStats: s.sessionStats,
      logs: s.logs,
      partyHubOpen: s.partyHubOpen,
      setPartyHubOpen: s.setPartyHubOpen,
      pushToast: s.pushToast,
    }))
  );
  const socket = getSocket();

  const [tab, setTab] = useState<HubTab>('containers');

  // DM Shop/Chest Creator State
  const [newContKind, setNewContKind] = useState<'shop' | 'chest'>('shop');
  const [newContTitle, setNewContTitle] = useState('铁匠与炼金补给铺');
  const [newContDesc, setNewContDesc] = useState('');
  const [addingItemToId, setAddingItemToId] = useState<string | null>(null);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemKind, setCustomItemKind] = useState<InventoryItem['kind']>('gear');
  const [customItemPrice, setCustomItemPrice] = useState(25);
  const [customItemQty, setCustomItemQty] = useState(1);

  // DM Quest Creator State
  const [qTitle, setQTitle] = useState('');
  const [qKind, setQKind] = useState<'main' | 'side'>('main');
  const [qSummary, setQSummary] = useState('');

  // DM Known NPC Creator State
  const [npcName, setNpcName] = useState('');
  const [npcRole, setNpcRole] = useState('');
  const [npcFaction, setNpcFaction] = useState<FactionType>('neutral');
  const [npcGroup, setNpcGroup] = useState('');
  const [npcNotes, setNpcNotes] = useState('');

  const recapRows = useMemo(() => {
    return Object.values(sessionStats?.byActor || {}).sort(
      (a, b) => b.damageDealt - a.damageDealt || b.healingDone - a.healingDone
    );
  }, [sessionStats]);

  if (!partyHubOpen) return null;

  const isDm = role === 'DM';

  const handleCreateContainer = () => {
    const title = newContTitle.trim() || (newContKind === 'shop' ? '旅途商店' : '战利品宝箱');
    socket.emit(
      'room:upsert-container',
      {
        container: {
          kind: newContKind,
          title,
          description: newContDesc.trim() || undefined,
          openToPlayers: true,
          items:
            newContKind === 'shop'
              ? QUICK_SHOP_PRESETS.slice(0, 4).map((p, i) => ({
                  ...p,
                  id: `init-${Date.now()}-${i}`,
                }))
              : [],
        },
      },
      (res: { ok: boolean }) => {
        if (res?.ok) {
          pushToast(`✨ 已创建并开放「${title}」！`, 'gold');
          setNewContTitle(newContKind === 'shop' ? '神秘杂货铺' : '地城战利品宝箱');
          setNewContDesc('');
        }
      }
    );
  };

  const handleAddItemToContainer = (cont: RoomContainer, item: Omit<RoomContainerItem, 'id'>) => {
    socket.emit('room:upsert-container', {
      container: {
        ...cont,
        items: [
          ...cont.items,
          { ...item, id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
        ],
      },
    });
  };

  const handleRemoveItemFromContainer = (cont: RoomContainer, itemId: string) => {
    socket.emit('room:upsert-container', {
      container: {
        ...cont,
        items: cont.items.filter((i) => i.id !== itemId),
      },
    });
  };

  const handleBuyOrTake = (cont: RoomContainer, item: RoomContainerItem) => {
    socket.emit(
      'room:container-take-or-buy',
      {
        containerId: cont.id,
        itemId: item.id,
        quantity: 1,
        buyerGp: character.currency?.gp ?? 0,
      },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) {
          pushToast(`🚫 ${res.error}`, 'error');
        }
      }
    );
  };

  const downloadTextFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMarkdown = () => {
    const md = formatSessionRecapMarkdown5e({
      roomCode: roomCode || 'LOCAL',
      moduleTitle: module?.meta?.title,
      stats: sessionStats,
      quests,
      logs,
    });
    downloadTextFile(
      `DND5e-战报-${roomCode || 'session'}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    pushToast('📜 已导出 Markdown 跑团战报！', 'gold');
  };

  const handleExportHtml = () => {
    const md = formatSessionRecapMarkdown5e({
      roomCode: roomCode || 'LOCAL',
      moduleTitle: module?.meta?.title,
      stats: sessionStats,
      quests,
      logs,
    });
    const escaped = md
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>秘境桌台跑团战报 · ${roomCode || ''}</title>
<style>
  body { background:#0d1018; color:#e2e8f0; font-family: system-ui, "Microsoft YaHei", sans-serif; max-width: 880px; margin: 32px auto; padding: 24px; line-height: 1.7; }
  .card { background:#141926; border:1px solid rgba(226,190,88,0.45); border-radius:16px; padding:28px; box-shadow: 0 20px 50px rgba(0,0,0,0.5); }
  pre { white-space: pre-wrap; font-family: inherit; margin: 0; font-size: 14px; }
</style>
</head>
<body><div class="card"><pre>${escaped}</pre></div></body>
</html>`;
    downloadTextFile(
      `DND5e-战报-${roomCode || 'session'}.html`,
      html,
      'text/html;charset=utf-8'
    );
    pushToast('🏆 已导出 HTML 精美战报！', 'gold');
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setPartyHubOpen(false)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gold-500/45 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700/80 bg-obsidian-900/95 px-4 py-3">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-gold-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              冒险志 · 商店宝箱、任务档案与战报
            </h2>
            {!isDm && (
              <span className="rounded-md border border-gold-500/35 bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] text-gold-300">
                🪙 我的金币：{character.currency?.gp ?? 0} GP
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPartyHubOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-obsidian-800 bg-obsidian-900/60 px-4 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('containers')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'containers'
                ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            商店与宝箱 ({containers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('journal')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'journal'
                ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            任务板 & NPC 档案 ({quests.length + knownNpcs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('recap')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'recap'
                ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            战报 MVP 与导出
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* TAB 1: SHOPS & LOOT CHESTS */}
          {tab === 'containers' && (
            <>
              {isDm && (
                <div className="rounded-xl border border-gold-500/35 bg-obsidian-900/75 p-3 space-y-2">
                  <div className="font-bold text-gold-300">🏪 DM 发布新商店或战利品宝箱</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={newContKind}
                      onChange={(e) => {
                        const k = e.target.value as 'shop' | 'chest';
                        setNewContKind(k);
                        setNewContTitle(k === 'shop' ? '铁匠与炼金补给铺' : '地城战利品宝箱');
                      }}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                    >
                      <option value="shop">🏪 商店（明码标价扣金币）</option>
                      <option value="chest">🎁 战利品宝箱（免费自取）</option>
                    </select>
                    <input
                      type="text"
                      value={newContTitle}
                      onChange={(e) => setNewContTitle(e.target.value)}
                      placeholder="商店或宝箱名称"
                      className="min-w-[140px] flex-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-slate-100"
                    />
                    <input
                      type="text"
                      value={newContDesc}
                      onChange={(e) => setNewContDesc(e.target.value)}
                      placeholder="简介/店主描述（选填）"
                      className="min-w-[150px] flex-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleCreateContainer}
                      className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-3 py-1 font-extrabold text-obsidian-950 hover:bg-gold-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      发布并开放
                    </button>
                  </div>
                </div>
              )}

              {containers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-obsidian-700 py-10 text-center text-slate-500">
                  {isDm
                    ? '尚未创建商店或战利品宝箱。点击上方即可一键生成并开放给玩家自由选购或摸尸！'
                    : '当前暂无向冒险队开放的商店或战利品宝箱。'}
                </div>
              ) : (
                <div className="space-y-3">
                  {containers.map((cont) => (
                    <div
                      key={cont.id}
                      className="rounded-xl border border-obsidian-700/85 bg-obsidian-900/75 p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-gold-200">
                            {cont.kind === 'shop' ? '🏪' : '🎁'} {cont.title}
                          </span>
                          {cont.description && (
                            <span className="text-[11px] text-slate-400">— {cont.description}</span>
                          )}
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              cont.openToPlayers
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                : 'bg-obsidian-800 text-slate-400'
                            }`}
                          >
                            {cont.openToPlayers ? '对玩家开放' : '仅 DM 可见'}
                          </span>
                        </div>
                        {isDm && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                socket.emit('room:upsert-container', {
                                  container: { ...cont, openToPlayers: !cont.openToPlayers },
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-obsidian-700 bg-obsidian-950 px-2 py-0.5 text-[11px] text-slate-300 hover:text-gold-200"
                            >
                              {cont.openToPlayers ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                              {cont.openToPlayers ? '关闭' : '开放'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setAddingItemToId((cur) => (cur === cont.id ? null : cont.id))
                              }
                              className="rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25"
                            >
                              + 上架物品
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await useVttStore.getState().requestConfirm({
                                  title: `删除「${cont.title}」？`,
                                  message: '确定要删除此商店/宝箱及其中的所有物品吗？',
                                  confirmLabel: '确认删除',
                                  tone: 'danger',
                                });
                                if (ok) socket.emit('room:remove-container', { containerId: cont.id });
                              }}
                              className="rounded p-1 text-slate-400 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {isDm && addingItemToId === cont.id && (
                        <div className="space-y-2 rounded-lg border border-sky-500/35 bg-obsidian-950 p-2.5">
                          <div className="flex flex-wrap gap-1">
                            {QUICK_SHOP_PRESETS.map((p) => (
                              <button
                                key={p.name}
                                type="button"
                                onClick={() => handleAddItemToContainer(cont, p)}
                                className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-0.5 text-[10px] text-amber-200 hover:border-gold-400"
                              >
                                + {p.name} ({p.priceGp}GP)
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-obsidian-800 pt-2">
                            <input
                              type="text"
                              value={customItemName}
                              onChange={(e) => setCustomItemName(e.target.value)}
                              placeholder="自定义物品名"
                              className="min-w-[130px] flex-1 rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                            />
                            <select
                              value={customItemKind}
                              onChange={(e) => setCustomItemKind(e.target.value as InventoryItem['kind'])}
                              className="rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-slate-200"
                            >
                              <option value="consumable">消耗品</option>
                              <option value="weapon">武器</option>
                              <option value="armor">护甲</option>
                              <option value="gear">杂物/装备</option>
                            </select>
                            {cont.kind === 'shop' && (
                              <input
                                type="number"
                                min={0}
                                value={customItemPrice}
                                onChange={(e) => setCustomItemPrice(Math.max(0, Number(e.target.value) || 0))}
                                className="w-16 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 font-mono text-gold-300"
                                title="单价 GP"
                              />
                            )}
                            <input
                              type="number"
                              min={1}
                              value={customItemQty}
                              onChange={(e) => setCustomItemQty(Math.max(1, Number(e.target.value) || 1))}
                              className="w-14 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 font-mono text-slate-200"
                              title="数量"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!customItemName.trim()) return;
                                handleAddItemToContainer(cont, {
                                  name: customItemName.trim(),
                                  kind: customItemKind,
                                  priceGp: cont.kind === 'shop' ? customItemPrice : 0,
                                  quantity: customItemQty,
                                });
                                setCustomItemName('');
                              }}
                              className="rounded bg-sky-500 px-2.5 py-1 font-bold text-obsidian-950 hover:bg-sky-400"
                            >
                              添加
                            </button>
                          </div>
                        </div>
                      )}

                      {cont.items.length === 0 ? (
                        <div className="py-3 text-center text-[11px] text-slate-500">已被清空，暂无物品。</div>
                      ) : (
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {cont.items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-obsidian-800 bg-obsidian-950 px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-bold text-slate-100">{item.name}</span>
                                  <span className="rounded bg-obsidian-800 px-1 font-mono text-[10px] text-slate-300">
                                    ×{item.quantity}
                                  </span>
                                </div>
                                {item.description && (
                                  <div className="truncate text-[10px] text-slate-400">{item.description}</div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {!isDm ? (
                                  <button
                                    type="button"
                                    disabled={cont.kind === 'shop' && (character.currency?.gp ?? 0) < item.priceGp}
                                    onClick={() => handleBuyOrTake(cont, item)}
                                    className="rounded-lg border border-gold-400/60 bg-gold-500/25 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    {cont.kind === 'shop' ? `买 ${item.priceGp} GP` : '拾取'}
                                  </button>
                                ) : (
                                  <>
                                    {cont.kind === 'shop' && (
                                      <span className="font-mono text-[11px] text-gold-300">{item.priceGp} GP</span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItemFromContainer(cont, item.id)}
                                      className="text-slate-500 hover:text-rose-400"
                                    >
                                      ×
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 2: SHARED QUEST JOURNAL & KNOWN NPC ATTITUDE DIRECTORY */}
          {tab === 'journal' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Quests Column */}
              <div className="space-y-2.5">
                <div className="font-bold text-gold-300">📜 冒险任务板（全队共享）</div>
                {isDm && (
                  <div className="space-y-1.5 rounded-xl border border-obsidian-800 bg-obsidian-900/75 p-2.5">
                    <div className="flex gap-1.5">
                      <select
                        value={qKind}
                        onChange={(e) => setQKind(e.target.value as 'main' | 'side')}
                        className="rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 text-slate-200"
                      >
                        <option value="main">主线</option>
                        <option value="side">支线</option>
                      </select>
                      <input
                        type="text"
                        value={qTitle}
                        onChange={(e) => setQTitle(e.target.value)}
                        placeholder="任务标题..."
                        className="flex-1 rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                      />
                    </div>
                    <input
                      type="text"
                      value={qSummary}
                      onChange={(e) => setQSummary(e.target.value)}
                      placeholder="当前目标与线索备注..."
                      className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!qTitle.trim()) return;
                        socket.emit('room:upsert-quest', {
                          quest: { title: qTitle.trim(), kind: qKind, status: 'active', summary: qSummary.trim() },
                        });
                        setQTitle('');
                        setQSummary('');
                      }}
                      className="w-full rounded-lg bg-gold-500/25 border border-gold-400/50 py-1 font-bold text-gold-200 hover:bg-gold-500/35"
                    >
                      + 发布任务
                    </button>
                  </div>
                )}

                {quests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-obsidian-800 py-8 text-center text-slate-500">
                    暂无记录中的任务。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {quests.map((q) => (
                      <div
                        key={q.id}
                        className="rounded-xl border border-obsidian-800 bg-obsidian-900/75 p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                q.kind === 'main'
                                  ? 'bg-gold-500/20 text-gold-300'
                                  : 'bg-sky-500/20 text-sky-300'
                              }`}
                            >
                              {q.kind === 'main' ? '主线' : '支线'}
                            </span>
                            <span
                              className={`truncate font-bold ${
                                q.status === 'completed'
                                  ? 'text-emerald-300 line-through'
                                  : q.status === 'failed'
                                    ? 'text-rose-400 line-through'
                                    : 'text-slate-100'
                              }`}
                            >
                              {q.title}
                            </span>
                          </div>
                          {isDm && (
                            <div className="flex shrink-0 items-center gap-1">
                              <select
                                value={q.status}
                                onChange={(e) =>
                                  socket.emit('room:upsert-quest', {
                                    quest: { ...q, status: e.target.value as 'active' | 'completed' | 'failed' },
                                  })
                                }
                                className="rounded bg-obsidian-950 px-1 py-0.5 text-[10px] text-slate-200"
                              >
                                <option value="active">进行中</option>
                                <option value="completed">已完成</option>
                                <option value="failed">已失败</option>
                              </select>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await useVttStore.getState().requestConfirm({
                                    title: `删除任务「${q.title}」？`,
                                    message: '确定要从小队任务板中删除这条任务吗？',
                                    confirmLabel: '删除',
                                    tone: 'danger',
                                  });
                                  if (ok) socket.emit('room:remove-quest', { questId: q.id });
                                }}
                                className="text-slate-500 hover:text-rose-400"
                              >
                                ×
                              </button>
                            </div>
                          )}
                        </div>
                        {q.summary && <p className="text-[11px] text-slate-300">{q.summary}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Known NPCs Directory Column */}
              <div className="space-y-2.5">
                <div className="font-bold text-amber-300">🎭 已知 NPC 与态度档案</div>
                {isDm && (
                  <div className="space-y-1.5 rounded-xl border border-obsidian-800 bg-obsidian-900/75 p-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={npcName}
                        onChange={(e) => setNpcName(e.target.value)}
                        placeholder="NPC 姓名"
                        className="rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                      />
                      <input
                        type="text"
                        value={npcRole}
                        onChange={(e) => setNpcRole(e.target.value)}
                        placeholder="身份（如：卫队长）"
                        className="rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={npcFaction}
                        onChange={(e) => setNpcFaction(e.target.value as FactionType)}
                        className="rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 text-slate-200"
                      >
                        <option value="ally">🟢 友方</option>
                        <option value="neutral">🟡 中立</option>
                        <option value="hostile">🔴 敌对</option>
                        <option value="third_party">🟣 第三方</option>
                      </select>
                      <input
                        type="text"
                        value={npcGroup}
                        onChange={(e) => setNpcGroup(e.target.value)}
                        placeholder="所属组织（选填）"
                        className="rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                      />
                    </div>
                    <input
                      type="text"
                      value={npcNotes}
                      onChange={(e) => setNpcNotes(e.target.value)}
                      placeholder="外貌特征、性格或交易备注..."
                      className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!npcName.trim()) return;
                        socket.emit('room:upsert-known-npc', {
                          npc: {
                            name: npcName.trim(),
                            roleTitle: npcRole.trim() || undefined,
                            faction: npcFaction,
                            factionGroup: npcGroup.trim() || undefined,
                            notes: npcNotes.trim() || undefined,
                            revealed: true,
                          },
                        });
                        setNpcName('');
                        setNpcRole('');
                        setNpcGroup('');
                        setNpcNotes('');
                      }}
                      className="w-full rounded-lg bg-amber-500/25 border border-amber-400/50 py-1 font-bold text-amber-200 hover:bg-amber-500/35"
                    >
                      + 录入 NPC 档案
                    </button>
                  </div>
                )}

                {knownNpcs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-obsidian-800 py-8 text-center text-slate-500">
                    尚未收录重要 NPC 档案。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {knownNpcs.map((npc) => {
                      const fm = FACTION_META[npc.faction || 'neutral'];
                      return (
                        <div
                          key={npc.id}
                          className="rounded-xl border border-obsidian-800 bg-obsidian-900/75 p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="font-bold text-slate-100">{npc.name}</span>
                              {npc.roleTitle && (
                                <span className="text-[10px] text-slate-400">· {npc.roleTitle}</span>
                              )}
                              <span className={`rounded border px-1 py-0.5 text-[9px] font-bold ${fm.badgeClass}`}>
                                {fm.emoji} {fm.label}
                              </span>
                              {npc.factionGroup && (
                                <span className="rounded bg-obsidian-800 px-1 py-0.5 text-[9px] text-slate-300">
                                  {npc.factionGroup}
                                </span>
                              )}
                            </div>
                            {isDm && (
                              <div className="flex shrink-0 items-center gap-1">
                                <select
                                  value={npc.faction}
                                  onChange={(e) =>
                                    socket.emit('room:upsert-known-npc', {
                                      npc: { ...npc, faction: e.target.value as FactionType },
                                    })
                                  }
                                  className="rounded bg-obsidian-950 px-1 py-0.5 text-[10px] text-slate-200"
                                >
                                  <option value="ally">友方</option>
                                  <option value="neutral">中立</option>
                                  <option value="hostile">敌对</option>
                                  <option value="third_party">第三方</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await useVttStore.getState().requestConfirm({
                                      title: `移除 NPC「${npc.name}」？`,
                                      message: '确定要从已知 NPC 档案中删除此条目吗？',
                                      confirmLabel: '移除',
                                      tone: 'danger',
                                    });
                                    if (ok) socket.emit('room:remove-known-npc', { npcId: npc.id });
                                  }}
                                  className="text-slate-500 hover:text-rose-400"
                                >
                                  ×
                                </button>
                              </div>
                            )}
                          </div>
                          {npc.notes && <p className="text-[11px] text-slate-300">{npc.notes}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SESSION RECAP MVP & EXPORT */}
          {tab === 'recap' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-500/40 bg-obsidian-900/75 p-3">
                <div>
                  <div className="font-bold text-gold-300">🏆 本场战斗数据与团录导出</div>
                  <div className="text-[11px] text-slate-400">
                    自动追踪伤害输出、治疗、承伤、终结击杀与 NAT 20/1 高光时刻
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-3 py-1.5 font-extrabold text-obsidian-950 hover:bg-gold-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出 Markdown
                  </button>
                  <button
                    type="button"
                    onClick={handleExportHtml}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/20 px-3 py-1.5 font-bold text-sky-100 hover:bg-sky-500/35"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出 HTML 战报
                  </button>
                  {isDm && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await useVttStore.getState().requestConfirm({
                          title: '清零本场战报统计？',
                          message: '将清空本场已记录的伤害、治疗、击杀与高光统计数据，不可恢复。',
                          confirmLabel: '确认清零',
                          tone: 'danger',
                        });
                        if (!ok) return;
                        socket.emit('room:reset-session-stats');
                        pushToast('已重置本场战报统计', 'info');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-slate-300 hover:text-rose-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      清零
                    </button>
                  )}
                </div>
              </div>

              {recapRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-obsidian-800 py-8 text-center text-slate-500">
                  战斗开始并产生伤害、治疗或大成功/大失败后，MVP 榜单将自动汇总于此。
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-obsidian-800 bg-obsidian-900/75">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-obsidian-800 bg-obsidian-950 text-slate-400">
                      <tr>
                        <th className="px-3 py-2">角色 / 单位</th>
                        <th className="px-2 py-2 text-center">⚔️ 输出</th>
                        <th className="px-2 py-2 text-center">💚 治疗</th>
                        <th className="px-2 py-2 text-center">🛡️ 承伤</th>
                        <th className="px-2 py-2 text-center">💀 击杀</th>
                        <th className="px-2 py-2 text-center">🌟 NAT20</th>
                        <th className="px-2 py-2 text-center">💥 NAT1</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-obsidian-800/70">
                      {recapRows.map((r) => (
                        <tr key={r.name} className="hover:bg-obsidian-850/70">
                          <td className="px-3 py-2 font-bold text-slate-100">
                            {r.name}
                            <span className="ml-1.5 rounded bg-obsidian-800 px-1 py-0.5 text-[9px] font-normal text-slate-400">
                              {r.isPc ? 'PL' : 'NPC/怪'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center font-mono font-bold text-rose-300">
                            {r.damageDealt}
                          </td>
                          <td className="px-2 py-2 text-center font-mono font-bold text-emerald-300">
                            {r.healingDone}
                          </td>
                          <td className="px-2 py-2 text-center font-mono text-amber-300">
                            {r.damageTaken}
                          </td>
                          <td className="px-2 py-2 text-center font-mono text-gold-300">{r.kills}</td>
                          <td className="px-2 py-2 text-center font-mono text-yellow-300">{r.nat20s}</td>
                          <td className="px-2 py-2 text-center font-mono text-slate-400">{r.nat1s}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(sessionStats?.highlights || []).length > 0 && (
                <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/75 p-3 space-y-1.5">
                  <div className="font-bold text-amber-300">✨ 本场高光时刻</div>
                  <div className="max-h-44 space-y-1 overflow-y-auto text-[11px] text-slate-200">
                    {[...(sessionStats?.highlights || [])].reverse().map((h, i) => (
                      <div key={i} className="rounded bg-obsidian-950 px-2.5 py-1">
                        {h.text}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
