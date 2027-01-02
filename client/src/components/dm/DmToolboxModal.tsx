import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookOpen,
  Clock,
  Coins,
  Dices,
  Flame,
  Scale,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AMBIENT_AUDIO_PRESETS,
  calcAbilityMod,
  CONDITION_RULES,
  DM_SCREEN_REFERENCE_5E,
  evaluateEncounterDifficulty5e,
  evaluateGroupCheck5e,
  formatGameClock5e,
  getCharacterSkillBonus5e,
  SKILL_LIST,
  type AbilityKey,
  type AmbientAudioPresetId,
  type SkillKey,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

type ToolboxTab = 'encounter' | 'checks' | 'boss' | 'clock' | 'screen';

export const DmToolboxModal: React.FC = () => {
  const {
    role,
    members,
    combat,
    gameClock,
    ambientAudio,
    activeGroupCheck,
    dmToolboxOpen,
    setDmToolboxOpen,
    localAudioMuted,
    setLocalAudioMuted,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      members: s.members,
      combat: s.combat,
      gameClock: s.gameClock,
      ambientAudio: s.ambientAudio,
      activeGroupCheck: s.activeGroupCheck,
      dmToolboxOpen: s.dmToolboxOpen,
      setDmToolboxOpen: s.setDmToolboxOpen,
      localAudioMuted: s.localAudioMuted,
      setLocalAudioMuted: s.setLocalAudioMuted,
      pushToast: s.pushToast,
    }))
  );
  const socket = getSocket();

  const [tab, setTab] = useState<ToolboxTab>(role === 'DM' ? 'encounter' : 'screen');
  const [localVolPct, setLocalVolPct] = useState<number>(Math.round((ambientAudio.volume ?? 0.35) * 100));
  const audioVolTimerRef = useRef<number | null>(null);
  useEffect(() => {
    setLocalVolPct(Math.round((ambientAudio.volume ?? 0.35) * 100));
  }, [ambientAudio.volume]);
  useEffect(() => {
    return () => {
      if (audioVolTimerRef.current) window.clearTimeout(audioVolTimerRef.current);
    };
  }, []);

  // Tab 1: Encounter Calculator & Loot Distributor
  const [extraCrs, setExtraCrs] = useState<string[]>([]);
  const [newCrInput, setNewCrInput] = useState('1');
  const [lootGp, setLootGp] = useState(50);
  const [lootSp, setLootSp] = useState(0);
  const [lootXpOverride, setLootXpOverride] = useState<string>('');
  const [lootNote, setLootNote] = useState('遭遇战利品结算');

  // Tab 2: Group Check / Contested Check / Blind Roll
  const [gcSkill, setGcSkill] = useState<SkillKey>('stealth');
  const [gcDc, setGcDc] = useState(12);
  const [gcHideDc, setGcHideDc] = useState(false);

  const [ctActorName, setCtActorName] = useState('玩家角色');
  const [ctActorSkill, setCtActorSkill] = useState('欺瞒');
  const [ctActorSkillKey, setCtActorSkillKey] = useState<SkillKey>('deception');
  const [ctActorSourceId, setCtActorSourceId] = useState('');
  const [ctActorBonus, setCtActorBonus] = useState(4);
  const [ctOppName, setCtOppName] = useState('城门卫队长');
  const [ctOppSkill, setCtOppSkill] = useState('洞悉');
  const [ctOppSkillKey, setCtOppSkillKey] = useState<SkillKey>('insight');
  const [ctOppSourceId, setCtOppSourceId] = useState('');
  const [ctOppBonus, setCtOppBonus] = useState(2);

  const [blindTarget, setBlindTarget] = useState<string>('all');
  const [blindSkill, setBlindSkill] = useState<SkillKey>('perception');
  const [blindDc, setBlindDc] = useState(15);

  // Tab 3: Lair Action & Swallow
  const [lairEnabled, setLairEnabled] = useState(Boolean(combat.lairAction?.enabled));
  const [lairName, setLairName] = useState(combat.lairAction?.name || '龙巢震颤 / 毒雾喷涌');
  const [lairDesc, setLairDesc] = useState(
    combat.lairAction?.description || '先攻 20 触发：岩浆喷发或落石冲击，区域内生物需敏捷豁免 DC 15'
  );
  const [lairSaveAbility, setLairSaveAbility] = useState<AbilityKey | ''>(
    combat.lairAction?.saveAbility || 'dex'
  );
  const [lairSaveDc, setLairSaveDc] = useState<number>(combat.lairAction?.saveDc || 15);
  const [lairDamageExpr, setLairDamageExpr] = useState<string>(combat.lairAction?.damageExpr || '3d6');
  const [lairDamageType, setLairDamageType] = useState<string>(combat.lairAction?.damageType || '火焰');
  const [swallowerId, setSwallowerId] = useState('');
  const [swallowVictimId, setSwallowVictimId] = useState('');
  const [swallowAcid, setSwallowAcid] = useState('3d6');
  const [swallowThreshold, setSwallowThreshold] = useState(20);
  const [swallowDc, setSwallowDc] = useState(15);

  const onlinePls = useMemo(() => members.filter((m) => m.role === 'PL' && m.online), [members]);
  const livingMonsters = useMemo(
    () => combat.combatants.filter((c) => c.type === 'monster' && (c.hp ?? 1) > 0),
    [combat.combatants]
  );

  // Sync Lair Action form state with live server combat.lairAction & clamp tab if role changes
  useEffect(() => {
    if (!dmToolboxOpen) return;
    setLairEnabled(Boolean(combat.lairAction?.enabled));
    if (combat.lairAction?.name) setLairName(combat.lairAction.name);
    if (combat.lairAction?.description) setLairDesc(combat.lairAction.description);
    if (combat.lairAction?.saveAbility !== undefined) setLairSaveAbility(combat.lairAction.saveAbility);
    if (combat.lairAction?.saveDc !== undefined) setLairSaveDc(combat.lairAction.saveDc);
    if (combat.lairAction?.damageExpr !== undefined) setLairDamageExpr(combat.lairAction.damageExpr);
    if (combat.lairAction?.damageType !== undefined) setLairDamageType(combat.lairAction.damageType);
  }, [
    dmToolboxOpen,
    combat.lairAction?.enabled,
    combat.lairAction?.name,
    combat.lairAction?.description,
    combat.lairAction?.saveAbility,
    combat.lairAction?.saveDc,
    combat.lairAction?.damageExpr,
    combat.lairAction?.damageType,
  ]);

  useEffect(() => {
    if (role !== 'DM' && tab !== 'clock' && tab !== 'screen') {
      setTab('screen');
    }
  }, [role, tab]);

  const computeQuickContestBonus = (sourceId: string, skillKey: SkillKey): { name?: string; bonus?: number } => {
    const sk = SKILL_LIST.find((s) => s.key === skillKey);
    if (!sk || !sourceId) return {};
    if (sourceId.startsWith('pl:')) {
      const cid = sourceId.slice(3);
      const m = onlinePls.find((x) => x.clientId === cid);
      if (!m) return {};
      const name = m.characterSummary?.name || m.nickname;
      if (m.characterSheet) {
        return { name, bonus: getCharacterSkillBonus5e(m.characterSheet, skillKey).bonus };
      }
      return { name };
    }
    if (sourceId.startsWith('cmb:')) {
      const id = sourceId.slice(4);
      const c = combat.combatants.find((x) => x.id === id);
      if (!c) return {};
      const sb = c.statBlock;
      if (sb) {
        const direct = sb.skills?.find((item) => item.key === skillKey)?.bonus;
        const bonus =
          typeof direct === 'number'
            ? direct
            : calcAbilityMod(sb.abilities?.[sk.ability] ?? 10);
        return { name: c.name, bonus };
      }
      return { name: c.name };
    }
    return {};
  };

  const encounterEval = useMemo(() => {
    const partyLevels = onlinePls.map((m) => m.characterSummary?.level || 1);
    const activeCrs = livingMonsters.map((m) => m.statBlock?.cr || '1/4');
    return evaluateEncounterDifficulty5e({
      partyLevels: partyLevels.length > 0 ? partyLevels : [1, 1, 1, 1],
      monsterCrs: [...activeCrs, ...extraCrs],
    });
  }, [onlinePls, livingMonsters, extraCrs]);

  const clockInfo = formatGameClock5e(gameClock);

  if (!dmToolboxOpen) return null;

  const isDm = role === 'DM';
  const diffColor =
    encounterEval.difficulty === 'deadly'
      ? 'border-crimson-500/70 bg-crimson-950/60 text-rose-200'
      : encounterEval.difficulty === 'hard'
        ? 'border-amber-500/70 bg-amber-950/50 text-amber-200'
        : encounterEval.difficulty === 'medium'
          ? 'border-sky-500/60 bg-sky-950/45 text-sky-200'
          : 'border-emerald-500/50 bg-emerald-950/45 text-emerald-200';

  const swallowedList = combat.combatants.filter((c) => Boolean(c.swallowedBy));

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setDmToolboxOpen(false)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gold-500/45 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700/80 bg-obsidian-900/95 px-4 py-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-gold-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              {isDm ? 'DM 跑团工具箱 & 5e 帷幕' : '5e 规则速查与氛围音'}
            </h2>
            <span className="rounded-md border border-obsidian-700 bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] text-amber-200">
              ⏳ {clockInfo.formatted} ({clockInfo.timeOfDayLabel})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDmToolboxOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex flex-wrap gap-1 border-b border-obsidian-800 bg-obsidian-900/60 px-4 py-2 text-xs">
          {isDm && (
            <>
              <button
                type="button"
                onClick={() => setTab('encounter')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
                  tab === 'encounter'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
                }`}
              >
                <Scale className="h-3.5 w-3.5" />
                遭遇与分赃
              </button>
              <button
                type="button"
                onClick={() => setTab('checks')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
                  tab === 'checks'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
                }`}
              >
                <Dices className="h-3.5 w-3.5" />
                群体/对抗/盲骰
              </button>
              <button
                type="button"
                onClick={() => setTab('boss')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
                  tab === 'boss'
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                巢穴与吞咽
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setTab('clock')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
              tab === 'clock'
                ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            时钟与氛围音
          </button>
          <button
            type="button"
            onClick={() => setTab('screen')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
              tab === 'screen'
                ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            5e 速查帷幕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 text-xs space-y-4">
          {/* TAB 1: Encounter Difficulty Calculator & Loot Distributor */}
          {isDm && tab === 'encounter' && (
            <>
              <div className={`rounded-xl border p-3.5 ${diffColor}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] opacity-80">
                      当前队伍：{onlinePls.length > 0 ? `${onlinePls.length} 名在线 PL` : '默认按 4 名 1 级计算'} · 怪物 {encounterEval.monsterCount} 只（含先攻表活体 {livingMonsters.length} 只）
                    </div>
                    <div className="mt-1 font-fantasy text-xl font-extrabold">
                      遭遇评级：{encounterEval.difficultyLabel}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-sm font-bold">
                      修正 XP：{encounterEval.adjustedXp} (×{encounterEval.multiplier})
                    </div>
                    <div className="text-[11px] opacity-85">
                      原始总 XP：{encounterEval.rawXp} · 人均 {encounterEval.xpPerPlayer} XP
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 grid grid-cols-4 gap-2 text-center font-mono text-[11px]">
                  <div className="rounded bg-black/30 px-2 py-1">
                    简单 ≥ {encounterEval.partyThresholds.easy}
                  </div>
                  <div className="rounded bg-black/30 px-2 py-1">
                    中等 ≥ {encounterEval.partyThresholds.medium}
                  </div>
                  <div className="rounded bg-black/30 px-2 py-1">
                    困难 ≥ {encounterEval.partyThresholds.hard}
                  </div>
                  <div className="rounded bg-black/30 px-2 py-1">
                    致命 ≥ {encounterEval.partyThresholds.deadly}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gold-300">预演增援怪物 CR（临时测算）</span>
                  {extraCrs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExtraCrs([])}
                      className="text-[11px] text-rose-300 hover:underline"
                    >
                      清空试算
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={newCrInput}
                    onChange={(e) => setNewCrInput(e.target.value)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                  >
                    {['0', '1/8', '1/4', '1/2', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '17', '20'].map(
                      (cr) => (
                        <option key={cr} value={cr}>
                          CR {cr}
                        </option>
                      )
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => setExtraCrs((p) => [...p, newCrInput])}
                    className="rounded-lg bg-gold-500/20 border border-gold-500/40 px-2.5 py-1 font-bold text-gold-200 hover:bg-gold-500/30"
                  >
                    + 加入试算
                  </button>
                  {extraCrs.map((cr, i) => (
                    <span
                      key={`${cr}-${i}`}
                      className="inline-flex items-center gap-1 rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] text-amber-200"
                    >
                      CR {cr}
                      <button
                        type="button"
                        onClick={() => setExtraCrs((p) => p.filter((_, idx) => idx !== i))}
                        className="text-slate-400 hover:text-rose-400"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-gold-500/35 bg-obsidian-900/70 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 font-bold text-gold-300">
                  <Coins className="h-4 w-4" />
                  一键向全队平分 XP 与战利品（自动入账玩家钱袋）
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">总 XP（留空取当前遭遇）</span>
                    <input
                      type="number"
                      min={0}
                      placeholder={String(encounterEval.rawXp)}
                      value={lootXpOverride}
                      onChange={(e) => setLootXpOverride(e.target.value)}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-gold-200"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">总金币 GP</span>
                    <input
                      type="number"
                      min={0}
                      value={lootGp}
                      onChange={(e) => setLootGp(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-gold-300"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">总银币 SP</span>
                    <input
                      type="number"
                      min={0}
                      value={lootSp}
                      onChange={(e) => setLootSp(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">奖励说明</span>
                    <input
                      type="text"
                      value={lootNote}
                      onChange={(e) => setLootNote(e.target.value)}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const totalXp =
                      lootXpOverride.trim() !== ''
                        ? Math.max(0, Number(lootXpOverride) || 0)
                        : encounterEval.rawXp;
                    socket.emit(
                      'room:distribute-loot',
                      { totalXp, totalGp: lootGp, totalSp: lootSp, note: lootNote },
                      (res: { ok: boolean; recipients?: number; xpEach?: number; gpEach?: number; error?: string }) => {
                        if (res?.ok) {
                          pushToast(
                            `💰 已向 ${res.recipients || 0} 名在线玩家发放奖励（每人 ${res.xpEach} XP / ${res.gpEach} GP）`,
                            'gold'
                          );
                        } else {
                          pushToast(res?.error || '奖励发放失败（请检查是否有在线玩家）', 'error');
                        }
                      }
                    );
                  }}
                  className="rounded-lg bg-gradient-to-r from-gold-600 to-gold-500 px-4 py-1.5 font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
                >
                  🎁 平分发放给 {onlinePls.length} 名在线 PL
                </button>
              </div>
            </>
          )}

          {/* TAB 2: Group Check / Contested Check / Blind Roll / Passive Table */}
          {isDm && tab === 'checks' && (
            <>
              {/* Passive Perception / Investigation / Insight Table */}
              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-sky-300">
                  <Users className="h-4 w-4" />
                  全队被动数值速览（暗中比对陷阱、伏兵与谎言）
                </div>
                {onlinePls.length === 0 ? (
                  <p className="text-slate-500">暂无在线玩家。</p>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {onlinePls.map((m) => (
                      <div
                        key={m.clientId}
                        className="flex items-center justify-between rounded-lg border border-obsidian-800 bg-obsidian-950 px-2.5 py-1.5"
                      >
                        <span className="font-bold text-slate-200 truncate">
                          {m.characterSummary?.name || m.nickname}
                        </span>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="text-sky-300" title="被动察觉">
                            👁️ {m.characterSummary?.passivePerception ?? 10}
                          </span>
                          <span className="text-amber-300" title="被动调查">
                            🔍 {m.characterSummary?.passiveInvestigation ?? 10}
                          </span>
                          <span className="text-purple-300" title="被动洞悉">
                            🧠 {m.characterSummary?.passiveInsight ?? 10}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Group Check Launcher + Live Tally */}
              <div className="rounded-xl border border-emerald-500/35 bg-obsidian-900/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-300">👥 群体检定（PHB p.175 · 半数及以上达标即全队通过）</span>
                  {activeGroupCheck && (
                    <button
                      type="button"
                      onClick={() => socket.emit('check:clear-group-check')}
                      className="text-[11px] text-slate-400 hover:text-rose-300"
                    >
                      关闭当前群体检定
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={gcSkill}
                    onChange={(e) => setGcSkill(e.target.value as SkillKey)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                  >
                    {SKILL_LIST.map((sk) => (
                      <option key={sk.key} value={sk.key}>
                        {sk.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-slate-300">
                    DC
                    <input
                      type="number"
                      min={1}
                      max={35}
                      value={gcDc}
                      onChange={(e) => setGcDc(Number(e.target.value) || 12)}
                      className="w-14 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-center font-mono text-gold-300"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-slate-300">
                    <input
                      type="checkbox"
                      checked={gcHideDc}
                      onChange={(e) => setGcHideDc(e.target.checked)}
                      className="accent-gold-400"
                    />
                    暗置 DC
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const sk = SKILL_LIST.find((s) => s.key === gcSkill);
                      socket.emit('check:start-group-check', {
                        title: `群体${sk?.label || '技能'}检定`,
                        checkKind: 'skill',
                        skillKey: gcSkill,
                        dc: gcDc,
                        hideDc: gcHideDc,
                      });
                      pushToast(`👥 已向全体玩家发起【群体${sk?.label}检定】！`, 'gold');
                    }}
                    className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-obsidian-950 hover:bg-emerald-400"
                  >
                    发起群体检定
                  </button>
                </div>

                {activeGroupCheck && (() => {
                  const tally = evaluateGroupCheck5e(
                    Object.values(activeGroupCheck.results),
                    Math.max(1, activeGroupCheck.targetClientIds.length)
                  );
                  return (
                    <div className="rounded-lg border border-emerald-500/30 bg-obsidian-950 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-emerald-200">
                          进行中：{activeGroupCheck.title} (DC {activeGroupCheck.dc})
                        </span>
                        <span className="font-mono text-gold-300">
                          通过 {tally.passedCount}/{activeGroupCheck.targetClientIds.length}（需 ≥{tally.requiredPasses}）
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Object.values(activeGroupCheck.results).map((r) => (
                          <span
                            key={r.clientId}
                            className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                              r.passed
                                ? 'bg-emerald-950/70 text-emerald-300'
                                : 'bg-crimson-950/70 text-rose-300'
                            }`}
                          >
                            {r.name}: {r.total} {r.passed ? '✓' : '✗'}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Blind Roll Request (Result Visible ONLY to DM) */}
              <div className="rounded-xl border border-purple-500/35 bg-obsidian-900/70 p-3 space-y-2">
                <div className="font-bold text-purple-300">🙈 玩家盲骰检定（玩家点掷骰，结果仅 DM 可见）</div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={blindTarget}
                    onChange={(e) => setBlindTarget(e.target.value)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                  >
                    <option value="all">全体在线玩家</option>
                    {onlinePls.map((m) => (
                      <option key={m.clientId} value={m.clientId}>
                        {m.characterSummary?.name || m.nickname}
                      </option>
                    ))}
                  </select>
                  <select
                    value={blindSkill}
                    onChange={(e) => setBlindSkill(e.target.value as SkillKey)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                  >
                    {SKILL_LIST.map((sk) => (
                      <option key={sk.key} value={sk.key}>
                        {sk.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-slate-300">
                    暗 DC
                    <input
                      type="number"
                      min={1}
                      max={35}
                      value={blindDc}
                      onChange={(e) => setBlindDc(Number(e.target.value) || 15)}
                      className="w-14 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-center font-mono text-gold-300"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const sk = SKILL_LIST.find((s) => s.key === blindSkill);
                      socket.emit('dm:request-check', {
                        targetClientIds: blindTarget === 'all' ? 'all' : [blindTarget],
                        checkKind: 'skill',
                        skillKey: blindSkill,
                        abilityKey: sk?.ability as AbilityKey | undefined,
                        label: `${sk?.label || '察觉'}暗骰`,
                        dc: blindDc,
                        hideDc: true,
                        isBlindRoll: true,
                        reason: 'DM 要求进行秘密盲骰（骰面结果仅 DM 可见）',
                      });
                      pushToast('🙈 已发送盲骰检定请求！', 'gold');
                    }}
                    className="rounded-lg bg-purple-500 px-3 py-1 font-bold text-white hover:bg-purple-400"
                  >
                    发送盲骰请求
                  </button>
                </div>
              </div>

              {/* Contested Check Roller */}
              <div className="rounded-xl border border-amber-500/35 bg-obsidian-900/70 p-3 space-y-2">
                <div className="font-bold text-amber-300">⚔️ 社交 / 探索对抗检定（欺瞒 vs 洞悉、威吓 vs 洞悉等）</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-lg bg-obsidian-950 p-2">
                    <div className="flex items-center justify-between gap-1 text-[10px] text-sky-300">
                      <span>主动方</span>
                      <select
                        value={ctActorSourceId}
                        onChange={(e) => {
                          const src = e.target.value;
                          setCtActorSourceId(src);
                          const res = computeQuickContestBonus(src, ctActorSkillKey);
                          if (res.name) setCtActorName(res.name);
                          if (res.bonus !== undefined) setCtActorBonus(res.bonus);
                        }}
                        className="max-w-[145px] rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[10px] text-slate-200"
                      >
                        <option value="">快速填入角色/怪物...</option>
                        {onlinePls.map((m) => (
                          <option key={`pl:${m.clientId}`} value={`pl:${m.clientId}`}>
                            PL · {m.characterSummary?.name || m.nickname}
                          </option>
                        ))}
                        {combat.combatants
                          .filter((c) => c.type !== 'pc')
                          .map((c) => (
                            <option key={`cmb:${c.id}`} value={`cmb:${c.id}`}>
                              {c.type === 'monster' ? '怪' : 'NPC'} · {c.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={ctActorName}
                      onChange={(e) => setCtActorName(e.target.value)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                      placeholder="主动方名称"
                    />
                    <div className="flex gap-1">
                      <select
                        value={ctActorSkillKey}
                        onChange={(e) => {
                          const k = e.target.value as SkillKey;
                          setCtActorSkillKey(k);
                          const sk = SKILL_LIST.find((s) => s.key === k);
                          if (sk) setCtActorSkill(sk.label);
                          const res = computeQuickContestBonus(ctActorSourceId, k);
                          if (res.bonus !== undefined) setCtActorBonus(res.bonus);
                        }}
                        className="flex-1 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-slate-100"
                      >
                        {SKILL_LIST.map((sk) => (
                          <option key={sk.key} value={sk.key}>
                            {sk.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={ctActorBonus}
                        onChange={(e) => setCtActorBonus(Number(e.target.value) || 0)}
                        className="w-16 rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-center font-mono text-gold-300"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5 rounded-lg bg-obsidian-950 p-2">
                    <div className="flex items-center justify-between gap-1 text-[10px] text-rose-300">
                      <span>对抗方</span>
                      <select
                        value={ctOppSourceId}
                        onChange={(e) => {
                          const src = e.target.value;
                          setCtOppSourceId(src);
                          const res = computeQuickContestBonus(src, ctOppSkillKey);
                          if (res.name) setCtOppName(res.name);
                          if (res.bonus !== undefined) setCtOppBonus(res.bonus);
                        }}
                        className="max-w-[145px] rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[10px] text-slate-200"
                      >
                        <option value="">快速填入角色/怪物...</option>
                        {onlinePls.map((m) => (
                          <option key={`pl:${m.clientId}`} value={`pl:${m.clientId}`}>
                            PL · {m.characterSummary?.name || m.nickname}
                          </option>
                        ))}
                        {combat.combatants
                          .filter((c) => c.type !== 'pc')
                          .map((c) => (
                            <option key={`cmb:${c.id}`} value={`cmb:${c.id}`}>
                              {c.type === 'monster' ? '怪' : 'NPC'} · {c.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={ctOppName}
                      onChange={(e) => setCtOppName(e.target.value)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                      placeholder="对抗方名称"
                    />
                    <div className="flex gap-1">
                      <select
                        value={ctOppSkillKey}
                        onChange={(e) => {
                          const k = e.target.value as SkillKey;
                          setCtOppSkillKey(k);
                          const sk = SKILL_LIST.find((s) => s.key === k);
                          if (sk) setCtOppSkill(sk.label);
                          const res = computeQuickContestBonus(ctOppSourceId, k);
                          if (res.bonus !== undefined) setCtOppBonus(res.bonus);
                        }}
                        className="flex-1 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-slate-100"
                      >
                        {SKILL_LIST.map((sk) => (
                          <option key={sk.key} value={sk.key}>
                            {sk.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={ctOppBonus}
                        onChange={(e) => setCtOppBonus(Number(e.target.value) || 0)}
                        className="w-16 rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-center font-mono text-gold-300"
                      />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    socket.emit(
                      'check:contested',
                      {
                        actorName: ctActorName,
                        actorSkillLabel: ctActorSkill,
                        actorBonus: ctActorBonus,
                        opponentName: ctOppName,
                        opponentSkillLabel: ctOppSkill,
                        opponentBonus: ctOppBonus,
                      },
                      (res?: { ok?: boolean; error?: string }) => {
                        if (res && res.ok === false) {
                          pushToast(res.error || '对抗检定发起失败', 'error');
                        } else {
                          pushToast(`🎲 已结算【${ctActorName}】vs【${ctOppName}】对抗检定，请查看日志`, 'gold');
                        }
                      }
                    )
                  }
                  className="rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-amber-400"
                >
                  🎲 立即掷双方对抗检定
                </button>
              </div>
            </>
          )}

          {/* TAB 3: Boss Lair Actions & Swallow Mechanics */}
          {isDm && tab === 'boss' && (
            <>
              <div className="rounded-xl border border-amber-500/35 bg-obsidian-900/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300">🌋 首领巢穴动作（每轮先攻 20 自动提醒触发）</span>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                    <input
                      type="checkbox"
                      checked={lairEnabled}
                      onChange={(e) => setLairEnabled(e.target.checked)}
                      className="accent-gold-400"
                    />
                    启用巢穴动作
                  </label>
                </div>
                <input
                  type="text"
                  value={lairName}
                  onChange={(e) => setLairName(e.target.value)}
                  placeholder="巢穴动作名称"
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-slate-100"
                />
                <textarea
                  rows={2}
                  value={lairDesc}
                  onChange={(e) => setLairDesc(e.target.value)}
                  placeholder="巢穴动作效果说明"
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-slate-200"
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">豁免属性（可选）</span>
                    <select
                      value={lairSaveAbility}
                      onChange={(e) => setLairSaveAbility(e.target.value as AbilityKey | '')}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
                    >
                      <option value="">纯文本提醒</option>
                      <option value="str">力量豁免</option>
                      <option value="dex">敏捷豁免</option>
                      <option value="con">体质豁免</option>
                      <option value="int">智力豁免</option>
                      <option value="wis">感知豁免</option>
                      <option value="cha">魅力豁免</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">豁免 DC</span>
                    <input
                      type="number"
                      min={5}
                      max={30}
                      disabled={!lairSaveAbility}
                      value={lairSaveDc}
                      onChange={(e) => setLairSaveDc(Number(e.target.value) || 15)}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-gold-300 disabled:opacity-40"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">伤害公式</span>
                    <input
                      type="text"
                      disabled={!lairSaveAbility}
                      value={lairDamageExpr}
                      onChange={(e) => setLairDamageExpr(e.target.value)}
                      placeholder="如 3d6"
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-rose-200 disabled:opacity-40"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">伤害类型</span>
                    <input
                      type="text"
                      disabled={!lairSaveAbility}
                      value={lairDamageType}
                      onChange={(e) => setLairDamageType(e.target.value)}
                      placeholder="火焰/钝击/毒素"
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200 disabled:opacity-40"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    socket.emit('combat:set-lair-action', {
                      lairAction: {
                        enabled: lairEnabled,
                        name: lairName,
                        description: lairDesc,
                        ...(lairSaveAbility
                          ? {
                              saveAbility: lairSaveAbility,
                              saveDc: lairSaveDc,
                              damageExpr: lairDamageExpr.trim() || undefined,
                              damageType: lairDamageType.trim() || '火焰',
                              saveHalfOnSuccess: true,
                            }
                          : {}),
                      },
                    });
                    pushToast(lairEnabled ? `🌋 已启用巢穴动作【${lairName}】` : '已关闭巢穴动作', 'gold');
                  }}
                  className="rounded-lg bg-gold-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-gold-400"
                >
                  保存巢穴动作配置
                </button>
              </div>

              <div className="rounded-xl border border-rose-500/35 bg-obsidian-900/70 p-3.5 space-y-2.5">
                <div className="font-bold text-rose-300">🐊 巨兽吞咽机制（Swallow：失明+束缚+全身掩体+回合初酸伤+体内反胃豁免）</div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={swallowerId}
                    onChange={(e) => setSwallowerId(e.target.value)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-100"
                  >
                    <option value="">选择吞咽者（巨兽）...</option>
                    {combat.combatants.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={swallowVictimId}
                    onChange={(e) => setSwallowVictimId(e.target.value)}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-100"
                  >
                    <option value="">选择被吞咽者...</option>
                    {combat.combatants
                      .filter((c) => c.id !== swallowerId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">每回合酸伤骰</span>
                    <input
                      type="text"
                      value={swallowAcid}
                      onChange={(e) => setSwallowAcid(e.target.value)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-emerald-300"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">单回合反胃伤害阈值</span>
                    <input
                      type="number"
                      min={1}
                      value={swallowThreshold}
                      onChange={(e) => setSwallowThreshold(Number(e.target.value) || 20)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-amber-300"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">反胃体质豁免 DC</span>
                    <input
                      type="number"
                      min={5}
                      value={swallowDc}
                      onChange={(e) => setSwallowDc(Number(e.target.value) || 15)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-rose-300"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={!swallowerId || !swallowVictimId}
                  onClick={() => {
                    socket.emit('combat:swallow-target', {
                      swallowerCombatantId: swallowerId,
                      targetCombatantId: swallowVictimId,
                      acidDamageExpr: swallowAcid,
                      escapeDamageThreshold: swallowThreshold,
                      conSaveDc: swallowDc,
                    });
                    pushToast('🐊 已执行吞咽结算！', 'gold');
                  }}
                  className="rounded-lg bg-crimson-600 px-3 py-1.5 font-bold text-white hover:bg-crimson-500 disabled:opacity-40"
                >
                  执行吞咽
                </button>

                {swallowedList.length > 0 && (
                  <div className="space-y-1.5 border-t border-obsidian-800 pt-2">
                    <div className="text-[11px] font-semibold text-slate-300">当前被吞咽单位：</div>
                    {swallowedList.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-lg bg-obsidian-950 px-2.5 py-1.5"
                      >
                        <span>
                          <strong className="text-rose-200">{v.name}</strong> 被{' '}
                          <strong>{v.swallowedBy?.name}</strong> 吞咽（本回合已造成{' '}
                          {v.swallowedBy?.damageDealtThisTurn || 0}/{v.swallowedBy?.escapeDamageThreshold} 伤）
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            socket.emit('combat:regurgitate-target', {
                              targetCombatantId: v.id,
                              reason: 'DM 令其吐出',
                            })
                          }
                          className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-600"
                        >
                          吐出脱离
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 4: In-Game Clock & Procedural Ambient Audio */}
          {tab === 'clock' && (
            <>
              <div className="rounded-xl border border-amber-500/35 bg-obsidian-900/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-slate-400">当前冒险时钟</div>
                    <div className="font-mono text-xl font-extrabold text-gold-300">
                      ⏳ {clockInfo.formatted} · {clockInfo.timeOfDayLabel}
                    </div>
                  </div>
                  <div className="text-right text-[11px]">
                    {clockInfo.longRestCooldownRemainingMin > 0 ? (
                      <span className="rounded border border-amber-500/40 bg-amber-950/60 px-2 py-1 text-amber-200">
                        🌙 距下次长休冷却还剩 {Math.ceil(clockInfo.longRestCooldownRemainingMin / 60)} 小时
                      </span>
                    ) : (
                      <span className="rounded border border-emerald-500/40 bg-emerald-950/50 px-2 py-1 text-emerald-300">
                        🌙 队伍可进行长休（已满 24h）
                      </span>
                    )}
                  </div>
                </div>

                {isDm && (
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: '+1 分钟 (10轮)', delta: 1 },
                      { label: '+10 分钟 (仪式/搜索)', delta: 10 },
                      { label: '+1 小时 (短休/火把燃尽)', delta: 60 },
                      { label: '+8 小时 (长休)', delta: 480, markLongRest: true },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() =>
                          socket.emit('room:advance-clock', {
                            deltaMinutes: btn.delta,
                            markLongRest: btn.markLongRest,
                          })
                        }
                        className="rounded-lg border border-gold-500/40 bg-gold-500/15 px-3 py-1.5 font-semibold text-gold-200 hover:bg-gold-500/25"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-purple-500/35 bg-obsidian-900/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-bold text-purple-200">
                    {localAudioMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    全员同步氛围音效（内置 Web Audio 离线合成）
                  </span>
                  <button
                    type="button"
                    onClick={() => setLocalAudioMuted(!localAudioMuted)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                      localAudioMuted
                        ? 'border-rose-500/50 bg-crimson-950/60 text-rose-200'
                        : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
                    }`}
                  >
                    {localAudioMuted ? '🔇 我已本地静音' : '🔊 接收房间音效'}
                  </button>
                </div>

                {isDm && (
                  <div className="flex items-center gap-3 rounded-lg border border-obsidian-800 bg-obsidian-950 px-3 py-2 text-[11px]">
                    <span className="shrink-0 text-slate-300">房间音量</span>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      value={localVolPct}
                      onChange={(e) => {
                        const pct = Number(e.target.value);
                        setLocalVolPct(pct);
                        if (audioVolTimerRef.current) window.clearTimeout(audioVolTimerRef.current);
                        audioVolTimerRef.current = window.setTimeout(() => {
                          socket.emit('room:update-audio', {
                            presetId: ambientAudio.presetId,
                            playing: ambientAudio.playing,
                            volume: pct / 100,
                          });
                        }, 150);
                      }}
                      className="flex-1 accent-purple-400"
                    />
                    <span className="w-10 text-right font-mono text-purple-200">
                      {localVolPct}%
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {AMBIENT_AUDIO_PRESETS.map((p) => {
                    const active = ambientAudio.presetId === p.id && (p.id === 'none' || ambientAudio.playing);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!isDm}
                        onClick={() =>
                          socket.emit('room:update-audio', {
                            presetId: p.id as AmbientAudioPresetId,
                            playing: p.id !== 'none',
                            volume: ambientAudio.volume,
                          })
                        }
                        className={`rounded-xl border p-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-65 ${
                          active
                            ? 'border-gold-400 bg-gold-500/20 text-gold-100'
                            : 'border-obsidian-700 bg-obsidian-950 text-slate-300 hover:border-purple-400/50'
                        }`}
                      >
                        <div className="font-bold">
                          {p.emoji} {p.label}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">{p.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* TAB 5: DM Screen 5e Quick Reference */}
          {tab === 'screen' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-1.5">
                <div className="font-bold text-gold-300">🎯 典型难度等级 (DC)</div>
                {DM_SCREEN_REFERENCE_5E.typicalDcs.map((row) => (
                  <div key={row.dc} className="flex items-center justify-between gap-2 border-b border-obsidian-800/70 py-1">
                    <span className="font-semibold text-slate-200">{row.label}</span>
                    <span className="font-mono font-bold text-gold-300">DC {row.dc}</span>
                    <span className="flex-1 text-right text-[10px] text-slate-400">{row.example}</span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-1.5">
                <div className="font-bold text-sky-300">🧱 掩体与光照视野</div>
                {DM_SCREEN_REFERENCE_5E.cover.map((c) => (
                  <div key={c.level} className="border-b border-obsidian-800/70 py-1">
                    <strong className="text-sky-200">{c.level}</strong>：{c.bonus}
                    <span className="ml-1 text-[10px] text-slate-400">({c.example})</span>
                  </div>
                ))}
                {DM_SCREEN_REFERENCE_5E.lighting.map((l) => (
                  <div key={l.level} className="border-b border-obsidian-800/70 py-1">
                    <strong className="text-amber-200">{l.level}</strong>：{l.rule}
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-1.5">
                <div className="font-bold text-emerald-300">🏃 跳跃、坠落、窒息与旅行</div>
                {DM_SCREEN_REFERENCE_5E.movementAndSurvival.map((m) => (
                  <div key={m.topic} className="border-b border-obsidian-800/70 py-1">
                    <strong className="text-emerald-200">{m.topic}</strong>：{m.rule}
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3 space-y-1">
                <div className="font-bold text-rose-300">⚡ 核心异常状态速查</div>
                <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                  {(['倒地', '被擒抱', '束缚', '失明', '耳聋', '恐慌', '魅惑', '中毒', '失能', '眩晕', '麻痹', '石化', '昏迷', '隐形'] as const).map(
                    (tag) => (
                      <div key={tag} className="border-b border-obsidian-800/60 py-1 text-[11px]">
                        <strong className="text-gold-200">【{tag}】</strong>
                        <span className="text-slate-300">{CONDITION_RULES[tag]?.summary}</span>
                      </div>
                    )
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
