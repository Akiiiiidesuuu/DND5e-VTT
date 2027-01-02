import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookOpen,
  Check,
  Edit3,
  EyeOff,
  Flame,
  Heart,
  MapPin,
  Search,
  Shield,
  Skull,
  Sparkles,
  Swords,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  ABILITY_LIST,
  buildStatBlockFromEntity,
  calcAbilityMod,
  formatSigned,
  inferMonsterSizeInCells,
  MONSTER_CATEGORIES,
  parseCrValue,
  SRD_MONSTERS,
  type MonsterCategory,
  type MonsterStatBlock,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

type SourceTab = 'srd' | 'module' | 'custom';
type CrFilter = 'all' | 'low' | 'mid' | 'high' | 'epic';

const CR_FILTERS: Array<{ id: CrFilter; label: string }> = [
  { id: 'all', label: '全部 CR' },
  { id: 'low', label: 'CR 0–1' },
  { id: 'mid', label: 'CR 2–4' },
  { id: 'high', label: 'CR 5–10' },
  { id: 'epic', label: 'CR 11+' },
];

function matchesCrFilter(cr: string, filter: CrFilter): boolean {
  if (filter === 'all') return true;
  const v = parseCrValue(cr);
  if (filter === 'low') return v <= 1;
  if (filter === 'mid') return v >= 2 && v <= 4;
  if (filter === 'high') return v >= 5 && v <= 10;
  return v >= 11;
}

export const BestiaryPickerModal: React.FC = () => {
  const { role, bestiaryModalOpen, setBestiaryModalOpen, module, pushToast } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      bestiaryModalOpen: s.bestiaryModalOpen,
      setBestiaryModalOpen: s.setBestiaryModalOpen,
      module: s.module,
      pushToast: s.pushToast,
    }))
  );
  const socket = getSocket();

  const [tab, setTab] = useState<SourceTab>('srd');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<MonsterCategory | 'ALL'>('ALL');
  const [crFilter, setCrFilter] = useState<CrFilter>('all');

  const [selectedId, setSelectedId] = useState<string>(SRD_MONSTERS[0].id);
  const [selectedModEntityId, setSelectedModEntityId] = useState<string>('');

  // Editable spawn overrides (sync when selecting a preset)
  const [spawnName, setSpawnName] = useState(SRD_MONSTERS[0].name);
  const [spawnKind, setSpawnKind] = useState<'Monster' | 'NPC'>('Monster');
  const [spawnHp, setSpawnHp] = useState(SRD_MONSTERS[0].hp);
  const [spawnAc, setSpawnAc] = useState(SRD_MONSTERS[0].ac);
  const [spawnInit, setSpawnInit] = useState(SRD_MONSTERS[0].initBonus);
  const [spawnSpeed, setSpawnSpeed] = useState(SRD_MONSTERS[0].speed);
  const [spawnSize, setSpawnSize] = useState(1);
  const [spawnCount, setSpawnCount] = useState(1);
  const [spawnColor, setSpawnColor] = useState('#b91c1c');
  const [spawning, setSpawning] = useState(false);

  useEffect(() => {
    if (!bestiaryModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBestiaryModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bestiaryModalOpen, setBestiaryModalOpen]);
  const [spawnHidden, setSpawnHidden] = useState(false);
  const [addToMap, setAddToMap] = useState(true);
  const [addToInitiative, setAddToInitiative] = useState(true);
  const [keepOpenAfterSpawn, setKeepOpenAfterSpawn] = useState(false);

  const filteredSrd = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SRD_MONSTERS.filter((m) => {
      if (category !== 'ALL' && m.category !== category) return false;
      if (!matchesCrFilter(m.cr, crFilter)) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.englishName || '').toLowerCase().includes(q) ||
        m.sizeAndType.toLowerCase().includes(q) ||
        m.cr.toLowerCase().includes(q) ||
        m.actions.some((a) => a.name.toLowerCase().includes(q)) ||
        m.traits.some((t) => t.name.toLowerCase().includes(q))
      );
    }).sort((a, b) => parseCrValue(a.cr) - parseCrValue(b.cr));
  }, [search, category, crFilter]);

  const activeSrd: MonsterStatBlock | undefined = useMemo(
    () => SRD_MONSTERS.find((m) => m.id === selectedId) || filteredSrd[0] || SRD_MONSTERS[0],
    [selectedId, filteredSrd]
  );

  const activeModEntity = useMemo(() => {
    if (!module?.entities?.length) return undefined;
    return module.entities.find((e) => e.id === selectedModEntityId) || module.entities[0];
  }, [module, selectedModEntityId]);

  const activePreviewStatBlock: MonsterStatBlock | undefined = useMemo(() => {
    if (tab === 'srd') return activeSrd;
    if (tab === 'module' && activeModEntity) return buildStatBlockFromEntity(activeModEntity);
    return undefined;
  }, [tab, activeSrd, activeModEntity]);

  if (!bestiaryModalOpen || role !== 'DM') return null;

  const applyPresetToForm = (sb: MonsterStatBlock, roleOverride?: 'Monster' | 'NPC') => {
    const kind = roleOverride ?? (sb.role === 'NPC' ? 'NPC' : 'Monster');
    setSpawnName(sb.name);
    setSpawnKind(kind);
    setSpawnHp(sb.hp);
    setSpawnAc(sb.ac);
    setSpawnInit(sb.initBonus);
    setSpawnSpeed(sb.speed || 30);
    setSpawnSize(inferMonsterSizeInCells(sb.sizeAndType, sb.sizeInCells));
    setSpawnColor(kind === 'NPC' ? '#0284c7' : '#b91c1c');
    setSpawnHidden(false);
  };

  const handleSelectSrd = (m: MonsterStatBlock) => {
    setSelectedId(m.id);
    applyPresetToForm(m);
  };

  const handleSelectModEntity = (entityId: string) => {
    setSelectedModEntityId(entityId);
    const ent = module?.entities.find((e) => e.id === entityId);
    if (ent) {
      applyPresetToForm(buildStatBlockFromEntity(ent), ent.role);
    }
  };

  const handleSwitchTab = (next: SourceTab) => {
    setTab(next);
    if (next === 'srd' && activeSrd) {
      applyPresetToForm(activeSrd);
    } else if (next === 'module' && activeModEntity) {
      setSelectedModEntityId(activeModEntity.id);
      applyPresetToForm(buildStatBlockFromEntity(activeModEntity), activeModEntity.role);
    } else if (next === 'custom') {
      setSpawnName('自定义怪物');
      setSpawnKind('Monster');
      setSpawnHp(20);
      setSpawnAc(13);
      setSpawnInit(1);
      setSpawnSpeed(30);
      setSpawnSize(1);
      setSpawnColor('#b91c1c');
      setSpawnHidden(false);
    }
  };

  const handleSpawn = (e: React.FormEvent) => {
    e.preventDefault();
    if (spawning) return;
    if (!addToMap && !addToInitiative) {
      pushToast('请至少勾选「放置棋子到地图」或「加入先攻追踪器」之一', 'warn');
      return;
    }
    setSpawning(true);
    const finalName = spawnName.trim() || (spawnKind === 'NPC' ? '中立 NPC' : '怪物');
    const statBlockPayload: MonsterStatBlock | undefined = activePreviewStatBlock
      ? {
          ...activePreviewStatBlock,
          name: finalName,
          hp: Math.max(1, spawnHp),
          ac: Math.max(1, spawnAc),
          initBonus: spawnInit,
          speed: Math.max(5, spawnSpeed),
          sizeInCells: spawnSize,
          role: spawnKind,
        }
      : undefined;

    socket.emit(
      'combat:spawn-from-bestiary',
      {
        name: finalName,
        kind: spawnKind,
        statBlock: statBlockPayload,
        count: spawnCount,
        hp: Math.max(1, spawnHp),
        ac: Math.max(1, spawnAc),
        initBonus: spawnInit,
        sizeInCells: spawnSize,
        color: spawnColor,
        isHidden: spawnHidden,
        addToMap,
        addToInitiative,
        rollInitiative: true,
      },
      (res: { ok: boolean; spawnedCount: number; error?: string }) => {
        setSpawning(false);
        if (res?.ok) {
          const targets = [
            addToMap ? '战棋地图' : '',
            addToInitiative ? '先攻追踪器' : '',
          ]
            .filter(Boolean)
            .join(' + ');
          pushToast(
            `✅ 已召唤 ${res.spawnedCount} 个【${finalName}】至${targets}${spawnHidden ? '（默认对玩家隐藏）' : ''}！`,
            'gold'
          );
          if (!keepOpenAfterSpawn) {
            setBestiaryModalOpen(false);
          }
        } else {
          pushToast(res?.error || '召唤失败，请重试', 'error');
        }
      }
    );
  };

  const renderBadges = (m: MonsterStatBlock) => {
    const tags: Array<{ text: string; cls: string }> = [];
    if (m.actions.some((a) => a.rechargeMin)) {
      tags.push({ text: '⚡充能', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200' });
    }
    if (m.spellSlots && Object.keys(m.spellSlots).length > 0) {
      tags.push({ text: '✨施法', cls: 'border-purple-500/40 bg-purple-500/15 text-purple-200' });
    }
    if (m.regeneration) {
      tags.push({ text: '💚再生', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200' });
    }
    if (m.undeadFortitude) {
      tags.push({ text: '🧟不死坚韧', cls: 'border-teal-500/40 bg-teal-500/15 text-teal-200' });
    }
    if (m.traits.some((t) => /集群战术/.test(t.name))) {
      tags.push({ text: '🐺集群', cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200' });
    }
    return tags;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setBestiaryModalOpen(false)}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-gold-500/40 bg-obsidian-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700 bg-obsidian-950/90 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-crimson-500/50 bg-crimson-900/50 text-rose-300">
              <Skull className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold tracking-wide text-gold-300">
                5e 怪物与 NPC 图鉴召唤台
              </h2>
              <p className="text-[11px] text-slate-400">
                内置 {SRD_MONSTERS.length} 种官方规则怪物与 NPC 数据卡 · 一键同步放置战棋地图与先攻追踪器
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-obsidian-700 bg-obsidian-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleSwitchTab('srd')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                  tab === 'srd' ? 'bg-gold-500 text-obsidian-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                5e 图鉴 ({SRD_MONSTERS.length})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('module')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                  tab === 'module' ? 'bg-gold-500 text-obsidian-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                当前模组 ({module?.entities?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('custom')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                  tab === 'custom' ? 'bg-gold-500 text-obsidian-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                自定义
              </button>
            </div>

            <button
              type="button"
              onClick={() => setBestiaryModalOpen(false)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          {/* LEFT PANE: Searchable Bestiary / Module Entity List */}
          {tab !== 'custom' && (
            <div className="flex w-full flex-col border-b border-obsidian-700/80 md:w-[46%] md:border-b-0 md:border-r">
              {tab === 'srd' && (
                <div className="space-y-2 border-b border-obsidian-800 bg-obsidian-950/60 p-3">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="搜索中/英文名、CR、技能（如 巨魔 / mage / 吐息）"
                        className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-500/60 focus:outline-none"
                      />
                    </div>
                    <select
                      value={crFilter}
                      onChange={(e) => setCrFilter(e.target.value as CrFilter)}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-xs text-gold-200"
                    >
                      {CR_FILTERS.map((cf) => (
                        <option key={cf.id} value={cf.id}>
                          {cf.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Category Pills */}
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setCategory('ALL')}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                        category === 'ALL'
                          ? 'bg-gold-500 text-obsidian-950'
                          : 'border border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      全部
                    </button>
                    {MONSTER_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                          category === cat
                            ? 'bg-gold-500 text-obsidian-950'
                            : 'border border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Scrollable List */}
              <div className="flex-1 space-y-1 overflow-y-auto p-2.5">
                {tab === 'srd' ? (
                  filteredSrd.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      未找到匹配的怪物或 NPC，试试清空关键词或切至「自定义」
                    </div>
                  ) : (
                    filteredSrd.map((m) => {
                      const active = activeSrd?.id === m.id;
                      const badges = renderBadges(m);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectSrd(m)}
                          className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                            active
                              ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                              : 'border-obsidian-800 bg-obsidian-950/60 hover:border-obsidian-600 hover:bg-obsidian-850'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate text-xs font-bold ${
                                  active ? 'text-gold-200' : 'text-slate-100'
                                }`}
                              >
                                {m.name}
                              </span>
                              {m.englishName && (
                                <span className="truncate text-[10px] text-slate-500">
                                  {m.englishName}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                              <span>{m.sizeAndType}</span>
                              {badges.map((b) => (
                                <span
                                  key={b.text}
                                  className={`rounded border px-1 py-0 text-[9px] font-bold ${b.cls}`}
                                >
                                  {b.text}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[10px]">
                            <div className="rounded bg-obsidian-800 px-1.5 py-0.5 font-bold text-amber-300">
                              CR {m.cr}
                            </div>
                            <div className="mt-0.5 text-slate-400">
                              HP {m.hp} · AC {m.ac}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )
                ) : !module?.entities?.length ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    当前房间尚未载入模组包，请在「DM 模组控制台」导入 JSON 或直接使用 5e 图鉴
                  </div>
                ) : (
                  module.entities.map((ent) => {
                    const active = activeModEntity?.id === ent.id;
                    return (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={() => handleSelectModEntity(ent.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                            : 'border-obsidian-800 bg-obsidian-950/60 hover:border-obsidian-600'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-100">{ent.name}</div>
                          <div className="truncate text-[10px] text-slate-400">
                            {ent.role === 'NPC' ? '中立/友方 NPC' : '模组怪物'} · {ent.actions || '查看详情'}
                          </div>
                        </div>
                        <div className="shrink-0 font-mono text-[10px] text-slate-300">
                          HP {ent.hp} · AC {ent.ac}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* RIGHT PANE: StatBlock Preview + Spawn Config Form */}
          <form
            onSubmit={handleSpawn}
            className="flex flex-1 flex-col min-h-0 overflow-y-auto p-4 space-y-3.5 text-xs"
          >
            {/* Full 5e Statblock Preview Card */}
            {activePreviewStatBlock && tab !== 'custom' && (
              <div className="space-y-2.5 rounded-xl border border-gold-500/30 bg-obsidian-950/85 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 pb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-gold-300">
                        {activePreviewStatBlock.name}
                      </span>
                      {activePreviewStatBlock.englishName && (
                        <span className="text-[11px] text-slate-400">
                          {activePreviewStatBlock.englishName}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {activePreviewStatBlock.sizeAndType} · CR {activePreviewStatBlock.cr} · 速度{' '}
                      {activePreviewStatBlock.speed} 尺 · 占格{' '}
                      {inferMonsterSizeInCells(
                        activePreviewStatBlock.sizeAndType,
                        activePreviewStatBlock.sizeInCells
                      )}
                      ×
                      {inferMonsterSizeInCells(
                        activePreviewStatBlock.sizeAndType,
                        activePreviewStatBlock.sizeInCells
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-crimson-900/50 px-2 py-0.5 text-rose-200">
                      <Heart className="h-3 w-3" /> {activePreviewStatBlock.hp}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-900/40 px-2 py-0.5 text-sky-200">
                      <Shield className="h-3 w-3" /> AC {activePreviewStatBlock.ac}
                    </span>
                  </div>
                </div>

                {/* 6 Abilities */}
                <div className="grid grid-cols-6 gap-1.5 text-center">
                  {ABILITY_LIST.map((ab) => {
                    const score = activePreviewStatBlock.abilities[ab.key] ?? 10;
                    const mod = calcAbilityMod(score);
                    return (
                      <div
                        key={ab.key}
                        className="rounded-lg border border-obsidian-800 bg-obsidian-900 py-1"
                      >
                        <div className="text-[9px] text-slate-400">{ab.label}</div>
                        <div className="font-mono text-xs font-bold text-slate-100">
                          {score}{' '}
                          <span className="text-[10px] text-gold-300">({formatSigned(mod)})</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Resistances / Immunities / Spell Slots */}
                {(activePreviewStatBlock.resistances?.length ||
                  activePreviewStatBlock.immunities?.length ||
                  activePreviewStatBlock.vulnerabilities?.length ||
                  activePreviewStatBlock.spellSlots) && (
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {activePreviewStatBlock.immunities?.length ? (
                      <span className="rounded border border-purple-500/40 bg-purple-950/50 px-1.5 py-0.5 text-purple-200">
                        免疫：{activePreviewStatBlock.immunities.join('、')}
                      </span>
                    ) : null}
                    {activePreviewStatBlock.resistances?.length ? (
                      <span className="rounded border border-sky-500/40 bg-sky-950/50 px-1.5 py-0.5 text-sky-200">
                        抗性：{activePreviewStatBlock.resistances.join('、')}
                      </span>
                    ) : null}
                    {activePreviewStatBlock.vulnerabilities?.length ? (
                      <span className="rounded border border-rose-500/40 bg-rose-950/50 px-1.5 py-0.5 text-rose-200">
                        易伤：{activePreviewStatBlock.vulnerabilities.join('、')}
                      </span>
                    ) : null}
                    {activePreviewStatBlock.spellSlots ? (
                      <span className="rounded border border-amber-500/40 bg-amber-950/50 px-1.5 py-0.5 text-amber-200">
                        ✨ 法术位：
                        {Object.entries(activePreviewStatBlock.spellSlots)
                          .map(([lv, cnt]) => `${lv}环×${cnt}`)
                          .join(' / ')}
                      </span>
                    ) : null}
                  </div>
                )}

                {/* Traits & Actions Preview */}
                {activePreviewStatBlock.traits.length > 0 && (
                  <div className="space-y-1 text-[11px]">
                    {activePreviewStatBlock.traits.map((t) => (
                      <div key={t.name} className="text-slate-300">
                        <strong className="text-gold-300">{t.name}：</strong>
                        {t.description}
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1 border-t border-obsidian-800 pt-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    可选战斗动作与法术 ({activePreviewStatBlock.actions.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePreviewStatBlock.actions.map((act) => (
                      <span
                        key={act.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-0.5 text-[10px] text-slate-200"
                      >
                        {act.rechargeMin ? (
                          <Zap className="h-3 w-3 text-amber-300" />
                        ) : act.spellLevel !== undefined ? (
                          <Flame className="h-3 w-3 text-purple-300" />
                        ) : (
                          <Swords className="h-3 w-3 text-rose-300" />
                        )}
                        <span className="font-semibold">{act.name}</span>
                        {act.attackBonus !== undefined && (
                          <span className="font-mono text-sky-300">
                            {formatSigned(act.attackBonus)}
                          </span>
                        )}
                        {act.damageExpr && (
                          <span className="font-mono text-rose-300">{act.damageExpr}</span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Spawn Instance Configuration */}
            <div className="space-y-3 rounded-xl border border-obsidian-700 bg-obsidian-950/60 p-3">
              <div className="font-bold text-slate-200">召唤配置</div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="text-[10px] text-slate-400">名称</span>
                  <input
                    type="text"
                    value={spawnName}
                    onChange={(e) => setSpawnName(e.target.value)}
                    placeholder="如：黑牙哥布林"
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-100 focus:border-gold-500/60 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] text-slate-400">阵营身份</span>
                  <select
                    value={spawnKind}
                    onChange={(e) => {
                      const next = e.target.value as 'Monster' | 'NPC';
                      setSpawnKind(next);
                      setSpawnColor(next === 'NPC' ? '#0284c7' : '#b91c1c');
                      setSpawnHidden(next === 'Monster');
                    }}
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  >
                    <option value="Monster">敌对怪物 (Monster)</option>
                    <option value="NPC">中立/友方 NPC</option>
                  </select>
                </label>
              </div>

              {/* Quantity Quick Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-300">生成数量（最多 10）：</span>
                <div className="flex flex-wrap items-center gap-1">
                  {[1, 2, 3, 4, 6, 8, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSpawnCount(n)}
                      className={`h-7 w-9 rounded-lg font-mono text-xs font-bold transition ${
                        spawnCount === n
                          ? 'bg-gold-500 text-obsidian-950 shadow-gold'
                          : 'border border-obsidian-700 bg-obsidian-900 text-slate-300 hover:border-gold-500/40'
                      }`}
                    >
                      ×{n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Core Stats */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <label className="block">
                  <span className="text-[10px] text-slate-400">HP</span>
                  <input
                    type="number"
                    min={1}
                    value={spawnHp}
                    onChange={(e) => setSpawnHp(Number(e.target.value) || 1)}
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">AC</span>
                  <input
                    type="number"
                    min={1}
                    value={spawnAc}
                    onChange={(e) => setSpawnAc(Number(e.target.value) || 10)}
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">先攻加值</span>
                  <input
                    type="number"
                    value={spawnInit}
                    onChange={(e) => setSpawnInit(Number(e.target.value) || 0)}
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">体型占格</span>
                  <select
                    value={spawnSize}
                    onChange={(e) => setSpawnSize(Number(e.target.value))}
                    className="mt-0.5 w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-slate-100"
                  >
                    <option value={1}>中/小 1×1</option>
                    <option value={2}>大型 2×2</option>
                    <option value={3}>巨型 3×3</option>
                    <option value={4}>超巨型 4×4</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">棋子颜色</span>
                  <input
                    type="color"
                    value={spawnColor}
                    onChange={(e) => setSpawnColor(e.target.value)}
                    className="mt-0.5 h-[28px] w-full cursor-pointer rounded-lg border border-obsidian-700 bg-obsidian-900 p-0.5"
                  />
                </label>
              </div>

              {/* Placement & Spoiler Checkboxes */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px]">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={addToMap}
                    onChange={(e) => setAddToMap(e.target.checked)}
                    className="accent-gold-400"
                  />
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  放置棋子到战棋地图
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={addToInitiative}
                    onChange={(e) => setAddToInitiative(e.target.checked)}
                    className="accent-gold-400"
                  />
                  <Swords className="h-3.5 w-3.5 text-gold-400" />
                  同步加入先攻表并投骰
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={spawnHidden}
                    onChange={(e) => setSpawnHidden(e.target.checked)}
                    className="accent-purple-400"
                  />
                  <EyeOff className="h-3.5 w-3.5 text-purple-400" />
                  默认对玩家隐藏
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={keepOpenAfterSpawn}
                    onChange={(e) => setKeepOpenAfterSpawn(e.target.checked)}
                    className="accent-gold-400"
                  />
                  召唤后保持窗口打开（连续混编遭遇）
                </label>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBestiaryModalOpen(false)}
                className="rounded-xl border border-obsidian-700 bg-obsidian-900 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={spawning}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-5 py-2 text-xs font-extrabold text-obsidian-950 shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {spawnKind === 'NPC' ? (
                  <UserPlus className="h-4 w-4" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                {spawning
                  ? '正在召唤...'
                  : `召唤 ${spawnCount > 1 ? `${spawnCount} 个` : ''}【${spawnName.trim() || '单位'}】`}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
