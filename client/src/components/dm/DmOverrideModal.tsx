import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Gift, Plus, Sliders, Sparkles, Trash2, X } from 'lucide-react';
import {
  CONDITION_TAGS,
  createSpellScrollItem5e,
  resolveMonsterStatBlock,
  SRD_EQUIPMENT_CATALOG,
  SRD_SPELLS,
  type ActionCostType,
  type ConditionTag,
  type CoverLevel,
  type MonsterAction,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const DmOverrideModal: React.FC = () => {
  const { role, combat, dmOverrideTargetId, setDmOverrideTargetId, setDmBuffTarget, pushToast } =
    useVttStore(
      useShallow((s) => ({
        role: s.role,
        combat: s.combat,
        dmOverrideTargetId: s.dmOverrideTargetId,
        setDmOverrideTargetId: s.setDmOverrideTargetId,
        setDmBuffTarget: s.setDmBuffTarget,
        pushToast: s.pushToast,
      }))
    );
  const target =
    role === 'DM' && dmOverrideTargetId
      ? combat.combatants.find((c) => c.id === dmOverrideTargetId)
      : undefined;

  const [hp, setHp] = useState(0);
  const [maxHp, setMaxHp] = useState(10);
  const [tempHp, setTempHp] = useState(0);
  const [ac, setAc] = useState(12);
  const [tempAcBonus, setTempAcBonus] = useState(0);
  const [initiative, setInitiative] = useState(10);
  const [speed, setSpeed] = useState(30);
  const [cover, setCover] = useState<CoverLevel>('none');
  const [exhaustion, setExhaustion] = useState(0);
  const [resistText, setResistText] = useState('');
  const [immuneText, setImmuneText] = useState('');
  const [vulnText, setVulnText] = useState('');
  const [conditions, setConditions] = useState<ConditionTag[]>([]);
  const [actionsLeft, setActionsLeft] = useState(1);
  const [bonusLeft, setBonusLeft] = useState(1);
  const [reactLeft, setReactLeft] = useState(1);
  const [moveLeft, setMoveLeft] = useState(30);
  const [legResCur, setLegResCur] = useState(0);
  const [legResMax, setLegResMax] = useState(0);
  const [legActCur, setLegActCur] = useState(0);
  const [legActMax, setLegActMax] = useState(0);
  const [grantInspiration, setGrantInspiration] = useState(false);
  const [giftItemName, setGiftItemName] = useState('');
  const [giftScrollSpellId, setGiftScrollSpellId] = useState('');
  const [giftQty, setGiftQty] = useState(1);
  const [note, setNote] = useState('');
  const [customActions, setCustomActions] = useState<MonsterAction[]>([]);
  const initialSnapRef = useRef<{
    hp: number;
    maxHp: number;
    tempHp: number;
    ac: number;
    tempAcBonus: number;
    initiative: number;
    speed: number;
    cover: CoverLevel;
    exhaustion: number;
    resistText: string;
    immuneText: string;
    vulnText: string;
    conditionsKey: string;
    actionsLeft: number;
    bonusLeft: number;
    reactLeft: number;
    moveLeft: number;
    legResCur: number;
    legResMax: number;
    legActCur: number;
    legActMax: number;
    customActionsJson: string;
  } | null>(null);

  useEffect(() => {
    if (!target) return;
    const initHp = target.hp ?? 10;
    const initMaxHp = target.maxHp ?? target.hp ?? 10;
    const initTempHp = target.tempHp ?? 0;
    const initAc = target.ac ?? target.statBlock?.ac ?? 12;
    const initTempAcBonus = target.tempAcBonus ?? 0;
    const initInitiative = target.initiative ?? 10;
    const initSpeed = target.turnEconomy?.maxMovement ?? target.statBlock?.speed ?? 30;
    const initCover = target.cover ?? 'none';
    const initExhaustion = target.exhaustion ?? 0;
    const initResistText = (target.resistances || target.statBlock?.resistances || []).join('、');
    const initImmuneText = (target.immunities || target.statBlock?.immunities || []).join('、');
    const initVulnText = (target.vulnerabilities || target.statBlock?.vulnerabilities || []).join('、');
    const initConds = [...target.conditions];
    const initActionsLeft = target.turnEconomy?.actions ?? 1;
    const initBonusLeft = target.turnEconomy?.bonusActions ?? 1;
    const initReactLeft = target.turnEconomy?.reactions ?? 1;
    const initMoveLeft = target.turnEconomy?.movementRemaining ?? target.statBlock?.speed ?? 30;
    const initLegResCur = target.legendaryResistances?.current ?? 0;
    const initLegResMax = target.legendaryResistances?.max ?? 0;
    const initLegActCur = target.legendaryActions?.current ?? 0;
    const initLegActMax = target.legendaryActions?.max ?? 0;
    const initCustomActions =
      target.type === 'monster' || target.type === 'npc'
        ? resolveMonsterStatBlock(target).actions.map((a) => ({ ...a }))
        : [];

    setHp(initHp);
    setMaxHp(initMaxHp);
    setTempHp(initTempHp);
    setAc(initAc);
    setTempAcBonus(initTempAcBonus);
    setInitiative(initInitiative);
    setSpeed(initSpeed);
    setCover(initCover);
    setExhaustion(initExhaustion);
    setResistText(initResistText);
    setImmuneText(initImmuneText);
    setVulnText(initVulnText);
    setConditions(initConds);
    setActionsLeft(initActionsLeft);
    setBonusLeft(initBonusLeft);
    setReactLeft(initReactLeft);
    setMoveLeft(initMoveLeft);
    setLegResCur(initLegResCur);
    setLegResMax(initLegResMax);
    setLegActCur(initLegActCur);
    setLegActMax(initLegActMax);
    setGrantInspiration(false);
    setGiftItemName('');
    setGiftScrollSpellId('');
    setGiftQty(1);
    setNote('');
    setCustomActions(initCustomActions);

    initialSnapRef.current = {
      hp: initHp,
      maxHp: initMaxHp,
      tempHp: initTempHp,
      ac: initAc,
      tempAcBonus: initTempAcBonus,
      initiative: initInitiative,
      speed: initSpeed,
      cover: initCover,
      exhaustion: initExhaustion,
      resistText: initResistText,
      immuneText: initImmuneText,
      vulnText: initVulnText,
      conditionsKey: initConds.join('|'),
      actionsLeft: initActionsLeft,
      bonusLeft: initBonusLeft,
      reactLeft: initReactLeft,
      moveLeft: initMoveLeft,
      legResCur: initLegResCur,
      legResMax: initLegResMax,
      legActCur: initLegActCur,
      legActMax: initLegActMax,
      customActionsJson: JSON.stringify(initCustomActions),
    };
  }, [target?.id]);

  if (!target) return null;

  const parseList = (raw: string) =>
    raw
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = () => {
    const giftScrollSpell = giftScrollSpellId
      ? SRD_SPELLS.find((sp) => sp.id === giftScrollSpellId)
      : undefined;
    const giftPreset = giftScrollSpell
      ? createSpellScrollItem5e(giftScrollSpell, Math.max(1, giftQty))
      : giftItemName
        ? SRD_EQUIPMENT_CATALOG.find((x) => x.name === giftItemName)
        : undefined;

    // Only include fields actually modified since modal opened so concurrent combat updates are preserved!
    const init = initialSnapRef.current;
    const patch: Record<string, unknown> = {};
    if (!init || hp !== init.hp) patch.hp = hp;
    if (!init || maxHp !== init.maxHp) patch.maxHp = maxHp;
    if (!init || tempHp !== init.tempHp) patch.tempHp = tempHp;
    if (!init || ac !== init.ac) patch.ac = ac;
    if (!init || tempAcBonus !== init.tempAcBonus) patch.tempAcBonus = tempAcBonus;
    if (!init || initiative !== init.initiative) patch.initiative = initiative;
    if (!init || speed !== init.speed) patch.speed = speed;
    if (!init || cover !== init.cover) patch.cover = cover;
    if (!init || exhaustion !== init.exhaustion) patch.exhaustion = exhaustion;
    if (!init || resistText !== init.resistText) patch.resistances = parseList(resistText);
    if (!init || immuneText !== init.immuneText) patch.immunities = parseList(immuneText);
    if (!init || vulnText !== init.vulnText) patch.vulnerabilities = parseList(vulnText);
    if (!init || conditions.join('|') !== init.conditionsKey) patch.conditions = conditions;
    if (!init || legResCur !== init.legResCur || legResMax !== init.legResMax) {
      patch.legendaryResistances =
        legResMax > 0 ? { current: Math.min(legResCur, legResMax), max: legResMax } : undefined;
    }
    if (!init || legActCur !== init.legActCur || legActMax !== init.legActMax) {
      patch.legendaryActions =
        legActMax > 0 ? { current: Math.min(legActCur, legActMax), max: legActMax } : undefined;
    }
    const turnPatch: Record<string, number> = {};
    if (!init || actionsLeft !== init.actionsLeft) turnPatch.actions = actionsLeft;
    if (!init || bonusLeft !== init.bonusLeft) turnPatch.bonusActions = bonusLeft;
    if (!init || reactLeft !== init.reactLeft) turnPatch.reactions = reactLeft;
    if (!init || moveLeft !== init.moveLeft) turnPatch.movementRemaining = moveLeft;
    if (Object.keys(turnPatch).length > 0) patch.turnEconomy = turnPatch;
    if (target.type !== 'pc' && (!init || JSON.stringify(customActions) !== init.customActionsJson)) {
      patch.customActions = customActions;
    }

    getSocket().emit(
      'combat:dm-override',
      {
        combatantId: target.id,
        patch,
        grantInspiration: target.type === 'pc' && grantInspiration ? true : undefined,
        giveItem:
          target.type === 'pc' && giftPreset
            ? {
                ...giftPreset,
                id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                quantity: Math.max(1, giftQty),
                equipped: false,
                attuned: false,
              }
            : undefined,
        note: note.trim() || undefined,
      },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`🎛️ 已对【${target.name}】应用 DM 自由裁决修改`, 'gold');
          setDmOverrideTargetId(null);
        } else {
          pushToast(res?.error || '裁决应用失败', 'error');
        }
      }
    );
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setDmOverrideTargetId(null)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gold-500/50 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-gold-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              DM 自由裁决与改数 · {target.name}
            </h2>
            <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-300">
              {target.type === 'pc' ? '玩家角色' : target.type === 'npc' ? 'NPC' : '怪物'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDmOverrideTargetId(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Core Numeric Stats */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">当前 HP</span>
              <input
                type="number"
                value={hp}
                onChange={(e) => setHp(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-rose-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">最大 HP</span>
              <input
                type="number"
                value={maxHp}
                onChange={(e) => setMaxHp(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">临时 HP</span>
              <input
                type="number"
                value={tempHp}
                onChange={(e) => setTempHp(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-sky-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">基础 AC / 临时 AC</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  value={ac}
                  onChange={(e) => setAc(Math.max(1, Number(e.target.value) || 10))}
                  className="w-1/2 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-sm font-bold text-sky-200"
                />
                <input
                  type="number"
                  value={tempAcBonus}
                  onChange={(e) => setTempAcBonus(Number(e.target.value) || 0)}
                  placeholder="+临时"
                  className="w-1/2 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-sm text-amber-300"
                />
              </div>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">先攻值</span>
              <input
                type="number"
                value={initiative}
                onChange={(e) => setInitiative(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-gold-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">移动速度 (尺)</span>
              <input
                type="number"
                step={5}
                value={speed}
                onChange={(e) => setSpeed(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">掩体等级</span>
              <select
                value={cover}
                onChange={(e) => setCover(e.target.value as CoverLevel)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="none">无掩体</option>
                <option value="half">🧱 半掩体 (+2 AC/敏豁)</option>
                <option value="three_quarters">🏰 四分之三掩体 (+5 AC/敏豁)</option>
                <option value="total">🛡️ 全身掩体 (不可直接指定目标)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">力竭等级 (0-6)</span>
              <input
                type="number"
                min={0}
                max={6}
                value={exhaustion}
                onChange={(e) => setExhaustion(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 font-mono text-sm font-bold text-orange-300"
              />
            </label>
          </div>

          {/* Turn Economy & Legendary Pools */}
          <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 space-y-2.5">
            <div className="font-bold text-slate-200">回合资源与 Boss 传奇池</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="text-[10px] text-emerald-300">动作</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={actionsLeft}
                  onChange={(e) => setActionsLeft(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-xs text-emerald-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-amber-300">附赠</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={bonusLeft}
                  onChange={(e) => setBonusLeft(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-xs text-amber-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-purple-300">反应</span>
                <input
                  type="number"
                  min={0}
                  max={3}
                  value={reactLeft}
                  onChange={(e) => setReactLeft(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-xs text-purple-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-sky-300">剩余移速</span>
                <input
                  type="number"
                  step={5}
                  min={0}
                  value={moveLeft}
                  onChange={(e) => setMoveLeft(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-xs text-sky-200"
                />
              </label>
              {target.type !== 'pc' && (
                <>
                  <label className="space-y-1">
                    <span className="text-[10px] text-gold-300">传奇抗性 (现/满)</span>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min={0}
                        max={9}
                        value={legResCur}
                        onChange={(e) => setLegResCur(Math.max(0, Number(e.target.value) || 0))}
                        className="w-1/2 rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-xs text-gold-200"
                      />
                      <input
                        type="number"
                        min={0}
                        max={9}
                        value={legResMax}
                        onChange={(e) => setLegResMax(Math.max(0, Number(e.target.value) || 0))}
                        className="w-1/2 rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-xs text-slate-300"
                      />
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-purple-300">传奇动作 (现/满)</span>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min={0}
                        max={9}
                        value={legActCur}
                        onChange={(e) => setLegActCur(Math.max(0, Number(e.target.value) || 0))}
                        className="w-1/2 rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-xs text-purple-200"
                      />
                      <input
                        type="number"
                        min={0}
                        max={9}
                        value={legActMax}
                        onChange={(e) => setLegActMax(Math.max(0, Number(e.target.value) || 0))}
                        className="w-1/2 rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-xs text-slate-300"
                      />
                    </div>
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Damage Resistances / Immunities / Vulnerabilities */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">伤害抗性（逗号分隔）</span>
              <input
                type="text"
                placeholder="如 火焰、寒冷"
                value={resistText}
                onChange={(e) => setResistText(e.target.value)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">伤害免疫</span>
              <input
                type="text"
                placeholder="如 毒素、闪电"
                value={immuneText}
                onChange={(e) => setImmuneText(e.target.value)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">伤害易伤</span>
              <input
                type="text"
                placeholder="如 钝击、火焰"
                value={vulnText}
                onChange={(e) => setVulnText(e.target.value)}
                className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </label>
          </div>

          {/* Conditions + Quick Link to DIY Buff Console */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400">状态标签（点击增减）</span>
              <button
                type="button"
                onClick={() => {
                  const snap = target;
                  setDmOverrideTargetId(null);
                  setDmBuffTarget({
                    combatantId: snap.id,
                    targetClientId: snap.ownerClientId,
                    name: snap.name,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-900/60"
              >
                <Sparkles className="h-3 w-3" />
                管理预设 / DIY Buff 与持续轮数 ({target.customBuffs?.length || 0})
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CONDITION_TAGS.map((tag) => {
                const active = conditions.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setConditions((prev) =>
                        prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
                      )
                    }
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                      active
                        ? 'border-rose-400 bg-crimson-700/60 text-white'
                        : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* PC Exclusive: Grant Inspiration & Gift Item */}
          {target.type === 'pc' && (
            <div className="rounded-xl border border-gold-500/40 bg-gold-500/5 p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 font-bold text-gold-300">
                <Gift className="h-4 w-4" />
                DM 奖励与道具发放（直达玩家人物卡与背包）
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gold-500/40 bg-obsidian-900 px-3 py-1.5 text-xs font-bold text-gold-200">
                  <input
                    type="checkbox"
                    checked={grantInspiration}
                    onChange={(e) => setGrantInspiration(e.target.checked)}
                    className="accent-gold-400"
                  />
                  <Sparkles className="h-3.5 w-3.5 text-gold-400" />
                  授予【激励点】
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={giftItemName}
                    onChange={(e) => {
                      setGiftItemName(e.target.value);
                      if (e.target.value) setGiftScrollSpellId('');
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="">不发放常规道具</option>
                    {SRD_EQUIPMENT_CATALOG.map((it) => (
                      <option key={it.name} value={it.name}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={giftScrollSpellId}
                    onChange={(e) => {
                      setGiftScrollSpellId(e.target.value);
                      if (e.target.value) setGiftItemName('');
                    }}
                    className="rounded-lg border border-purple-500/45 bg-obsidian-900 px-2.5 py-1.5 text-xs text-purple-200"
                  >
                    <option value="">📜 或赐予任意 5e 魔法卷轴...</option>
                    {SRD_SPELLS.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        📜 {sp.name}（{sp.level === 0 ? '戏法' : `${sp.level}环`}）
                      </option>
                    ))}
                  </select>
                  {(giftItemName || giftScrollSpellId) && (
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={giftQty}
                      onChange={(e) => setGiftQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-xs text-gold-300"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Monster/NPC Exclusive: Live Custom Actions Editor */}
          {target.type !== 'pc' && (
            <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-rose-200">DIY 怪物动作列表（即时生效）</span>
                <button
                  type="button"
                  onClick={() =>
                    setCustomActions((prev) => [
                      ...prev,
                      {
                        id: `diy-${Date.now()}`,
                        name: '自定义重击',
                        actionCost: 'action',
                        attackBonus: 5,
                        damageExpr: '2d6+3',
                        damageType: '挥砍',
                        range: '近战 5 尺',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-crimson-700/50 px-2 py-1 text-[11px] font-bold text-rose-100 hover:bg-crimson-600/60"
                >
                  <Plus className="h-3 w-3" />
                  新增动作
                </button>
              </div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {customActions.map((act, idx) => (
                  <div
                    key={act.id}
                    className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-obsidian-800 bg-obsidian-950 p-1.5"
                  >
                    <input
                      type="text"
                      value={act.name}
                      onChange={(e) =>
                        setCustomActions((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, name: e.target.value } : a))
                        )
                      }
                      className="col-span-3 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-[11px] text-slate-100"
                    />
                    <select
                      value={act.actionCost}
                      onChange={(e) =>
                        setCustomActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, actionCost: e.target.value as ActionCostType } : a
                          )
                        )
                      }
                      className="col-span-2 rounded border border-obsidian-700 bg-obsidian-900 px-1 py-1 text-[11px] text-slate-200"
                    >
                      <option value="action">动作</option>
                      <option value="bonus">附赠</option>
                      <option value="reaction">反应</option>
                    </select>
                    <input
                      type="number"
                      placeholder="命中+"
                      value={act.attackBonus ?? ''}
                      onChange={(e) =>
                        setCustomActions((prev) =>
                          prev.map((a, i) =>
                            i === idx
                              ? {
                                  ...a,
                                  attackBonus:
                                    e.target.value === '' ? undefined : Number(e.target.value),
                                }
                              : a
                          )
                        )
                      }
                      className="col-span-2 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 font-mono text-[11px] text-sky-200"
                    />
                    <input
                      type="text"
                      placeholder="伤害骰 如 1d8+3"
                      value={act.damageExpr ?? ''}
                      onChange={(e) =>
                        setCustomActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, damageExpr: e.target.value || undefined } : a
                          )
                        )
                      }
                      className="col-span-2 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 font-mono text-[11px] text-rose-200"
                    />
                    <input
                      type="text"
                      placeholder="类型"
                      value={act.damageType ?? ''}
                      onChange={(e) =>
                        setCustomActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, damageType: e.target.value || undefined } : a
                          )
                        )
                      }
                      className="col-span-2 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-[11px] text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCustomActions((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 flex justify-center text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Public/DM Ruling Note */}
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">裁决备注（可选，写入日志）</span>
            <input
              type="text"
              placeholder="如 精妙扮演奖励激励点 / 踩中机关获得半掩体"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-xs text-slate-100"
            />
          </label>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <button
            type="button"
            onClick={() => setDmOverrideTargetId(null)}
            className="rounded-lg border border-obsidian-700 px-3.5 py-1.5 text-xs text-slate-300 hover:text-white"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-gradient-to-r from-gold-600 to-gold-500 px-4 py-1.5 text-xs font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
          >
            应用裁决修改
          </button>
        </div>
      </div>
    </div>
  );
};
