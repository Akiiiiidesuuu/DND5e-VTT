import React, { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Dices, Sparkles, Wand2, X } from 'lucide-react';
import {
  ABILITY_LIST,
  calcAbilityMod,
  calcPointBuySpent,
  createEmptySkills,
  createEmptySpellSlots,
  formatSigned,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  roll4d6DropLowestSet,
  SKILL_LIST,
  SRD_CLASSES,
  SRD_RACES,
  STANDARD_ARRAY,
  type AbilityKey,
  type CharacterSheet,
  type SkillKey,
  type SpellLevel,
} from '@dnd-vtt/shared';

interface Props {
  open: boolean;
  onClose: () => void;
  onComplete: (sheet: CharacterSheet) => void;
}

type GenMode = 'standard' | 'pointbuy' | 'roll4d6';

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const CharacterBuilderModal: React.FC<Props> = ({ open, onClose, onComplete }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Identity, Race, Class
  const [name, setName] = useState('艾尔文·晨星');
  const [raceId, setRaceId] = useState(SRD_RACES[0].id);
  const [classId, setClassId] = useState(SRD_CLASSES[4].id); // Fighter default
  const [background, setBackground] = useState('士兵');
  const [alignment, setAlignment] = useState('中立善良');

  // Step 2: Ability Generation
  const [genMode, setGenMode] = useState<GenMode>('standard');

  // Standard array assignment: maps ability -> index in STANDARD_ARRAY
  const [standardAssign, setStandardAssign] = useState<Record<AbilityKey, number>>({
    str: 0,
    dex: 2,
    con: 1,
    int: 4,
    wis: 3,
    cha: 5,
  });

  // 27 Point Buy base scores (8-15)
  const [pointBuyScores, setPointBuyScores] = useState<Record<AbilityKey, number>>({
    str: 15,
    dex: 13,
    con: 14,
    int: 10,
    wis: 12,
    cha: 8,
  });

  // 4d6 drop lowest pool
  const [rolledPool, setRolledPool] = useState(() => roll4d6DropLowestSet());
  const [rolledAssign, setRolledAssign] = useState<Record<AbilityKey, number>>({
    str: 0,
    dex: 1,
    con: 2,
    int: 3,
    wis: 4,
    cha: 5,
  });

  // Drag state for swapping ability indices
  const [draggedAbility, setDraggedAbility] = useState<AbilityKey | null>(null);
  const [selectedSwapAbility, setSelectedSwapAbility] = useState<AbilityKey | null>(null);

  // Step 3: Skill proficiencies
  const [selectedSkills, setSelectedSkills] = useState<SkillKey[]>(['athletics', 'perception']);

  if (!open) return null;

  const selectedRace = SRD_RACES.find((r) => r.id === raceId) || SRD_RACES[0];
  const selectedClass = SRD_CLASSES.find((c) => c.id === classId) || SRD_CLASSES[0];

  const handleClassChange = (newClassId: string) => {
    setClassId(newClassId);
    const cls = SRD_CLASSES.find((c) => c.id === newClassId);
    if (cls) {
      setSelectedSkills([...cls.recommendedSkills]);
    }
  };

  // Compute Base & Final Abilities
  const getBaseScore = (key: AbilityKey): number => {
    if (genMode === 'standard') return STANDARD_ARRAY[standardAssign[key]];
    if (genMode === 'pointbuy') return pointBuyScores[key];
    return rolledPool[rolledAssign[key]]?.total ?? 10;
  };

  const finalAbilities: Record<AbilityKey, number> = {
    str: getBaseScore('str') + (selectedRace.abilityBonuses.str || 0),
    dex: getBaseScore('dex') + (selectedRace.abilityBonuses.dex || 0),
    con: getBaseScore('con') + (selectedRace.abilityBonuses.con || 0),
    int: getBaseScore('int') + (selectedRace.abilityBonuses.int || 0),
    wis: getBaseScore('wis') + (selectedRace.abilityBonuses.wis || 0),
    cha: getBaseScore('cha') + (selectedRace.abilityBonuses.cha || 0),
  };

  const conMod = calcAbilityMod(finalAbilities.con);
  const level1Hp = Math.max(1, selectedClass.hitDie + conMod);
  const pbSpent = calcPointBuySpent(pointBuyScores);
  const pbRemaining = POINT_BUY_BUDGET - pbSpent;

  const swapAssignment = (a: AbilityKey, b: AbilityKey) => {
    if (a === b) return;
    if (genMode === 'standard') {
      setStandardAssign((prev) => ({ ...prev, [a]: prev[b], [b]: prev[a] }));
    } else if (genMode === 'roll4d6') {
      setRolledAssign((prev) => ({ ...prev, [a]: prev[b], [b]: prev[a] }));
    }
  };

  const adjustPointBuy = (key: AbilityKey, delta: number) => {
    setPointBuyScores((prev) => {
      const nextVal = prev[key] + delta;
      if (nextVal < 8 || nextVal > 15) return prev;
      const nextScores = { ...prev, [key]: nextVal };
      if (calcPointBuySpent(nextScores) > POINT_BUY_BUDGET) return prev;
      return nextScores;
    });
  };

  const toggleSkill = (sk: SkillKey) => {
    setSelectedSkills((prev) =>
      prev.includes(sk) ? prev.filter((k) => k !== sk) : [...prev, sk]
    );
  };

  const handleFinish = () => {
    const savingThrows: CharacterSheet['savingThrows'] = {
      str: selectedClass.savingThrows.includes('str') ? 1 : 0,
      dex: selectedClass.savingThrows.includes('dex') ? 1 : 0,
      con: selectedClass.savingThrows.includes('con') ? 1 : 0,
      int: selectedClass.savingThrows.includes('int') ? 1 : 0,
      wis: selectedClass.savingThrows.includes('wis') ? 1 : 0,
      cha: selectedClass.savingThrows.includes('cha') ? 1 : 0,
    };

    const skills = createEmptySkills();
    for (const sk of selectedSkills) {
      skills[sk] = 1;
    }
    if (selectedRace.id === 'elf') {
      skills.perception = Math.max(1, skills.perception) as 0 | 1 | 2;
    }

    const spellSlots = createEmptySpellSlots();
    if (selectedClass.level1SpellSlots) {
      for (const [lvlStr, maxVal] of Object.entries(selectedClass.level1SpellSlots)) {
        const lvl = Number(lvlStr) as SpellLevel;
        spellSlots[lvl] = { max: maxVal || 0, used: 0 };
      }
    }

    const sheet: CharacterSheet = {
      id: `char-${Date.now()}`,
      name: name.trim() || '无名冒险者',
      race: selectedRace.name,
      className: selectedClass.name,
      level: 1,
      background: background.trim() || '冒险者',
      alignment: alignment.trim() || '绝对中立',
      hitDie: selectedClass.hitDie,
      hitDice: { current: 1, max: 1 },
      hp: { current: level1Hp, max: level1Hp, temp: 0 },
      ac: selectedClass.startingAc,
      speed: selectedRace.speed,
      initBonusOverride: null,
      proficiencyBonusOverride: null,
      spellcastingAbility: selectedClass.spellcastingAbility,
      abilities: finalAbilities,
      savingThrows,
      skills,
      spellSlots,
      pactSlots: selectedClass.isPactCaster
        ? { level: 1, max: 1, used: 0 }
        : { level: 1, max: 0, used: 0 },
      resources: selectedClass.defaultResources.map((r, i) => ({
        ...r,
        id: `res-${Date.now()}-${i}`,
      })),
      attacks: selectedClass.defaultAttacks.map((a, i) => ({
        ...a,
        id: `atk-${Date.now()}-${i}`,
      })),
      currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
      deathSaves: { successes: 0, failures: 0, stable: false },
      inspiration: false,
      concentrating: false,
      concentrationSpell: '',
      proficienciesText: `护甲与武器：${selectedClass.armorAndWeaponProficiencies}\n语言：${selectedRace.languages}`,
      equipment: '基础职业起始装备、探索者套组、口粮 x5、水袋、火把 x5',
      featuresAndNotes: `【种族特质 · ${selectedRace.name}】\n${selectedRace.traits}\n\n【职业特性 · ${selectedClass.name}】\n生命骰：d${selectedClass.hitDie}，初始熟练加值 +2`,
      updatedAt: Date.now(),
    };

    onComplete(sheet);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="fantasy-panel flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gold-500/30 bg-obsidian-950/90 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-gold-400" />
            <h2 className="font-fantasy text-lg font-bold text-gold-300">
              D&amp;D 5e 引导式车卡向导（SRD）
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-obsidian-700/70 bg-obsidian-900/70 text-xs">
          {[
            { num: 1, title: '1. 种族与职业预设' },
            { num: 2, title: '2. 六维属性生成' },
            { num: 3, title: '3. 技能与确认建卡' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num as 1 | 2 | 3)}
              className={`py-2.5 font-semibold transition ${
                step === s.num
                  ? 'border-b-2 border-gold-400 bg-gold-500/10 text-gold-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === 1 && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">角色姓名</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100 focus:border-gold-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">背景</label>
                  <input
                    type="text"
                    value={background}
                    onChange={(e) => setBackground(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">阵营</label>
                  <input
                    type="text"
                    value={alignment}
                    onChange={(e) => setAlignment(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {/* Race */}
                <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/60 p-3.5 space-y-2.5">
                  <label className="block font-bold text-gold-300">选择种族（SRD 预设）</label>
                  <select
                    value={raceId}
                    onChange={(e) => setRaceId(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-3 py-2 text-sm text-slate-100"
                  >
                    {SRD_RACES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}（{r.bonusSummary}）
                      </option>
                    ))}
                  </select>
                  <div className="space-y-1 text-slate-300">
                    <div>
                      <span className="text-slate-500">属性加值：</span>
                      <span className="font-semibold text-emerald-300">{selectedRace.bonusSummary}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">基础移速：</span>
                      <span className="font-mono text-gold-300">{selectedRace.speed} 尺</span>
                    </div>
                    <div>
                      <span className="text-slate-500">语言：</span>
                      {selectedRace.languages}
                    </div>
                    <div className="rounded-lg bg-obsidian-900 p-2 text-[11px] leading-relaxed text-slate-400">
                      {selectedRace.traits}
                    </div>
                  </div>
                </div>

                {/* Class */}
                <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/60 p-3.5 space-y-2.5">
                  <label className="block font-bold text-gold-300">选择职业（12 大核心职业）</label>
                  <select
                    value={classId}
                    onChange={(e) => handleClassChange(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-3 py-2 text-sm text-slate-100"
                  >
                    {SRD_CLASSES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}（生命骰 d{c.hitDie}）
                      </option>
                    ))}
                  </select>
                  <div className="space-y-1 text-slate-300">
                    <div>
                      <span className="text-slate-500">生命骰：</span>
                      <span className="font-mono font-bold text-rose-300">d{selectedClass.hitDie}</span>
                      <span className="ml-2 text-slate-500">1级初始 HP：</span>
                      <span className="font-mono font-bold text-emerald-300">{level1Hp}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">豁免熟练：</span>
                      <span className="text-gold-300">
                        {selectedClass.savingThrows
                          .map((k) => ABILITY_LIST.find((a) => a.key === k)?.label)
                          .join('、')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">施法关键属性：</span>
                      {selectedClass.spellcastingAbility
                        ? ABILITY_LIST.find((a) => a.key === selectedClass.spellcastingAbility)?.label
                        : '非施法职业'}
                    </div>
                    <div className="rounded-lg bg-obsidian-900 p-2 text-[11px] leading-relaxed text-slate-400">
                      熟练项：{selectedClass.armorAndWeaponProficiencies}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-xs">
              {/* Mode Selector */}
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-obsidian-950 p-1.5 border border-obsidian-700">
                <button
                  type="button"
                  onClick={() => {
                    setGenMode('standard');
                    setSelectedSwapAbility(null);
                  }}
                  className={`rounded-lg py-2 font-semibold transition ${
                    genMode === 'standard'
                      ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  标准数组 (15,14,13,12,10,8)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGenMode('pointbuy');
                    setSelectedSwapAbility(null);
                  }}
                  className={`rounded-lg py-2 font-semibold transition ${
                    genMode === 'pointbuy'
                      ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  27 点购点法 (Point Buy)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGenMode('roll4d6');
                    setSelectedSwapAbility(null);
                  }}
                  className={`rounded-lg py-2 font-semibold transition ${
                    genMode === 'roll4d6'
                      ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  4d6 去最低掷骰
                </button>
              </div>

              {/* Mode-specific controls */}
              {genMode === 'standard' && (
                <div className="rounded-xl border border-gold-500/30 bg-gold-500/10 px-3.5 py-2 text-gold-200">
                  支持直接<strong>拖拽任意属性卡片互换数值</strong>，或依次点击两个属性槽完成交换。种族加值（{selectedRace.bonusSummary}）已自动叠加。
                </div>
              )}

              {genMode === 'pointbuy' && (
                <div className="flex items-center justify-between rounded-xl border border-gold-500/30 bg-obsidian-950 px-4 py-2.5">
                  <div className="text-slate-300">
                    规则：基础范围 <strong>8–15</strong>；8→13 每点耗 1 分，<strong>14 与 15 双倍消耗（各耗 2 分）</strong>。
                  </div>
                  <div className="flex items-center gap-2 font-mono text-sm">
                    <span className="text-slate-400">剩余点数</span>
                    <span
                      className={`rounded-lg px-2.5 py-1 font-extrabold ${
                        pbRemaining === 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-gold-500/20 text-gold-300'
                      }`}
                    >
                      {pbRemaining} / {POINT_BUY_BUDGET}
                    </span>
                  </div>
                </div>
              )}

              {genMode === 'roll4d6' && (
                <div className="space-y-2 rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">
                      一键连掷 6 组 4d6（自动舍弃最低一颗），随后可<strong>拖拽下方属性卡片互换分配</strong>：
                    </span>
                    <button
                      type="button"
                      onClick={() => setRolledPool(roll4d6DropLowestSet())}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-gold-400"
                    >
                      <Dices className="h-3.5 w-3.5" />
                      重新掷 6 组 4d6
                    </button>
                  </div>
                  <div className="grid grid-cols-6 gap-2">
                    {rolledPool.map((item, idx) => {
                      let droppedShown = false;
                      return (
                        <div
                          key={idx}
                          className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-2 text-center"
                        >
                          <div className="font-mono text-base font-extrabold text-gold-300">
                            {item.total}
                          </div>
                          <div className="mt-1 flex justify-center gap-1 font-mono text-[10px]">
                            {item.rolls.map((r, ri) => {
                              const isDropped = !droppedShown && r === item.dropped;
                              if (isDropped) droppedShown = true;
                              return (
                                <span
                                  key={ri}
                                  className={
                                    isDropped ? 'text-rose-400/70 line-through' : 'text-slate-300'
                                  }
                                >
                                  {r}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 6 Ability Cards */}
              <div className="grid grid-cols-3 gap-3">
                {ABILITY_KEYS.map((key) => {
                  const meta = ABILITY_LIST.find((a) => a.key === key)!;
                  const base = getBaseScore(key);
                  const racial = selectedRace.abilityBonuses[key] || 0;
                  const total = base + racial;
                  const mod = calcAbilityMod(total);
                  const draggable = genMode !== 'pointbuy';
                  const isSwapSelected = selectedSwapAbility === key;

                  return (
                    <div
                      key={key}
                      draggable={draggable}
                      onDragStart={() => draggable && setDraggedAbility(key)}
                      onDragOver={(e) => draggable && e.preventDefault()}
                      onDrop={() => {
                        if (draggable && draggedAbility) {
                          swapAssignment(draggedAbility, key);
                          setDraggedAbility(null);
                        }
                      }}
                      onClick={() => {
                        if (!draggable) return;
                        if (!selectedSwapAbility) {
                          setSelectedSwapAbility(key);
                        } else {
                          swapAssignment(selectedSwapAbility, key);
                          setSelectedSwapAbility(null);
                        }
                      }}
                      className={`rounded-xl border p-3 transition ${
                        draggable ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${
                        isSwapSelected
                          ? 'border-gold-400 bg-gold-500/20 shadow-gold'
                          : 'border-obsidian-700 bg-obsidian-950/75 hover:border-gold-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-200">
                          {meta.label} <span className="text-[10px] text-slate-500">{meta.short}</span>
                        </span>
                        <span className="rounded bg-gold-500/20 px-1.5 py-0.5 font-mono text-xs font-bold text-gold-300">
                          {formatSigned(mod)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between">
                        {genMode === 'pointbuy' ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => adjustPointBuy(key, -1)}
                              disabled={base <= 8}
                              className="h-7 w-7 rounded bg-obsidian-800 font-bold text-slate-200 hover:bg-obsidian-700 disabled:opacity-30"
                            >
                              -
                            </button>
                            <span className="w-8 text-center font-mono text-lg font-extrabold text-white">
                              {base}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustPointBuy(key, 1)}
                              disabled={
                                base >= 15 ||
                                pbSpent - POINT_BUY_COSTS[base] + (POINT_BUY_COSTS[base + 1] ?? 99) >
                                  POINT_BUY_BUDGET
                              }
                              className="h-7 w-7 rounded bg-obsidian-800 font-bold text-slate-200 hover:bg-obsidian-700 disabled:opacity-30"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-2xl font-extrabold text-white">{base}</span>
                        )}

                        <div className="text-right font-mono text-[11px]">
                          {racial > 0 && <div className="text-emerald-400">种族 +{racial}</div>}
                          <div className="text-slate-400">
                            总计 <strong className="text-gold-300 text-sm">{total}</strong>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-obsidian-700 bg-obsidian-950/80 px-4 py-2.5 text-xs">
                <span>
                  1 级初始最大 HP 自动推导：生命骰满值 ({selectedClass.hitDie}) + 体质调整值 ({formatSigned(conMod)})
                </span>
                <span className="font-mono text-base font-extrabold text-emerald-400">
                  {level1Hp} HP
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-gold-500/30 bg-obsidian-950/80 p-3.5">
                <div className="mb-2 font-bold text-gold-300">选择初始熟练技能（已默认勾选职业推荐项）</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SKILL_LIST.map((sk) => {
                    const checked = selectedSkills.includes(sk.key);
                    return (
                      <button
                        key={sk.key}
                        type="button"
                        onClick={() => toggleSkill(sk.key)}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                          checked
                            ? 'border-gold-500/60 bg-gold-500/15 text-gold-200'
                            : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span>
                          {sk.label}{' '}
                          <span className="text-[10px] uppercase text-slate-500">({sk.ability})</span>
                        </span>
                        {checked && <Check className="h-3.5 w-3.5 text-gold-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Final Summary */}
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/70 p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-gold-300">
                  <Sparkles className="h-4 w-4" />
                  角色总览：{name || '无名冒险者'}（Lv.1 {selectedRace.name} {selectedClass.name}）
                </div>
                <div className="grid grid-cols-4 gap-2 font-mono text-center">
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">初始 HP</div>
                    <div className="text-base font-extrabold text-emerald-400">{level1Hp}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">基础 AC</div>
                    <div className="text-base font-extrabold text-sky-300">{selectedClass.startingAc}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">生命骰</div>
                    <div className="text-base font-extrabold text-rose-300">1d{selectedClass.hitDie}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">移速</div>
                    <div className="text-base font-extrabold text-gold-300">{selectedRace.speed} 尺</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-obsidian-700/80 bg-obsidian-950/90 px-5 py-3">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((step - 1) as 1 | 2) : onClose())}
            className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-obsidian-800"
          >
            <ChevronLeft className="h-4 w-4" />
            {step > 1 ? '上一步' : '取消'}
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((step + 1) as 2 | 3)}
              className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-4 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-gold-400"
            >
              下一步
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-gold-600 via-gold-500 to-gold-600 px-5 py-2 text-xs font-bold text-obsidian-950 shadow-gold hover:brightness-110"
            >
              <Check className="h-4 w-4" />
              生成并载入人物卡
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
