import React, { useEffect, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Dices, Flame, Sparkles, Wand2, X } from 'lucide-react';
import { RichTooltip } from '../common/RichTooltip';
import {
  ABILITY_LIST,
  buildClassFeatureKit,
  buildRacialFeatureKit,
  buildSpellSlotsForClassLevel,
  buildStarterInventoryForClass,
  calcAbilityMod,
  calcLevel1MaxHp5e,
  calcPointBuySpent,
  CLASS_SKILL_RULES,
  CLASS_SUBCLASSES,
  computeEquipmentDerivedStats5e,
  createEmptySkills,
  createEmptySpellSlots,
  DRAGONBORN_ANCESTRIES,
  FIGHTING_STYLES,
  formatSigned,
  getSpellLearningQuota,
  LUCKY_FEAT_ACTION,
  LUCKY_FEAT_RESOURCE,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  roll4d6DropLowestSet,
  SKILL_LIST,
  SRD_ALIGNMENTS,
  SRD_BACKGROUNDS,
  SRD_CLASSES,
  SRD_FEATS,
  SRD_RACES,
  SRD_SPELLS,
  SRD_SUBRACES,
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
  defaultName?: string;
}

type GenMode = 'standard' | 'pointbuy' | 'roll4d6';

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const CharacterBuilderModal: React.FC<Props> = ({ open, onClose, onComplete, defaultName }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Identity, Race, Subrace, Dragonborn Ancestry, Class, Background, Alignment
  const [name, setName] = useState(defaultName?.trim() || '艾尔文·晨星');

  useEffect(() => {
    if (open && defaultName?.trim()) {
      setName((prev) => (prev === '艾尔文·晨星' || !prev.trim() ? defaultName.trim() : prev));
    }
  }, [open, defaultName]);
  const [raceId, setRaceId] = useState(SRD_RACES[0].id);
  const [subraceId, setSubraceId] = useState('human-standard');
  const [dragonAncestryId, setDragonAncestryId] = useState(DRAGONBORN_ANCESTRIES[0].id);
  const [freeAbilityPick1, setFreeAbilityPick1] = useState<AbilityKey>('str');
  const [freeAbilityPick2, setFreeAbilityPick2] = useState<AbilityKey>('con');
  const [variantHumanFeatId, setVariantHumanFeatId] = useState(SRD_FEATS[0].id);
  const [variantHumanResilientAbility, setVariantHumanResilientAbility] = useState<AbilityKey>('con');
  const [variantHumanSkill, setVariantHumanSkill] = useState<SkillKey>('perception');
  const [highElfCantripId, setHighElfCantripId] = useState('sp-fire-bolt');
  const [classId, setClassId] = useState(SRD_CLASSES[4].id); // Fighter default
  const [backgroundId, setBackgroundId] = useState(SRD_BACKGROUNDS[0].id);
  const [alignment, setAlignment] = useState(SRD_ALIGNMENTS[1]);
  const [subclassName, setSubclassName] = useState('');
  const [fightingStyleId, setFightingStyleId] = useState(FIGHTING_STYLES[0].id);
  const [rogueExpertise, setRogueExpertise] = useState<SkillKey[]>([]);

  // Step 2: Ability Generation
  const [genMode, setGenMode] = useState<GenMode>('standard');

  const [standardAssign, setStandardAssign] = useState<Record<AbilityKey, number>>({
    str: 0,
    dex: 2,
    con: 1,
    int: 4,
    wis: 3,
    cha: 5,
  });

  const [pointBuyScores, setPointBuyScores] = useState<Record<AbilityKey, number>>({
    str: 15,
    dex: 13,
    con: 14,
    int: 10,
    wis: 12,
    cha: 8,
  });

  const [rolledPool, setRolledPool] = useState(() => roll4d6DropLowestSet());
  const [rolledAssign, setRolledAssign] = useState<Record<AbilityKey, number>>({
    str: 0,
    dex: 1,
    con: 2,
    int: 3,
    wis: 4,
    cha: 5,
  });

  const [draggedAbility, setDraggedAbility] = useState<AbilityKey | null>(null);
  const [selectedSwapAbility, setSelectedSwapAbility] = useState<AbilityKey | null>(null);

  // Step 3: BG3-style Class Skill Picks, Half-Elf Skill Versatility (+2 any) & Starting Spells
  const [classSkillPicks, setClassSkillPicks] = useState<SkillKey[]>(['perception', 'survival']);
  const [halfElfSkillPicks, setHalfElfSkillPicks] = useState<SkillKey[]>([]);
  const [selectedSpellIds, setSelectedSpellIds] = useState<string[]>([]);

  if (!open) return null;

  const selectedRace = SRD_RACES.find((r) => r.id === raceId) || SRD_RACES[0];
  const subraceOptions = SRD_SUBRACES[selectedRace.id] || [];
  const selectedSubrace =
    subraceOptions.find((sr) => sr.id === subraceId) || subraceOptions[0] || null;
  const selectedDragonAncestry =
    DRAGONBORN_ANCESTRIES.find((d) => d.id === dragonAncestryId) || DRAGONBORN_ANCESTRIES[0];
  const selectedClass = SRD_CLASSES.find((c) => c.id === classId) || SRD_CLASSES[0];
  const selectedBackground =
    SRD_BACKGROUNDS.find((b) => b.id === backgroundId) || SRD_BACKGROUNDS[0];

  const skillRule = CLASS_SKILL_RULES[selectedClass.id] || {
    chooseCount: 2,
    allowedSkills: SKILL_LIST.map((s) => s.key),
  };

  const level1Subclass =
    CLASS_SUBCLASSES[selectedClass.id]?.unlockLevel === 1
      ? CLASS_SUBCLASSES[selectedClass.id]
      : null;

  const classSpellsLv01 = SRD_SPELLS.filter(
    (sp) => sp.classes.includes(selectedClass.id) && sp.level <= 1
  );
  const lv1Quota = getSpellLearningQuota(selectedClass.id, 1, subclassName);
  const pickedCantripsCount = selectedSpellIds.filter(
    (id) => classSpellsLv01.find((s) => s.id === id)?.level === 0
  ).length;
  const pickedLv1SpellsCount = selectedSpellIds.filter(
    (id) => classSpellsLv01.find((s) => s.id === id)?.level === 1
  ).length;

  const handleClassChange = (newClassId: string) => {
    setClassId(newClassId);
    const rule = CLASS_SKILL_RULES[newClassId];
    const bgSkills = new Set(selectedBackground.skills);
    if (rule) {
      const defaults = rule.allowedSkills
        .filter((k) => !bgSkills.has(k))
        .slice(0, rule.chooseCount);
      setClassSkillPicks(defaults);
    }
    const lv1Sub = CLASS_SUBCLASSES[newClassId];
    setSubclassName(lv1Sub?.unlockLevel === 1 ? lv1Sub.options[0]?.name || '' : '');

    const quota = getSpellLearningQuota(newClassId, 1);
    const eligible = SRD_SPELLS.filter((sp) => sp.classes.includes(newClassId) && sp.level <= 1);
    const cantrips = eligible.filter((s) => s.level === 0).slice(0, quota.cantrips);
    const lv1s = eligible.filter((s) => s.level === 1).slice(0, quota.leveledSpells);
    setSelectedSpellIds([...cantrips, ...lv1s].map((s) => s.id));
  };

  const handleBackgroundChange = (newBgId: string) => {
    setBackgroundId(newBgId);
    const bg = SRD_BACKGROUNDS.find((b) => b.id === newBgId);
    if (bg) {
      // Drop any class pick that now overlaps with background skill
      setClassSkillPicks((prev) => prev.filter((k) => !bg.skills.includes(k)));
      setHalfElfSkillPicks((prev) => prev.filter((k) => !bg.skills.includes(k)));
    }
  };

  const getBaseScore = (key: AbilityKey): number => {
    if (genMode === 'standard') return STANDARD_ARRAY[standardAssign[key]];
    if (genMode === 'pointbuy') return pointBuyScores[key];
    return rolledPool[rolledAssign[key]]?.total ?? 10;
  };

  const activeAbilityBonuses: Partial<Record<AbilityKey, number>> = (() => {
    if (selectedSubrace) {
      if (selectedSubrace.chooseTwoAbilities) {
        const res: Partial<Record<AbilityKey, number>> = {};
        res[freeAbilityPick1] = (res[freeAbilityPick1] || 0) + 1;
        if (freeAbilityPick2 !== freeAbilityPick1) {
          res[freeAbilityPick2] = (res[freeAbilityPick2] || 0) + 1;
        }
        return res;
      }
      return selectedSubrace.abilityBonuses;
    }
    if (selectedRace.id === 'half-elf') {
      const res: Partial<Record<AbilityKey, number>> = { cha: 2 };
      const p1 = freeAbilityPick1 === 'cha' ? 'dex' : freeAbilityPick1;
      const p2 = freeAbilityPick2 === 'cha' || freeAbilityPick2 === p1 ? (p1 === 'con' ? 'dex' : 'con') : freeAbilityPick2;
      res[p1] = (res[p1] || 0) + 1;
      res[p2] = (res[p2] || 0) + 1;
      return res;
    }
    return selectedRace.abilityBonuses;
  })();

  const finalAbilities: Record<AbilityKey, number> = {
    str: getBaseScore('str') + (activeAbilityBonuses.str || 0),
    dex: getBaseScore('dex') + (activeAbilityBonuses.dex || 0),
    con: getBaseScore('con') + (activeAbilityBonuses.con || 0),
    int: getBaseScore('int') + (activeAbilityBonuses.int || 0),
    wis: getBaseScore('wis') + (activeAbilityBonuses.wis || 0),
    cha: getBaseScore('cha') + (activeAbilityBonuses.cha || 0),
  };

  const conMod = calcAbilityMod(finalAbilities.con);
  const dexMod = calcAbilityMod(finalAbilities.dex);
  const wisMod = calcAbilityMod(finalAbilities.wis);
  const draconicLv1Hp = selectedClass.id === 'sorcerer' && subclassName === '龙族血脉' ? 1 : 0;
  const subraceLv1Hp = selectedSubrace?.hpPerLevelAdd || 0;
  const vHumanFeat = selectedSubrace?.bonusLv1Feat
    ? SRD_FEATS.find((f) => f.id === variantHumanFeatId)
    : undefined;
  const vHumanToughHp = vHumanFeat?.hpPerLevelAdd || 0;
  const level1Hp = calcLevel1MaxHp5e(
    selectedClass.hitDie,
    finalAbilities.con,
    draconicLv1Hp + subraceLv1Hp + vHumanToughHp
  );
  const effectiveRaceSpeed =
    (selectedSubrace?.speedOverride ?? selectedRace.speed) + (vHumanFeat?.speedBonusAdd || 0);
  const computedStartingAc =
    selectedClass.id === 'monk'
      ? Math.max(selectedClass.startingAc, 10 + dexMod + wisMod)
      : selectedClass.id === 'barbarian'
        ? Math.max(selectedClass.startingAc, 10 + dexMod + conMod)
        : selectedClass.id === 'sorcerer' && subclassName === '龙族血脉'
          ? Math.max(selectedClass.startingAc, 13 + dexMod)
          : selectedClass.startingAc;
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

  const toggleClassSkill = (sk: SkillKey) => {
    if (selectedBackground.skills.includes(sk)) return;
    if (!skillRule.allowedSkills.includes(sk)) return;
    setHalfElfSkillPicks((prev) => prev.filter((k) => k !== sk));
    setClassSkillPicks((prev) => {
      if (prev.includes(sk)) return prev.filter((k) => k !== sk);
      if (prev.length >= skillRule.chooseCount) {
        return [...prev.slice(1), sk];
      }
      return [...prev, sk];
    });
  };

  const toggleHalfElfSkill = (sk: SkillKey) => {
    if (selectedBackground.skills.includes(sk) || classSkillPicks.includes(sk)) return;
    setHalfElfSkillPicks((prev) => {
      if (prev.includes(sk)) return prev.filter((k) => k !== sk);
      if (prev.length >= 2) return [...prev.slice(1), sk];
      return [...prev, sk];
    });
  };

  const toggleSpell = (id: string) => {
    const sp = classSpellsLv01.find((s) => s.id === id);
    if (!sp) return;
    setSelectedSpellIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (sp.level === 0 && pickedCantripsCount >= lv1Quota.cantrips) return prev;
      if (sp.level === 1 && pickedLv1SpellsCount >= lv1Quota.leveledSpells) return prev;
      return [...prev, id];
    });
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
    for (const sk of selectedBackground.skills) skills[sk] = 1;
    for (const sk of classSkillPicks) skills[sk] = 1;
    if (selectedRace.id === 'elf') {
      skills.perception = Math.max(1, skills.perception) as 0 | 1 | 2;
    }
    if (selectedRace.id === 'half-orc') {
      skills.intimidation = Math.max(1, skills.intimidation) as 0 | 1 | 2;
    }
    if (selectedRace.id === 'half-elf') {
      // 5e PHB p.39 Skill Versatility: 2 extra skills of player's choice (auto-fill if user skipped Step 3)
      const effectiveHalfElf =
        halfElfSkillPicks.length >= 2
          ? halfElfSkillPicks
          : [
              ...halfElfSkillPicks,
              ...SKILL_LIST.map((s) => s.key).filter(
                (k) => skills[k] === 0 && !halfElfSkillPicks.includes(k)
              ),
            ].slice(0, 2);
      for (const sk of effectiveHalfElf) {
        skills[sk] = Math.max(1, skills[sk]) as 0 | 1 | 2;
      }
    }
    if (selectedSubrace?.bonusSkillCount && variantHumanSkill) {
      skills[variantHumanSkill] = Math.max(1, skills[variantHumanSkill]) as 0 | 1 | 2;
    }
    if (selectedClass.id === 'rogue') {
      for (const sk of rogueExpertise) {
        if (skills[sk] >= 1) skills[sk] = 2;
      }
    }

    const { spellSlots, pactSlots } = buildSpellSlotsForClassLevel(
      selectedClass.name,
      1,
      subclassName || undefined,
      createEmptySpellSlots(),
      { level: 1, max: 0, used: 0 }
    );

    const stylePreset =
      selectedClass.id === 'fighter'
        ? FIGHTING_STYLES.find((f) => f.id === fightingStyleId)
        : undefined;

    const bonusRacialSpellIds = new Set<string>(selectedSubrace?.bonusSpellIds || []);
    if (selectedSubrace?.bonusWizardCantrip && highElfCantripId) {
      bonusRacialSpellIds.add(highElfCantripId);
    }
    if (selectedRace.id === 'tiefling') {
      bonusRacialSpellIds.add('sp-thaumaturgy');
    }
    const chosenSpells = SRD_SPELLS.filter(
      (s) => selectedSpellIds.includes(s.id) || bonusRacialSpellIds.has(s.id)
    ).map(({ classes: _classes, ...spell }) => spell);

    const kit = buildClassFeatureKit(
      selectedClass.name,
      1,
      subclassName || undefined,
      finalAbilities
    );
    const racialKit = buildRacialFeatureKit(
      selectedRace.name,
      1,
      selectedRace.id === 'dragonborn' ? selectedDragonAncestry.damageType : undefined
    );

    // Apply Variant Human Lv.1 half-feat bonuses (Heavy Armor Master +1 STR, Resilient chosen ability +1 + save prof)
    const effectiveFinalAbilities = { ...finalAbilities };
    if (vHumanFeat?.id === 'heavy-armor-master') {
      effectiveFinalAbilities.str = Math.min(20, effectiveFinalAbilities.str + 1);
    } else if (vHumanFeat?.chooseSaveAbility) {
      const resAb = variantHumanResilientAbility;
      effectiveFinalAbilities[resAb] = Math.min(20, effectiveFinalAbilities[resAb] + 1);
      savingThrows[resAb] = Math.max(1, savingThrows[resAb]) as 0 | 1 | 2;
    }

    // Auto-populate and pre-equip authentic 5e PHB starting Armor, Shield, Weapons + Backpack supplies!
    const starterInventory = buildStarterInventoryForClass(selectedClass.name);
    const profText = `护甲与武器：${selectedClass.armorAndWeaponProficiencies}${
      selectedSubrace?.armorProficiencies ? `、${selectedSubrace.armorProficiencies}` : ''
    }\n语言：${selectedRace.languages}`;
    const resilientLabel = vHumanFeat?.chooseSaveAbility
      ? `（${ABILITY_LIST.find((a) => a.key === variantHumanResilientAbility)?.label} +1 与豁免熟练）`
      : '';
    const featNoteLine = vHumanFeat
      ? `\n• 专长：${vHumanFeat.name}${resilientLabel} — ${vHumanFeat.summary}`
      : '';
    const dragonNoteLine =
      selectedRace.id === 'dragonborn'
        ? `\n龙族血统：${selectedDragonAncestry.label}`
        : '';
    const draftForDerived = {
      className: selectedClass.name,
      subclass: subclassName || undefined,
      race: selectedRace.name,
      subrace: selectedSubrace?.name,
      abilities: effectiveFinalAbilities,
      featuresAndNotes: `${stylePreset ? `战斗风格：${stylePreset.name}（${stylePreset.summary}）` : ''}${featNoteLine}${dragonNoteLine}`,
      proficienciesText: profText,
      inventory: starterInventory,
    } as CharacterSheet;
    const eqDerived = computeEquipmentDerivedStats5e(draftForDerived);
    const finalStartingAc = eqDerived.computedAc ?? computedStartingAc;

    // Combine equipped weapon attacks with any class default spell/unarmed attacks (deduped by name)
    // V24: Archery (+2 ranged hit) is dynamically calculated by resolveWeaponAttackProfile5e — do NOT bake into extraAtkBonus!
    const equippedAtks = eqDerived.equippedWeaponAttacks.map((a) => ({
      ...a,
      actionCost: a.actionCost || ('action' as const),
    }));
    const extraDefaults = selectedClass.defaultAttacks
      .filter((def) => !equippedAtks.some((eq) => eq.name === def.name))
      .map((a, i) => ({
        ...a,
        actionCost: a.actionCost || ('action' as const),
        id: `atk-${Date.now()}-${i}`,
      }));

    const sheet: CharacterSheet = {
      id: `char-${Date.now()}`,
      name: name.trim() || '无名冒险者',
      race: selectedRace.name,
      subrace: selectedSubrace?.name,
      dragonAncestry: selectedRace.id === 'dragonborn' ? selectedDragonAncestry.damageType : undefined,
      className: selectedClass.name,
      subclass: subclassName || undefined,
      level: 1,
      background: selectedBackground.name,
      alignment,
      hitDie: selectedClass.hitDie,
      hitDice: { current: 1, max: 1 },
      hp: { current: level1Hp, max: level1Hp, temp: 0 },
      ac: finalStartingAc,
      speed: effectiveRaceSpeed + eqDerived.speedBonus,
      initBonusOverride: null,
      proficiencyBonusOverride: null,
      spellcastingAbility: selectedClass.spellcastingAbility,
      abilities: effectiveFinalAbilities,
      savingThrows,
      skills,
      spellSlots,
      pactSlots,
      resources: [
        ...kit.resources.map((r, i) => ({ ...r, id: `res-${Date.now()}-${i}` })),
        ...racialKit.resources.map((r, i) => ({ ...r, id: `rres-${Date.now()}-${i}` })),
        ...(vHumanFeat?.id === 'lucky' ? [{ ...LUCKY_FEAT_RESOURCE, id: `res-lucky-${Date.now()}` }] : []),
      ],
      attacks: [...equippedAtks, ...extraDefaults],
      knownSpells: chosenSpells,
      featureActions: [
        ...kit.featureActions,
        ...racialKit.featureActions,
        ...(vHumanFeat?.id === 'lucky' ? [LUCKY_FEAT_ACTION] : []),
      ],
      currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
      deathSaves: { successes: 0, failures: 0, stable: false },
      inspiration: false,
      concentrating: false,
      concentrationSpell: '',
      conditions: [],
      exhaustion: 0,
      relentlessEnduranceUsed: false,
      inventory: starterInventory,
      proficienciesText: profText,
      equipment: '探索者套组、口粮 x5、水袋、火把 x5（护甲与武器已自动穿戴至上方装备栏）',
      createdLocked: true,
      featuresAndNotes: `【种族特质 · ${selectedRace.name}${selectedSubrace ? `（${selectedSubrace.name}）` : ''}】\n${selectedRace.traits}${selectedSubrace ? `\n亚种特性：${selectedSubrace.summary}` : ''}${dragonNoteLine}${featNoteLine}\n\n【背景特性 · ${selectedBackground.name}】\n${selectedBackground.summary}\n\n【职业特性 · ${selectedClass.name}${subclassName ? ` (${subclassName})` : ''}】\n生命骰：d${selectedClass.hitDie}，初始熟练加值 +2${stylePreset ? `\n战斗风格：${stylePreset.name} — ${stylePreset.summary}` : ''}`,
      updatedAt: Date.now(),
    };

    onComplete(sheet);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="fantasy-panel flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gold-500/30 bg-obsidian-950/90 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-gold-400" />
            <h2 className="font-fantasy text-lg font-bold text-gold-300">
              角色创建向导
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-obsidian-700/70 bg-obsidian-900/70 text-xs">
          {[
            { num: 1, title: '1. 种族、职业与背景' },
            { num: 2, title: '2. 六维属性生成' },
            { num: 3, title: '3. 职业技能与起始法术预选' },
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
                  <select
                    value={backgroundId}
                    onChange={(e) => handleBackgroundChange(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100 focus:border-gold-500 focus:outline-none"
                  >
                    {SRD_BACKGROUNDS.map((bg) => (
                      <option key={bg.id} value={bg.id}>
                        {bg.name}（{bg.skills.map((k) => SKILL_LIST.find((s) => s.key === k)?.label).join('/')}）
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">阵营</label>
                  <select
                    value={alignment}
                    onChange={(e) => setAlignment(e.target.value)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100 focus:border-gold-500 focus:outline-none"
                  >
                    {SRD_ALIGNMENTS.map((al) => (
                      <option key={al} value={al}>
                        {al}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {/* Race */}
                <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/60 p-3.5 space-y-2.5">
                  <label className="block font-bold text-gold-300">选择种族</label>
                  <select
                    value={raceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setRaceId(nextId);
                      const subs = SRD_SUBRACES[nextId];
                      setSubraceId(subs?.[0]?.id || '');
                    }}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-3 py-2 text-sm text-slate-100"
                  >
                    {SRD_RACES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}（{r.bonusSummary}）
                      </option>
                    ))}
                  </select>
                  {subraceOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-sky-300">选择亚种</label>
                      <select
                        value={selectedSubrace?.id || ''}
                        onChange={(e) => setSubraceId(e.target.value)}
                        className="w-full rounded-lg border border-sky-500/40 bg-obsidian-900 px-2.5 py-1.5 text-xs text-sky-100"
                      >
                        {subraceOptions.map((sr) => (
                          <option key={sr.id} value={sr.id}>
                            {sr.name}
                          </option>
                        ))}
                      </select>
                      {selectedSubrace && (
                        <div className="text-[11px] text-sky-200/85">{selectedSubrace.summary}</div>
                      )}
                    </div>
                  )}
                  {(selectedSubrace?.chooseTwoAbilities || selectedRace.id === 'half-elf') && (
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-2">
                      <div>
                        <div className="text-[10px] text-emerald-300">自由属性 +1 (一)</div>
                        <select
                          value={freeAbilityPick1}
                          onChange={(e) => setFreeAbilityPick1(e.target.value as AbilityKey)}
                          className="mt-0.5 w-full rounded bg-obsidian-900 px-1.5 py-1 text-[11px] text-slate-100"
                        >
                          {ABILITY_LIST.filter((a) => selectedRace.id !== 'half-elf' || a.key !== 'cha').map((a) => (
                            <option key={a.key} value={a.key}>{a.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <div className="text-[10px] text-emerald-300">自由属性 +1 (二)</div>
                        <select
                          value={freeAbilityPick2}
                          onChange={(e) => setFreeAbilityPick2(e.target.value as AbilityKey)}
                          className="mt-0.5 w-full rounded bg-obsidian-900 px-1.5 py-1 text-[11px] text-slate-100"
                        >
                          {ABILITY_LIST.filter(
                            (a) => a.key !== freeAbilityPick1 && (selectedRace.id !== 'half-elf' || a.key !== 'cha')
                          ).map((a) => (
                            <option key={a.key} value={a.key}>{a.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {selectedSubrace?.bonusLv1Feat && (
                    <div className="space-y-1.5 rounded-lg border border-gold-500/40 bg-gold-500/10 p-2">
                      <div className="text-[11px] font-bold text-gold-300">变体人类 1 级专长 & 额外技能</div>
                      <select
                        value={variantHumanFeatId}
                        onChange={(e) => setVariantHumanFeatId(e.target.value)}
                        className="w-full rounded bg-obsidian-900 px-2 py-1 text-[11px] text-gold-200"
                      >
                        {SRD_FEATS.map((f) => (
                          <option key={f.id} value={f.id}>{f.name}</option>
                        ))}
                      </select>
                      {SRD_FEATS.find((f) => f.id === variantHumanFeatId)?.chooseSaveAbility && (
                        <select
                          value={variantHumanResilientAbility}
                          onChange={(e) => setVariantHumanResilientAbility(e.target.value as AbilityKey)}
                          className="w-full rounded bg-obsidian-900 px-2 py-1 text-[11px] text-amber-200"
                        >
                          {ABILITY_LIST.map((a) => (
                            <option key={a.key} value={a.key}>
                              强健身心属性 +1 与豁免熟练：{a.label}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        value={variantHumanSkill}
                        onChange={(e) => setVariantHumanSkill(e.target.value as SkillKey)}
                        className="w-full rounded bg-obsidian-900 px-2 py-1 text-[11px] text-slate-200"
                      >
                        {SKILL_LIST.map((sk) => (
                          <option key={sk.key} value={sk.key}>额外技能：{sk.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {selectedSubrace?.bonusWizardCantrip && (
                    <div className="rounded-lg border border-purple-500/35 bg-purple-950/20 p-2">
                      <div className="text-[10px] font-bold text-purple-200">高精灵 1 级额外法师戏法</div>
                      <select
                        value={highElfCantripId}
                        onChange={(e) => setHighElfCantripId(e.target.value)}
                        className="mt-1 w-full rounded bg-obsidian-900 px-2 py-1 text-[11px] text-purple-100"
                      >
                        {SRD_SPELLS.filter((s) => s.level === 0 && s.classes.includes('wizard')).map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {selectedRace.id === 'dragonborn' && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-2">
                      <div className="text-[10px] font-bold text-amber-200">龙裔龙族血统（决定吐息与元素抗性）</div>
                      <select
                        value={dragonAncestryId}
                        onChange={(e) => setDragonAncestryId(e.target.value)}
                        className="mt-1 w-full rounded bg-obsidian-900 px-2 py-1 text-[11px] text-amber-100"
                      >
                        {DRAGONBORN_ANCESTRIES.map((d) => (
                          <option key={d.id} value={d.id}>{d.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="space-y-1 text-slate-300">
                    <div>
                      <span className="text-slate-500">基础移速：</span>
                      <span className="font-mono text-gold-300">{effectiveRaceSpeed} 尺</span>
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
                        {c.name}（生命骰 d{c.hitDie} · 可选 {CLASS_SKILL_RULES[c.id]?.chooseCount ?? 2} 项职业技能）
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
                    <div className="rounded-lg bg-obsidian-900 p-2 text-[11px] leading-relaxed text-slate-400">
                      熟练项：{selectedClass.armorAndWeaponProficiencies}
                    </div>
                  </div>
                </div>
              </div>

              {/* Level-1 Fighting Style for Fighter */}
              {selectedClass.id === 'fighter' && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/15 p-3.5 space-y-2">
                  <div className="font-bold text-emerald-300">1 级战士战斗风格（Fighting Style）</div>
                  <div className="grid grid-cols-3 gap-2">
                    {FIGHTING_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setFightingStyleId(st.id)}
                        className={`rounded-xl border p-2 text-left transition ${
                          fightingStyleId === st.id
                            ? 'border-emerald-400 bg-emerald-500/20'
                            : 'border-obsidian-700 bg-obsidian-900'
                        }`}
                      >
                        <div className="font-bold text-emerald-200">{st.name}</div>
                        <p className="mt-0.5 text-[10px] text-slate-400">{st.summary}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Level-1 Subclass selector for Cleric / Sorcerer / Warlock */}
              {level1Subclass && (
                <div className="rounded-xl border border-gold-500/35 bg-obsidian-950/75 p-3.5 space-y-2">
                  <div className="font-bold text-gold-300">
                    1 级子职业选择（{selectedClass.name} 初始子职业）
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {level1Subclass.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSubclassName(opt.name)}
                        className={`rounded-xl border p-3 text-left transition ${
                          subclassName === opt.name
                            ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                            : 'border-obsidian-700 bg-obsidian-900 hover:border-gold-500/40'
                        }`}
                      >
                        <div className="font-bold text-gold-200">{opt.name}</div>
                        <p className="mt-1 text-[11px] text-slate-400">{opt.summary}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-xs">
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
                      连掷 6 组 4d6 取高三，随后可<strong>拖拽下方属性卡片互换分配</strong>：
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

              <div className="grid grid-cols-3 gap-3">
                {ABILITY_KEYS.map((key) => {
                  const meta = ABILITY_LIST.find((a) => a.key === key)!;
                  const base = getBaseScore(key);
                  const racial = activeAbilityBonuses[key] || 0;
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
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-xs">
              {/* BG3-Style Class + Background Skill Picker */}
              <div className="rounded-xl border border-gold-500/35 bg-obsidian-950/80 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-gold-300">
                      选择熟练技能
                    </div>
                    <div className="text-[11px] text-slate-400">
                      绿色锁标为【{selectedBackground.name}】背景自动赠送；金色可选为【{selectedClass.name}】职业技能池
                    </div>
                  </div>
                  <span
                    className={`rounded-lg px-2.5 py-1 font-mono font-bold ${
                      classSkillPicks.length === skillRule.chooseCount
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-gold-500/20 text-gold-300'
                    }`}
                  >
                    职业技能已选：{classSkillPicks.length} / {skillRule.chooseCount}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {SKILL_LIST.map((sk) => {
                    const isBgSkill = selectedBackground.skills.includes(sk.key);
                    const isAllowed = skillRule.allowedSkills.includes(sk.key);
                    const isPicked = classSkillPicks.includes(sk.key);
                    const abMod = calcAbilityMod(finalAbilities[sk.ability]);
                    const previewBonus = abMod + (isBgSkill || isPicked ? 2 : 0);

                    return (
                      <button
                        key={sk.key}
                        type="button"
                        disabled={isBgSkill || !isAllowed}
                        onClick={() => toggleClassSkill(sk.key)}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                          isBgSkill
                            ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200 cursor-default'
                            : isPicked
                              ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                              : isAllowed
                                ? 'border-obsidian-700 bg-obsidian-900 text-slate-200 hover:border-gold-500/50'
                                : 'border-obsidian-800 bg-obsidian-950/40 text-slate-600 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-semibold">{sk.label}</span>
                          <span className="ml-1 font-mono text-[10px] opacity-80">
                            ({formatSigned(previewBonus)})
                          </span>
                        </div>
                        {isBgSkill ? (
                          <span className="rounded bg-emerald-500/25 px-1 text-[9px] font-bold">
                            背景
                          </span>
                        ) : isPicked ? (
                          <Check className="h-3.5 w-3.5 text-gold-400 shrink-0" />
                        ) : !isAllowed ? (
                          <span className="text-[9px]">不可选</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Half-Elf Skill Versatility (+2 any skills per PHB p.39) */}
              {selectedRace.id === 'half-elf' && (
                <div className="rounded-xl border border-sky-500/40 bg-sky-950/25 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sky-200">
                      半精灵种族特性 · 多才多艺（额外任选 2 项任意技能熟练）
                    </span>
                    <span className="font-mono text-sky-300">{halfElfSkillPicks.length} / 2</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SKILL_LIST.map((sk) => {
                      const taken =
                        selectedBackground.skills.includes(sk.key) || classSkillPicks.includes(sk.key);
                      const picked = halfElfSkillPicks.includes(sk.key);
                      return (
                        <button
                          key={`he-${sk.key}`}
                          type="button"
                          disabled={taken}
                          onClick={() => toggleHalfElfSkill(sk.key)}
                          className={`flex items-center justify-between rounded-lg border px-2.5 py-1 text-left text-[11px] transition ${
                            taken
                              ? 'border-obsidian-800 bg-obsidian-950/50 text-slate-600 opacity-50 cursor-not-allowed'
                              : picked
                                ? 'border-sky-400 bg-sky-500/20 text-sky-100 font-bold'
                                : 'border-obsidian-700 bg-obsidian-900 text-slate-300 hover:border-sky-400/50'
                          }`}
                        >
                          <span>{sk.label}</span>
                          {taken ? <span className="text-[9px]">已熟练</span> : picked ? <Check className="h-3 w-3 text-sky-300" /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Level-1 Rogue Expertise (Pick 2 proficient skills -> Expertise) */}
              {selectedClass.id === 'rogue' && (
                <div className="rounded-xl border border-gold-500/40 bg-gold-500/10 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gold-300">
                      游荡者 1 级专精（从上方已熟练技能中任选 2 项升为专精 +2×PB）
                    </span>
                    <span className="font-mono text-gold-300">{rogueExpertise.length} / 2</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([...selectedBackground.skills, ...classSkillPicks, ...halfElfSkillPicks])).map((sk) => {
                      const active = rogueExpertise.includes(sk);
                      return (
                        <button
                          key={sk}
                          type="button"
                          onClick={() =>
                            setRogueExpertise((prev) => {
                              if (prev.includes(sk)) return prev.filter((x) => x !== sk);
                              if (prev.length >= 2) return [...prev.slice(1), sk];
                              return [...prev, sk];
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1 font-semibold ${
                            active
                              ? 'border-gold-400 bg-gold-500/25 text-gold-200'
                              : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                          }`}
                        >
                          {active ? '★ 专精：' : ''}
                          {SKILL_LIST.find((s) => s.key === sk)?.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* BG3-Style Starting Spells & Cantrips Picker (Strictly enforces 5e PHB quotas!) */}
              {classSpellsLv01.length > 0 && (
                <div className="rounded-xl border border-purple-500/35 bg-purple-950/15 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-bold text-purple-200">
                      <BookOpen className="h-4 w-4 text-purple-400" />
                      1 级起始戏法与法术预选（{lv1Quota.note}）
                    </span>
                    <div className="flex gap-2 font-mono text-[11px]">
                      <span className="rounded bg-purple-500/20 px-2 py-0.5 text-purple-200">
                        戏法 {pickedCantripsCount}/{lv1Quota.cantrips}
                      </span>
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 text-sky-200">
                        1环 {pickedLv1SpellsCount}/{lv1Quota.leveledSpells}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {classSpellsLv01.map((sp) => {
                      const checked = selectedSpellIds.includes(sp.id);
                      const locked =
                        !checked &&
                        (sp.level === 0
                          ? pickedCantripsCount >= lv1Quota.cantrips
                          : pickedLv1SpellsCount >= lv1Quota.leveledSpells);
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          disabled={locked}
                          onClick={() => toggleSpell(sp.id)}
                          className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                            checked
                              ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                              : locked
                                ? 'border-obsidian-800 bg-obsidian-950/40 text-slate-500 opacity-45 cursor-not-allowed'
                                : 'border-obsidian-700 bg-obsidian-900/80 text-slate-300 hover:border-purple-500/40'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="font-bold">
                              {sp.name}
                              <span className="ml-1.5 rounded bg-obsidian-950 px-1.5 py-0.5 text-[10px] text-purple-300">
                                {sp.level === 0 ? '戏法' : `${sp.level}环`}
                              </span>
                            </span>
                            <span className="flex items-center gap-1 text-[10px]">
                              {sp.concentration && <Flame className="h-3 w-3 text-amber-400" />}
                              <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-slate-300">
                                {sp.actionCost === 'bonus'
                                  ? '附赠'
                                  : sp.actionCost === 'reaction'
                                    ? '反应'
                                    : '动作'}
                              </span>
                            </span>
                          </div>
                          <RichTooltip
                            title={sp.name}
                            meta={`${sp.level === 0 ? '戏法' : `${sp.level} 环`}${sp.range ? ` · ${sp.range}` : ''}${sp.concentration ? ' · 专注' : ''}`}
                            content={sp.summary}
                          >
                            <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">{sp.summary}</p>
                          </RichTooltip>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Final Summary */}
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/70 p-3.5">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-gold-300">
                  <Sparkles className="h-4 w-4" />
                  角色总览：{name || '无名冒险者'}（Lv.1 {selectedRace.name} {selectedClass.name}
                  {subclassName ? ` · ${subclassName}` : ''}）
                </div>
                <div className="grid grid-cols-4 gap-2 font-mono text-center">
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">初始 HP</div>
                    <div className="text-base font-extrabold text-emerald-400">{level1Hp}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">初始 AC</div>
                    <div className="text-base font-extrabold text-sky-300">{computedStartingAc}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">生命骰</div>
                    <div className="text-base font-extrabold text-rose-300">1d{selectedClass.hitDie}</div>
                  </div>
                  <div className="rounded-lg bg-obsidian-900 p-2">
                    <div className="text-[10px] text-slate-400">移速</div>
                    <div className="text-base font-extrabold text-gold-300">{effectiveRaceSpeed} 尺</div>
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
