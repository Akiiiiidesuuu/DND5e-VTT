import React, { useEffect, useState } from 'react';
import { ArrowUpCircle, BookOpen, Check, Coffee, Dices, Flame, Heart, Sparkles, X } from 'lucide-react';
import {
  ABILITY_LIST,
  ASI_ABILITIES,
  BATTLE_MASTER_MANEUVERS,
  buildBattleMasterManeuverAction,
  buildClassFeatureKit,
  buildSpellSlotsForClassLevel,
  calcAbilityMod,
  calcHitDieAverage,
  calcProficiencyBonus,
  CLASS_FIGHTING_STYLES,
  CLASS_SUBCLASSES,
  computeEquipmentDerivedStats5e,
  computeMulticlassSpellSlots5e,
  ELDRITCH_INVOCATIONS,
  evaluateMulticlassEligibility5e,
  FIGHTING_STYLES,
  formatSigned,
  getBarbarianRageMax,
  getBardInspirationDie,
  getBardSongOfRestDie5e,
  getCharacterFeatsAndInvocations5e,
  getClassLevelUpInfo,
  getSpellLearningQuota,
  getSpellProgressionForLevel,
  getSuperiorityDie,
  getSuperiorityMax,
  LUCKY_FEAT_ACTION,
  LUCKY_FEAT_RESOURCE,
  resolveClassIdByName,
  SKILL_LIST,
  SORCERER_METAMAGIC,
  SRD_CLASSES,
  SRD_FEATS,
  SRD_SPELLS,
  WARLOCK_PACT_BOONS,
  type AbilityKey,
  type CharacterFeatureAction,
  type CharacterSheet,
  type SkillKey,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { RichTooltip } from '../common/RichTooltip';

export const LevelUpModal: React.FC<{
  open: boolean;
  onClose: () => void;
  character: CharacterSheet;
}> = ({ open, onClose, character }) => {
  const { updateCharacter, rollDice, pushToast } = useVttStore();
  const [rolling, setRolling] = useState(false);
  const [multiclassMode, setMulticlassMode] = useState(false);
  const [multiclassTargetName, setMulticlassTargetName] = useState<string>(() => {
    const other = SRD_CLASSES.find((c) => c.name !== character.className);
    return other?.name || '战士';
  });

  const nextLevel = Math.min(20, character.level + 1);
  const classId = resolveClassIdByName(character.className);
  const subclassMeta = CLASS_SUBCLASSES[classId];

  const [pickedSubclass, setPickedSubclass] = useState<string>(
    character.subclass || subclassMeta?.options[0]?.name || ''
  );
  const allowedStyleIds = CLASS_FIGHTING_STYLES[classId] || FIGHTING_STYLES.map((s) => s.id);
  const classFightingStyles = FIGHTING_STYLES.filter((s) => allowedStyleIds.includes(s.id));

  const [pickedFightingStyle, setPickedFightingStyle] = useState<string>(
    classFightingStyles[0]?.id || FIGHTING_STYLES[0].id
  );
  const [pickedExpertise, setPickedExpertise] = useState<SkillKey[]>([]);
  const [pickedLoreSkills, setPickedLoreSkills] = useState<SkillKey[]>([]);
  const [pickedManeuvers, setPickedManeuvers] = useState<string[]>([]);
  const [pickedInvocations, setPickedInvocations] = useState<string[]>([]);
  const [pickedPactBoon, setPickedPactBoon] = useState<string>(WARLOCK_PACT_BOONS[0].id);
  const [pickedTomeCantrips, setPickedTomeCantrips] = useState<string[]>([]);
  const [pickedMetamagic, setPickedMetamagic] = useState<string[]>([]);
  const [asiMode, setAsiMode] = useState<'asi' | 'feat'>('asi');
  const [asiPick1, setAsiPick1] = useState<AbilityKey>('str');
  const [asiPick2, setAsiPick2] = useState<AbilityKey>('con');
  const [pickedFeatId, setPickedFeatId] = useState<string>(SRD_FEATS[0].id);
  const [resilientAbility, setResilientAbility] = useState<AbilityKey>('con');
  const [pickedNewSpellIds, setPickedNewSpellIds] = useState<string[]>([]);
  const [pickedMagicalSecrets, setPickedMagicalSecrets] = useState<string[]>([]);
  const [pickedArcanumId, setPickedArcanumId] = useState<string>('');
  const [swapOutSpellId, setSwapOutSpellId] = useState<string>('');
  const [swapInSpellId, setSwapInSpellId] = useState<string>('');

  // Reset level-specific selections whenever modal opens for a new level
  useEffect(() => {
    if (!open) return;
    setPickedSubclass(character.subclass || subclassMeta?.options[0]?.name || '');
    setPickedFightingStyle(classFightingStyles[0]?.id || FIGHTING_STYLES[0].id);
    setPickedExpertise([]);
    setPickedLoreSkills([]);
    setPickedManeuvers([]);
    setPickedInvocations([]);
    setPickedTomeCantrips([]);
    setPickedMetamagic([]);
    setPickedNewSpellIds([]);
    setPickedMagicalSecrets([]);
    setPickedArcanumId('');
    setSwapOutSpellId('');
    setSwapInSpellId('');
    setMulticlassMode(false);
  }, [open, nextLevel, classId, character.subclass, subclassMeta]);

  if (!open) return null;

  const baseLevelInfo = getClassLevelUpInfo(classId, nextLevel, character.subclass);
  const effectiveSubclass = baseLevelInfo.unlocksSubclass ? pickedSubclass : character.subclass;
  const levelInfo = getClassLevelUpInfo(classId, nextLevel, effectiveSubclass);

  const spellProg = getSpellProgressionForLevel(classId, nextLevel, effectiveSubclass);
  const spellQuota = getSpellLearningQuota(classId, nextLevel, effectiveSubclass);
  const previewSlotsResult = buildSpellSlotsForClassLevel(
    character.className,
    nextLevel,
    effectiveSubclass,
    character.spellSlots,
    character.pactSlots
  );

  const oldPb = calcProficiencyBonus(character.level);
  const nextPb = calcProficiencyBonus(nextLevel);
  const oldConMod = calcAbilityMod(character.abilities.con);

  const chosenFeat = SRD_FEATS.find((f) => f.id === pickedFeatId);
  const conBonusFromAsi =
    levelInfo.unlocksAsiOrFeat && asiMode === 'asi'
      ? (asiPick1 === 'con' ? 1 : 0) + (asiPick2 === 'con' ? 1 : 0)
      : levelInfo.unlocksAsiOrFeat &&
          asiMode === 'feat' &&
          chosenFeat?.chooseSaveAbility &&
          resilientAbility === 'con'
        ? 1
        : 0;
  const effectiveCon = Math.min(20, character.abilities.con + conBonusFromAsi);
  const conMod = calcAbilityMod(effectiveCon);
  // Retroactive HP increase when Constitution modifier rises!
  const retroactiveConHp = Math.max(0, (conMod - oldConMod) * character.level);
  const alreadyHasTough = getCharacterFeatsAndInvocations5e(character).tough;
  const toughBonus =
    levelInfo.unlocksAsiOrFeat && asiMode === 'feat' && chosenFeat?.hpPerLevelAdd
      ? chosenFeat.hpPerLevelAdd * nextLevel
      : alreadyHasTough
        ? 2
        : 0;
  const draconicBonus = classId === 'sorcerer' && effectiveSubclass === '龙族血脉' ? 1 : 0;
  const hillDwarfBonus = (character.subrace || '').includes('丘陵矮人') ? 1 : 0;
  const avgGain =
    Math.max(1, calcHitDieAverage(character.hitDie) + conMod) +
    retroactiveConHp +
    toughBonus +
    draconicBonus +
    hillDwarfBonus;

  const existingSpellIds = new Set((character.knownSpells || []).map((s) => s.id));
  const learnableCantrips =
    spellQuota.cantrips > 0
      ? SRD_SPELLS.filter(
          (sp) =>
            sp.classes.includes(spellProg.spellClassListId) &&
            sp.level === 0 &&
            !existingSpellIds.has(sp.id)
        )
      : [];
  const learnableLeveled =
    spellProg.maxSpellLevel > 0 && spellQuota.leveledSpells > 0
      ? SRD_SPELLS.filter(
          (sp) =>
            sp.classes.includes(spellProg.spellClassListId) &&
            sp.level >= 1 &&
            sp.level <= spellProg.maxSpellLevel &&
            !existingSpellIds.has(sp.id)
        )
      : [];

  // Cross-class Magical Secrets candidates (Lore Bard Lv.6, All Bards Lv.10/14/18)
  const magicalSecretCandidates =
    levelInfo.magicalSecretsCount > 0
      ? SRD_SPELLS.filter(
          (sp) =>
            sp.level <= spellProg.maxSpellLevel &&
            !existingSpellIds.has(sp.id) &&
            !pickedNewSpellIds.includes(sp.id)
        )
      : [];

  // Pact of the Tome: 3 Cantrips from ANY class!
  const tomeCantripCandidates =
    levelInfo.unlocksPactBoon && pickedPactBoon === 'pact-tome'
      ? SRD_SPELLS.filter(
          (sp) =>
            sp.level === 0 &&
            !existingSpellIds.has(sp.id) &&
            !pickedNewSpellIds.includes(sp.id)
        )
      : [];

  // Warlock Mystic Arcanum (Lv.11/13/15/17 -> 6th/7th/8th/9th spell)
  const arcanumCandidates = levelInfo.mysticArcanumLevel
    ? SRD_SPELLS.filter(
        (sp) =>
          sp.level === levelInfo.mysticArcanumLevel &&
          !existingSpellIds.has(sp.id)
      )
    : [];

  // Spell Swap candidates for Known Casters
  const swappableExistingSpells = (character.knownSpells || []).filter((s) => s.level >= 1);
  const swapInCandidates =
    levelInfo.canSwapSpell && swapOutSpellId
      ? SRD_SPELLS.filter(
          (sp) =>
            sp.classes.includes(spellProg.spellClassListId) &&
            sp.level >= 1 &&
            sp.level <= spellProg.maxSpellLevel &&
            !existingSpellIds.has(sp.id) &&
            !pickedNewSpellIds.includes(sp.id)
        )
      : [];

  const existingManeuverIds = new Set((character.featureActions || []).map((f) => f.id));
  const availableManeuvers = BATTLE_MASTER_MANEUVERS.filter(
    (m) => !existingManeuverIds.has(m.id)
  );
  const unproficientSkills = SKILL_LIST.filter((sk) => (character.skills[sk.key] || 0) === 0);

  const pickedCantripCount = pickedNewSpellIds.filter((id) =>
    learnableCantrips.some((s) => s.id === id)
  ).length;
  const pickedLeveledCount = pickedNewSpellIds.filter((id) =>
    learnableLeveled.some((s) => s.id === id)
  ).length;

  const toggleQuotaSpell = (id: string, isCantrip: boolean) => {
    setPickedNewSpellIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (isCantrip) {
        if (pickedCantripCount >= spellQuota.cantrips) return prev;
      } else {
        if (pickedLeveledCount >= spellQuota.leveledSpells) return prev;
      }
      return [...prev, id];
    });
  };

  // Proficient (level === 1) skills eligible to upgrade to Expertise (level === 2)
  const expertiseCandidates = SKILL_LIST.filter((sk) => character.skills[sk.key] === 1);

  // Required-choice validation so players don't accidentally skip mandatory selections!
  const missingRequired: string[] = [];
  if (levelInfo.expertiseChoicesCount > 0 && expertiseCandidates.length >= levelInfo.expertiseChoicesCount && pickedExpertise.length < levelInfo.expertiseChoicesCount) {
    missingRequired.push(`专精技能（已选 ${pickedExpertise.length}/${levelInfo.expertiseChoicesCount}）`);
  }
  if (levelInfo.loreBonusSkillsCount > 0 && unproficientSkills.length >= levelInfo.loreBonusSkillsCount && pickedLoreSkills.length < levelInfo.loreBonusSkillsCount) {
    missingRequired.push(`逸闻学院额外技能（已选 ${pickedLoreSkills.length}/${levelInfo.loreBonusSkillsCount}）`);
  }
  if (levelInfo.maneuverChoicesCount > 0 && availableManeuvers.length >= levelInfo.maneuverChoicesCount && pickedManeuvers.length < levelInfo.maneuverChoicesCount) {
    missingRequired.push(`战斗大师战技（已选 ${pickedManeuvers.length}/${levelInfo.maneuverChoicesCount}）`);
  }
  if (levelInfo.invocationChoicesCount > 0 && pickedInvocations.length < levelInfo.invocationChoicesCount) {
    missingRequired.push(`魔能祈唤（已选 ${pickedInvocations.length}/${levelInfo.invocationChoicesCount}）`);
  }
  if (levelInfo.unlocksPactBoon && pickedPactBoon === 'pact-tome' && tomeCantripCandidates.length >= 3 && pickedTomeCantrips.length < 3) {
    missingRequired.push(`契约之书戏法（已选 ${pickedTomeCantrips.length}/3）`);
  }
  if (levelInfo.metamagicChoicesCount > 0 && pickedMetamagic.length < levelInfo.metamagicChoicesCount) {
    missingRequired.push(`超魔法（已选 ${pickedMetamagic.length}/${levelInfo.metamagicChoicesCount}）`);
  }
  if (levelInfo.magicalSecretsCount > 0 && magicalSecretCandidates.length >= levelInfo.magicalSecretsCount && pickedMagicalSecrets.length < levelInfo.magicalSecretsCount) {
    missingRequired.push(`魔法秘密法术（已选 ${pickedMagicalSecrets.length}/${levelInfo.magicalSecretsCount}）`);
  }
  if (levelInfo.mysticArcanumLevel && arcanumCandidates.length > 0 && !pickedArcanumId) {
    missingRequired.push(`${levelInfo.mysticArcanumLevel}环秘法奥义`);
  }

  const toggleMultiPick = <T,>(
    item: T,
    list: T[],
    setList: React.Dispatch<React.SetStateAction<T[]>>,
    limit: number
  ) => {
    setList((prev) => {
      if (prev.includes(item)) return prev.filter((x) => x !== item);
      if (prev.length >= limit) return [...prev.slice(1), item];
      return [...prev, item];
    });
  };

  // Build readable Spell Slot Change Preview badges
  const slotChanges: Array<{ label: string; before: string; after: string }> = [];
  if (previewSlotsResult.pactSlots.max > 0) {
    const beforeStr =
      character.pactSlots.max > 0
        ? `${character.pactSlots.max}格 (${character.pactSlots.level}环)`
        : '无';
    const afterStr = `${previewSlotsResult.pactSlots.max}格 (${previewSlotsResult.pactSlots.level}环 · 短休)`;
    slotChanges.push({ label: '邪术师契约位', before: beforeStr, after: afterStr });
  }
  for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]) {
    const oldMax = character.spellSlots[lvl]?.max ?? 0;
    const newMax = previewSlotsResult.spellSlots[lvl]?.max ?? 0;
    if (newMax > 0 || oldMax !== newMax) {
      slotChanges.push({ label: `${lvl}环法术位`, before: `${oldMax}`, after: `${newMax}` });
    }
  }

  const applyLevelUp = (hpGain: number, methodLabel: string) => {
    if (missingRequired.length > 0) {
      pushToast(`请先完成以下必选项：${missingRequired.join('、')}`, 'warn');
      return;
    }

    const allPickedSpellIds = new Set<string>([
      ...pickedNewSpellIds,
      ...pickedMagicalSecrets,
      ...pickedTomeCantrips,
      ...(pickedArcanumId ? [pickedArcanumId] : []),
      ...(swapOutSpellId && swapInSpellId ? [swapInSpellId] : []),
    ]);

    const newSpells = SRD_SPELLS.filter((sp) => allPickedSpellIds.has(sp.id)).map(
      ({ classes: _c, ...sp }) => sp
    );

    const logNotes: string[] = [];
    if (levelInfo.unlocksSubclass && pickedSubclass) logNotes.push(`子职业：${pickedSubclass}`);

    const styleObj = levelInfo.unlocksFightingStyle
      ? classFightingStyles.find((s) => s.id === pickedFightingStyle)
      : undefined;
    if (styleObj) logNotes.push(`战斗风格：${styleObj.name}`);

    if (levelInfo.expertiseChoicesCount > 0 && pickedExpertise.length > 0) {
      const names = pickedExpertise.map((k) => SKILL_LIST.find((s) => s.key === k)?.label || k);
      logNotes.push(`专精技能：${names.join('、')}`);
    }
    if (levelInfo.loreBonusSkillsCount > 0 && pickedLoreSkills.length > 0) {
      const names = pickedLoreSkills.map((k) => SKILL_LIST.find((s) => s.key === k)?.label || k);
      logNotes.push(`逸闻额外技能：${names.join('、')}`);
    }
    if (levelInfo.maneuverChoicesCount > 0 && pickedManeuvers.length > 0) {
      const names = pickedManeuvers.map(
        (id) => BATTLE_MASTER_MANEUVERS.find((m) => m.id === id)?.name || id
      );
      logNotes.push(`战技：${names.join('、')}`);
    }

    if (levelInfo.invocationChoicesCount > 0 && pickedInvocations.length > 0) {
      const names = pickedInvocations.map(
        (id) => ELDRITCH_INVOCATIONS.find((x) => x.id === id)?.name || id
      );
      logNotes.push(`魔能祈唤：${names.join('、')}`);
    }

    if (levelInfo.unlocksPactBoon) {
      const boon = WARLOCK_PACT_BOONS.find((b) => b.id === pickedPactBoon);
      if (boon) logNotes.push(`魔契恩赐：${boon.name}`);
    }

    if (levelInfo.metamagicChoicesCount > 0 && pickedMetamagic.length > 0) {
      const names = pickedMetamagic.map(
        (id) => SORCERER_METAMAGIC.find((x) => x.id === id)?.name || id
      );
      logNotes.push(`超魔法：${names.join('、')}`);
    }

    if (levelInfo.unlocksAsiOrFeat) {
      if (asiMode === 'asi') {
        const l1 = ABILITY_LIST.find((a) => a.key === asiPick1)?.label;
        const l2 = ABILITY_LIST.find((a) => a.key === asiPick2)?.label;
        logNotes.push(asiPick1 === asiPick2 ? `属性提升：${l1} +2` : `属性提升：${l1} +1、${l2} +1`);
      } else if (chosenFeat) {
        const resSuffix = chosenFeat.chooseSaveAbility
          ? `（${ABILITY_LIST.find((a) => a.key === resilientAbility)?.label} +1 与豁免熟练）`
          : '';
        logNotes.push(`专长：${chosenFeat.name}${resSuffix}`);
      }
    }

    if (swapOutSpellId && swapInSpellId) {
      const oldSp = character.knownSpells.find((s) => s.id === swapOutSpellId);
      const newSp = SRD_SPELLS.find((s) => s.id === swapInSpellId);
      if (oldSp && newSp) logNotes.push(`法术替换：${oldSp.name} → ${newSp.name}`);
    }

    if (newSpells.length > 0) {
      logNotes.push(`新习得法术：${newSpells.map((s) => s.name).join('、')}`);
    }

    updateCharacter((prev) => {
      const nextAbilities = { ...prev.abilities };
      const nextSaves = { ...prev.savingThrows };
      const nextInitOverride = prev.initBonusOverride;
      let nextSpeed = prev.speed + levelInfo.monkSpeedIncrement;

      if (classId === 'barbarian' && nextLevel === 5) nextSpeed += 10;

      // Monk Lv.14 Diamond Soul: proficient in ALL 6 saving throws!
      if (levelInfo.monkDiamondSoul) {
        for (const ab of ABILITY_LIST) {
          if ((nextSaves[ab.key] || 0) < 1) nextSaves[ab.key] = 1;
        }
      }
      // Rogue Lv.15 Slippery Mind: proficient in Wisdom saving throws!
      if (classId === 'rogue' && nextLevel === 15 && (nextSaves.wis || 0) < 1) {
        nextSaves.wis = 1;
      }

      if (levelInfo.unlocksAsiOrFeat) {
        if (asiMode === 'asi') {
          nextAbilities[asiPick1] = Math.min(20, nextAbilities[asiPick1] + 1);
          nextAbilities[asiPick2] = Math.min(20, nextAbilities[asiPick2] + 1);
        } else if (chosenFeat) {
          // Alert (+5 init) is computed dynamically by getCharacterInitBonus5e so future DEX / Jack of All Trades still scale!
          if (chosenFeat.speedBonusAdd) {
            nextSpeed += chosenFeat.speedBonusAdd;
          }
          if (chosenFeat.id === 'heavy-armor-master') {
            nextAbilities.str = Math.min(20, nextAbilities.str + 1);
          }
          if (chosenFeat.chooseSaveAbility) {
            nextAbilities[resilientAbility] = Math.min(20, nextAbilities[resilientAbility] + 1);
            if ((nextSaves[resilientAbility] || 0) < 1) {
              nextSaves[resilientAbility] = 1;
            }
          }
        }
      }

      // Upgrade chosen Expertise skills to 2 (+2*PB) & Lore Bard bonus skills to 1 (+PB)
      const nextSkills = { ...prev.skills };
      for (const sk of pickedExpertise) {
        nextSkills[sk] = 2;
      }
      for (const sk of pickedLoreSkills) {
        if ((nextSkills[sk] || 0) < 1) nextSkills[sk] = 1;
      }

      // Auto-set Spellcasting Ability if Eldritch Knight / Arcane Trickster / Paladin Lv.2 / Ranger Lv.2
      let nextSpellAbility = prev.spellcastingAbility;
      if (!nextSpellAbility) {
        if (effectiveSubclass === '奥法骑士' || effectiveSubclass === '诡术师') {
          nextSpellAbility = 'int';
        } else if (classId === 'paladin') {
          nextSpellAbility = 'cha';
        } else if (classId === 'ranger') {
          nextSpellAbility = 'wis';
        }
      }

      const { spellSlots, pactSlots } = buildSpellSlotsForClassLevel(
        prev.className,
        nextLevel,
        effectiveSubclass,
        prev.spellSlots,
        prev.pactSlots
      );

      // Auto-scale ALL class resources through Lv.20
      const scaledResources = prev.resources.map((r) => {
        if (classId === 'monk' && r.name.includes('气点')) {
          return { ...r, max: nextLevel, current: nextLevel };
        }
        if (classId === 'sorcerer' && r.name.includes('术法点')) {
          return { ...r, max: nextLevel, current: nextLevel };
        }
        if (classId === 'paladin' && r.name.includes('圣疗')) {
          return { ...r, max: nextLevel * 5, current: nextLevel * 5 };
        }
        if (classId === 'barbarian' && r.name.includes('狂暴')) {
          const rMax = getBarbarianRageMax(nextLevel);
          return { ...r, max: rMax, current: rMax };
        }
        if (classId === 'bard' && r.name.includes('诗人激励')) {
          const die = getBardInspirationDie(nextLevel);
          return {
            ...r,
            name: `诗人激励 (d${die})`,
            resetOn: nextLevel >= 5 ? ('short' as const) : ('long' as const),
          };
        }
        if (classId === 'fighter' && r.name.includes('卓越骰')) {
          const sDie = getSuperiorityDie(nextLevel);
          const sMax = getSuperiorityMax(nextLevel);
          return { ...r, name: `卓越骰 (d${sDie})`, max: sMax, current: sMax };
        }
        if (classId === 'fighter' && r.name.includes('动作如潮')) {
          const surgeMax = nextLevel >= 17 ? 2 : 1;
          return { ...r, max: surgeMax, current: surgeMax };
        }
        if (classId === 'fighter' && r.name.includes('不屈')) {
          const indMax = nextLevel >= 17 ? 3 : nextLevel >= 13 ? 2 : 1;
          return { ...r, max: indMax, current: indMax };
        }
        if (classId === 'cleric' && r.name.includes('引导神力')) {
          const cdMax = nextLevel >= 18 ? 3 : nextLevel >= 6 ? 2 : 1;
          return { ...r, max: cdMax, current: cdMax };
        }
        return r;
      });

      const kit = buildClassFeatureKit(
        prev.className,
        nextLevel,
        effectiveSubclass,
        nextAbilities
      );
      const existingResPrefixes = new Set(scaledResources.map((r) => r.name.split(' ')[0]));
      const kitAddedRes = [...levelInfo.newResources, ...kit.resources]
        .filter((r) => {
          const key = r.name.split(' ')[0];
          if (existingResPrefixes.has(key)) return false;
          existingResPrefixes.add(key);
          return true;
        })
        .map((r, idx) => ({ ...r, id: `res-lv${nextLevel}-${Date.now()}-${idx}` }));

      const extraResources = [...kitAddedRes];

      // For Battle Master: respect exact player-chosen maneuvers instead of dumping all 5!
      const nonBmKitActions =
        classId === 'fighter' && effectiveSubclass === '战斗大师'
          ? kit.featureActions.filter((a) => !a.id.startsWith('bm-'))
          : kit.featureActions;
      const extraFeatureActions: CharacterFeatureAction[] = [...nonBmKitActions];

      for (const mId of pickedManeuvers) {
        const built = buildBattleMasterManeuverAction(mId, nextLevel);
        if (built) extraFeatureActions.push(built);
      }

      if (levelInfo.unlocksAsiOrFeat && asiMode === 'feat' && chosenFeat?.id === 'lucky') {
        if (!existingResPrefixes.has('幸运点')) {
          extraResources.push({ ...LUCKY_FEAT_RESOURCE, id: `res-lucky-${Date.now()}` });
        }
        extraFeatureActions.push(LUCKY_FEAT_ACTION);
      }

      for (const mmId of pickedMetamagic) {
        const mm = SORCERER_METAMAGIC.find((m) => m.id === mmId);
        if (!mm) continue;
        extraFeatureActions.push({
          id: `mm-${mm.id}`,
          name: `超魔法：${mm.name.split('（')[0]}`,
          actionCost: 'free',
          resourceNameMatch: '术法点',
          resourceCost: mm.id === 'quickened' ? 2 : 1,
          summary: mm.summary,
        });
      }

      const nextAttacks = prev.attacks.map((a) => {
        if (classId === 'rogue' && a.name.includes('偷袭')) {
          return { ...a, actionCost: 'free' as const, damageExpr: `${Math.ceil(nextLevel / 2)}d6` };
        }
        if (pickedInvocations.includes('agonizing-blast') && a.name.includes('魔能爆')) {
          return { ...a, addAbilityToDamage: true };
        }
        return a;
      });

      const invocationSpells = [...newSpells];
      if (pickedInvocations.includes('armor-of-shadows')) {
        invocationSpells.push({
          id: 'sp-armor-of-shadows',
          name: '法师护甲 (阴影护甲·免费)',
          level: 0,
          actionCost: 'action',
          attackType: 'utility',
          range: '自身',
          summary: '魔能祈唤：随意对自己施放法师护甲，AC 变为 13 + 敏捷调整值，不消耗法术位！',
        });
      }

      // Refresh superiority die size on previously learned Battle Master maneuvers
      const prevActsMap = new Map<string, CharacterFeatureAction>();
      for (const a of prev.featureActions || []) {
        if (a.id.startsWith('bm-')) {
          const refreshed = buildBattleMasterManeuverAction(a.id, nextLevel);
          prevActsMap.set(a.id, refreshed || a);
        } else {
          prevActsMap.set(a.id, a);
        }
      }
      for (const a of extraFeatureActions) prevActsMap.set(a.id, a);
      const mergedFeatureActions = Array.from(prevActsMap.values());

      // Apply Spell Swap removal if selected, then merge newly learned spells
      const existingSpellMap = new Map<string, (typeof invocationSpells)[number]>();
      for (const sp of prev.knownSpells || []) {
        if (swapOutSpellId && swapInSpellId && sp.id === swapOutSpellId) continue;
        existingSpellMap.set(sp.id, sp);
      }
      for (const sp of invocationSpells) existingSpellMap.set(sp.id, sp);

      const appendedNotes = [
        `\n【Lv.${nextLevel} 升级记录】`,
        ...levelInfo.features.map((f) => `• ${f.name}：${f.description}`),
        ...logNotes.map((n) => `• ${n}`),
      ].join('\n');
      const nextFeaturesAndNotes = `${prev.featuresAndNotes || ''}${appendedNotes}`;
      // Recompute AC via equipment/Defense/Unarmored rules so Defense (+1 AC) ONLY applies while wearing armor!
      const derivedAfter = computeEquipmentDerivedStats5e({
        ...prev,
        subclass: effectiveSubclass,
        abilities: nextAbilities,
        featuresAndNotes: nextFeaturesAndNotes,
      });
      const nextAc = derivedAfter.computedAc ?? prev.ac;

      return {
        ...prev,
        level: nextLevel,
        subclass: effectiveSubclass,
        multiclassLevels: prev.multiclassLevels?.length
          ? prev.multiclassLevels.map((m, idx) =>
              idx === 0 ? { ...m, level: m.level + 1, subclass: effectiveSubclass } : m
            )
          : undefined,
        abilities: nextAbilities,
        savingThrows: nextSaves,
        skills: nextSkills,
        ac: nextAc,
        speed: nextSpeed,
        initBonusOverride: nextInitOverride,
        spellcastingAbility: nextSpellAbility,
        hp: {
          ...prev.hp,
          max: prev.hp.max + hpGain,
          current: prev.hp.current + hpGain,
        },
        hitDice: {
          current: prev.hitDice.current + 1,
          max: nextLevel,
        },
        spellSlots,
        pactSlots,
        attacks: nextAttacks,
        resources: [...scaledResources, ...extraResources],
        knownSpells: Array.from(existingSpellMap.values()),
        featureActions: mergedFeatureActions,
        featuresAndNotes: `${prev.featuresAndNotes}${appendedNotes}`.trim(),
      };
    });

    getSocket().emit('log:system-note', {
      title: '角色升级',
      content: `${character.name} 升至 Lv.${nextLevel}！通过【${methodLabel}】增加 ${hpGain} 最大 HP（熟练加值 +${nextPb}）${logNotes.length ? `；${logNotes.join('，')}` : ''}。`,
    });
    getSocket().emit('character:consume-level-up');
    pushToast(`🎉 已升级至 Lv.${nextLevel}，最大 HP +${hpGain}！`, 'gold');
    onClose();
  };

  const handleRollHitDie = async () => {
    if (missingRequired.length > 0) {
      pushToast(`请先完成以下必选项：${missingRequired.join('、')}`, 'warn');
      return;
    }
    setRolling(true);
    const expr = `1d${character.hitDie}${formatSigned(conMod)}`;
    const entry = await rollDice({
      expression: expr,
      label: `Lv.${nextLevel} 升级生命骰`,
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
    });
    setRolling(false);
    if (entry?.roll) {
      const gain = Math.max(1, entry.roll.total) + retroactiveConHp + toughBonus + draconicBonus;
      applyLevelUp(gain, `掷生命骰 ${expr}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="fantasy-panel flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-gold-500/30 bg-obsidian-950/90 px-5 py-3.5">
          <div className="flex items-center gap-2 text-gold-300">
            <ArrowUpCircle className="h-5 w-5" />
            <h3 className="font-fantasy text-base font-bold">
              角色升级向导（Lv.{character.level} → Lv.{nextLevel} · {character.className}）
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* V28: Multiclassing (PHB p.163) Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 bg-obsidian-900/70 px-5 py-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMulticlassMode(false)}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                !multiclassMode
                  ? 'bg-gold-500 text-obsidian-950'
                  : 'border border-obsidian-700 bg-obsidian-950 text-slate-300 hover:text-white'
              }`}
            >
              升级主职业（{character.className}）
            </button>
            <button
              type="button"
              onClick={() => setMulticlassMode(true)}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                multiclassMode
                  ? 'bg-purple-500 text-obsidian-950'
                  : 'border border-obsidian-700 bg-obsidian-950 text-slate-300 hover:text-white'
              }`}
            >
              🔀 兼职新职业 / 副职业 (PHB p.163)
            </button>
          </div>
          {character.multiclassLevels && character.multiclassLevels.length > 1 && (
            <span className="text-[10px] text-purple-300">
              当前职业分配：{character.multiclassLevels.map((m) => `${m.className} ${m.level}`).join(' / ')}
            </span>
          )}
        </div>

        {multiclassMode && (() => {
          const mcPreset = SRD_CLASSES.find((c) => c.name === multiclassTargetName) || SRD_CLASSES[0];
          const mcEligibility = evaluateMulticlassEligibility5e(character, mcPreset.name);
          const existingEntries =
            character.multiclassLevels && character.multiclassLevels.length > 0
              ? character.multiclassLevels
              : [{ className: character.className, level: character.level, subclass: character.subclass, hitDie: character.hitDie }];
          const existingMc = existingEntries.find((e) => e.className === mcPreset.name);
          const nextMcClassLevel = (existingMc?.level || 0) + 1;
          const nextEntries = existingMc
            ? existingEntries.map((e) => (e.className === mcPreset.name ? { ...e, level: nextMcClassLevel } : e))
            : [...existingEntries, { className: mcPreset.name, level: 1, hitDie: mcPreset.hitDie }];
          const mcSlotPreview = computeMulticlassSpellSlots5e(nextEntries);
          const mergedSpellSlots = { ...character.spellSlots };
          for (let l = 1; l <= 9; l++) {
            const lvl = l as SpellLevel;
            const prevMax = character.spellSlots[lvl]?.max || 0;
            const nextMax = Math.max(prevMax, mcSlotPreview.slots[lvl] || 0);
            mergedSpellSlots[lvl] = {
              max: nextMax,
              used: Math.min(character.spellSlots[lvl]?.used || 0, nextMax),
            };
          }
          const warlockEntry = nextEntries.find((e) => resolveClassIdByName(e.className) === 'warlock');
          const mergedPactSlots = warlockEntry
            ? buildSpellSlotsForClassLevel('邪术师', warlockEntry.level, warlockEntry.subclass, character.spellSlots, character.pactSlots).pactSlots
            : character.pactSlots;
          const mcAvgHp = Math.max(1, calcHitDieAverage(mcPreset.hitDie) + conMod);
          const mcInfo = getClassLevelUpInfo(resolveClassIdByName(mcPreset.name), nextMcClassLevel);

          const applyMulticlassLevel = (hpGain: number, label: string) => {
            if (!mcEligibility.eligible) {
              pushToast(`🚫 ${mcEligibility.reason || '不满足兼职属性先决条件'}`, 'error');
              return;
            }
            const mcKit = buildClassFeatureKit(mcPreset.name, nextMcClassLevel, undefined, character.abilities);
            updateCharacter((prev) => {
              const prevResNames = new Set((prev.resources || []).map((r) => r.name));
              const extraRes = mcKit.resources
                .filter((r) => !prevResNames.has(r.name))
                .map((r, i) => ({ ...r, id: `mc-res-${Date.now()}-${i}` }));
              const prevActIds = new Set((prev.featureActions || []).map((a) => a.id));
              const extraActs = mcKit.featureActions.filter((a) => !prevActIds.has(a.id));
              const note = `\n【Lv.${nextLevel} 兼职记录：${mcPreset.name} Lv.${nextMcClassLevel}】\n${mcInfo.features.map((f) => `• ${f.name}：${f.description}`).join('\n')}`;
              return {
                ...prev,
                level: nextLevel,
                multiclassLevels: nextEntries,
                spellcastingAbility: prev.spellcastingAbility || mcPreset.spellcastingAbility,
                hp: {
                  ...prev.hp,
                  max: prev.hp.max + hpGain,
                  current: prev.hp.current + hpGain,
                },
                hitDice: {
                  current: prev.hitDice.current + 1,
                  max: nextLevel,
                },
                spellSlots: mergedSpellSlots,
                pactSlots: mergedPactSlots,
                resources: [...prev.resources, ...extraRes],
                featureActions: [...(prev.featureActions || []), ...extraActs],
                featuresAndNotes: `${prev.featuresAndNotes || ''}${note}`.trim(),
              };
            });
            getSocket().emit('log:system-note', {
              title: '角色兼职升级',
              content: `🔀【${character.name}】升至总等级 Lv.${nextLevel}（兼职 ${mcPreset.name} Lv.${nextMcClassLevel}）！通过【${label}】增加 ${hpGain} 最大 HP（合并施法者等级 ${mcSlotPreview.effectiveCasterLevel}，熟练加值 +${nextPb}）。`,
            });
            getSocket().emit('character:consume-level-up');
            pushToast(`🎉 兼职升级成功：${mcPreset.name} Lv.${nextMcClassLevel}（总 Lv.${nextLevel}）！`, 'gold');
            onClose();
          };

          return (
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs text-slate-300">
              <div className="space-y-2 rounded-xl border border-purple-500/40 bg-purple-950/20 p-3.5">
                <label className="block text-[11px] font-bold text-purple-200">
                  选择要兼职/提升的职业
                </label>
                <select
                  value={multiclassTargetName}
                  onChange={(e) => setMulticlassTargetName(e.target.value)}
                  className="w-full rounded-lg border border-purple-500/40 bg-obsidian-950 px-3 py-2 text-slate-100 focus:border-gold-400 focus:outline-none"
                >
                  {SRD_CLASSES.filter((c) => c.name !== character.className).map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} (生命骰 d{c.hitDie})
                    </option>
                  ))}
                </select>
                {mcEligibility.eligible ? (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    ✅ 满足 PHB p.163 兼职属性先决条件！即将获得【{mcPreset.name} Lv.{nextMcClassLevel}】，合并施法者等级：{mcSlotPreview.effectiveCasterLevel}。
                  </div>
                ) : (
                  <div className="rounded-lg border border-rose-500/50 bg-crimson-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                    ❌ 暂不满足属性先决条件：{mcEligibility.reason}
                  </div>
                )}
              </div>

              {mcInfo.features.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-gold-500/35 bg-gold-500/10 p-3">
                  <div className="font-bold text-gold-300">
                    ✨ {mcPreset.name} Lv.{nextMcClassLevel} 解锁特性
                  </div>
                  {mcInfo.features.map((f) => (
                    <div key={f.name} className="text-[11px] text-slate-200">
                      • <strong>{f.name}</strong>：{f.description}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  disabled={!mcEligibility.eligible}
                  onClick={() => applyMulticlassLevel(mcAvgHp, `取平均值 (${calcHitDieAverage(mcPreset.hitDie)}${formatSigned(conMod)})`)}
                  className="flex-1 rounded-xl bg-gradient-to-r from-purple-500 to-gold-500 py-2.5 text-xs font-extrabold text-obsidian-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ✅ 确认兼职（固定均值 +{mcAvgHp} HP）
                </button>
                <button
                  type="button"
                  disabled={!mcEligibility.eligible || rolling}
                  onClick={async () => {
                    setRolling(true);
                    const expr = `1d${mcPreset.hitDie}${formatSigned(conMod)}`;
                    const entry = await rollDice({
                      expression: expr,
                      label: `兼职 ${mcPreset.name} Lv.${nextMcClassLevel} 生命骰`,
                      senderOverride: character.name,
                      consumeInspiration: false,
                    });
                    setRolling(false);
                    if (entry?.roll) {
                      applyMulticlassLevel(Math.max(1, entry.roll.total), `掷生命骰 ${expr}`);
                    }
                  }}
                  className="flex-1 rounded-xl border border-gold-500/50 bg-obsidian-900 py-2.5 text-xs font-bold text-gold-300 hover:bg-obsidian-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  🎲 掷生命骰 (1d{mcPreset.hitDie}{formatSigned(conMod)}) 兼职
                </button>
              </div>
            </div>
          );
        })()}

        {!multiclassMode && (
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs text-slate-300">
          {/* Core Progression Strip */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5">
              <div className="text-[10px] text-slate-400">角色等级</div>
              <div className="mt-0.5 font-mono text-base font-extrabold text-gold-300">
                Lv.{character.level} → Lv.{nextLevel}
              </div>
            </div>
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5">
              <div className="text-[10px] text-slate-400">熟练加值 (PB)</div>
              <div className="mt-0.5 font-mono text-base font-extrabold text-emerald-300">
                +{oldPb} → +{nextPb} {nextPb > oldPb && '⬆'}
              </div>
            </div>
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5">
              <div className="text-[10px] text-slate-400">生命骰上限</div>
              <div className="mt-0.5 font-mono text-base font-extrabold text-rose-300">
                {character.level}d{character.hitDie} → {nextLevel}d{character.hitDie}
              </div>
            </div>
          </div>

          {/* Automatic 5e Spell Slot Progression Preview */}
          {slotChanges.length > 0 && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/25 p-3 space-y-2">
              <div className="font-bold text-sky-300">
                ✨ 法术位成长预览
              </div>
              <div className="flex flex-wrap gap-2">
                {slotChanges.map((sc) => (
                  <div
                    key={sc.label}
                    className="rounded-lg border border-sky-500/30 bg-obsidian-950 px-2.5 py-1.5 font-mono"
                  >
                    <span className="text-slate-400">{sc.label}：</span>
                    <span className="text-slate-300">{sc.before}</span>
                    <span className="mx-1 text-gold-400">→</span>
                    <strong className="text-sky-300">{sc.after}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unlocked Class Features */}
          {levelInfo.features.length > 0 && (
            <div className="rounded-xl border border-gold-500/35 bg-gold-500/10 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-gold-300">
                <Sparkles className="h-4 w-4" />
                Lv.{nextLevel} 解锁的职业特性
              </div>
              {levelInfo.features.map((f, i) => (
                <div key={i} className="rounded-lg bg-obsidian-950/80 p-2.5">
                  <div className="font-bold text-gold-200">{f.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-300">{f.description}</div>
                </div>
              ))}
            </div>
          )}

          {/* Fighting Style Choice (Filtered by Class!) */}
          {levelInfo.unlocksFightingStyle && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3.5 space-y-2">
              <div className="font-bold text-emerald-300">选择战斗风格</div>
              <div className="grid grid-cols-2 gap-2">
                {classFightingStyles.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setPickedFightingStyle(st.id)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      pickedFightingStyle === st.id
                        ? 'border-emerald-400 bg-emerald-500/20'
                        : 'border-obsidian-700 bg-obsidian-950/80 hover:border-emerald-400/50'
                    }`}
                  >
                    <div className="font-bold text-emerald-200">{st.name}</div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{st.summary}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Subclass Selection */}
          {levelInfo.unlocksSubclass && subclassMeta && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-3.5 space-y-2">
              <div className="font-bold text-sky-300">
                选择子职业 / 专精道途（{character.className}）
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {subclassMeta.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPickedSubclass(opt.name)}
                    className={`rounded-xl border p-3 text-left transition ${
                      pickedSubclass === opt.name
                        ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                        : 'border-obsidian-700 bg-obsidian-950/80 hover:border-sky-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-gold-200">
                      {opt.name}
                      {pickedSubclass === opt.name && <Check className="h-4 w-4 text-gold-400" />}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{opt.summary}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Battle Master Maneuver Selection (Lv.3 pick 3; Lv.7/10/15 pick 2) */}
          {levelInfo.maneuverChoicesCount > 0 && availableManeuvers.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-200">
                  战斗大师战技（自选 {levelInfo.maneuverChoicesCount} 项）
                </span>
                <span className="font-mono text-amber-300">
                  {pickedManeuvers.length} / {levelInfo.maneuverChoicesCount}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {availableManeuvers.map((m) => {
                  const active = pickedManeuvers.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          m.id,
                          pickedManeuvers,
                          setPickedManeuvers,
                          levelInfo.maneuverChoicesCount
                        )
                      }
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                          : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300 hover:border-amber-400/50'
                      }`}
                    >
                      <div className="font-bold">{m.name}</div>
                      <p className="mt-0.5 text-[10px] text-slate-400">{m.shortDesc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lore Bard Lv.3 Bonus 3 Skills */}
          {levelInfo.loreBonusSkillsCount > 0 && unproficientSkills.length > 0 && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sky-200">
                  逸闻学院额外技能熟练（任选 {levelInfo.loreBonusSkillsCount} 项）
                </span>
                <span className="font-mono text-sky-300">
                  {pickedLoreSkills.length} / {levelInfo.loreBonusSkillsCount}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {unproficientSkills.map((sk) => {
                  const active = pickedLoreSkills.includes(sk.key);
                  return (
                    <button
                      key={sk.key}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          sk.key,
                          pickedLoreSkills,
                          setPickedLoreSkills,
                          levelInfo.loreBonusSkillsCount
                        )
                      }
                      className={`rounded-lg border px-2 py-1.5 font-semibold transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                          : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {sk.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Expertise Skill Upgrades (Rogue Lv.6 / Bard Lv.3,10) */}
          {levelInfo.expertiseChoicesCount > 0 && (
            <div className="rounded-xl border border-gold-500/40 bg-obsidian-950/85 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-gold-300">
                  专精升级（选择 {levelInfo.expertiseChoicesCount} 项已熟练技能升为专精 +2×PB）
                </span>
                <span className="font-mono text-gold-300">
                  {pickedExpertise.length} / {levelInfo.expertiseChoicesCount}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {expertiseCandidates.map((sk) => {
                  const active = pickedExpertise.includes(sk.key);
                  return (
                    <button
                      key={sk.key}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          sk.key,
                          pickedExpertise,
                          setPickedExpertise,
                          levelInfo.expertiseChoicesCount
                        )
                      }
                      className={`rounded-lg border px-2 py-1.5 font-semibold transition ${
                        active
                          ? 'border-gold-400 bg-gold-500/25 text-gold-200'
                          : 'border-obsidian-700 bg-obsidian-900 text-slate-300'
                      }`}
                    >
                      {active ? '★ ' : ''}
                      {sk.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Warlock Eldritch Invocations */}
          {levelInfo.invocationChoicesCount > 0 && (
            <div className="rounded-xl border border-purple-500/40 bg-purple-950/20 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-purple-200">
                  邪术师魔能祈唤（选择 {levelInfo.invocationChoicesCount} 项）
                </span>
                <span className="font-mono text-purple-300">
                  {pickedInvocations.length} / {levelInfo.invocationChoicesCount}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {ELDRITCH_INVOCATIONS.map((inv) => {
                  const active = pickedInvocations.includes(inv.id);
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          inv.id,
                          pickedInvocations,
                          setPickedInvocations,
                          levelInfo.invocationChoicesCount
                        )
                      }
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                          : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300 hover:border-purple-400/50'
                      }`}
                    >
                      <div className="font-bold">{inv.name}</div>
                      <p className="mt-0.5 text-[10px] text-slate-400">{inv.summary}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Warlock Pact Boon (Lv.3) + Pact of the Tome 3 Cross-Class Cantrips */}
          {levelInfo.unlocksPactBoon && (
            <div className="rounded-xl border border-purple-500/40 bg-purple-950/20 p-3.5 space-y-3">
              <div className="font-bold text-purple-200">魔契恩赐（三选一）</div>
              <div className="grid grid-cols-3 gap-2">
                {WARLOCK_PACT_BOONS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setPickedPactBoon(b.id)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      pickedPactBoon === b.id
                        ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                        : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300'
                    }`}
                  >
                    <div className="font-bold">{b.name}</div>
                    <p className="mt-1 text-[10px] text-slate-400">{b.summary}</p>
                  </button>
                ))}
              </div>
              {pickedPactBoon === 'pact-tome' && tomeCantripCandidates.length > 0 && (
                <div className="space-y-1.5 border-t border-purple-500/30 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-200">契约之书：从任意职业额外选择 3 道戏法</span>
                    <span className="font-mono text-purple-300">{pickedTomeCantrips.length} / 3</span>
                  </div>
                  <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                    {tomeCantripCandidates.map((sp) => {
                      const active = pickedTomeCantrips.includes(sp.id);
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => toggleMultiPick(sp.id, pickedTomeCantrips, setPickedTomeCantrips, 3)}
                          className={`rounded-lg border p-2 text-left transition ${
                            active
                              ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                              : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300'
                          }`}
                        >
                          <div className="font-bold">{sp.name}</div>
                          <RichTooltip title={sp.name} meta={sp.range} content={sp.summary}>
                            <p className="line-clamp-1 text-[10px] text-slate-400">{sp.summary}</p>
                          </RichTooltip>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sorcerer Metamagic (Lv.3 / 10 / 17) */}
          {levelInfo.metamagicChoicesCount > 0 && (
            <div className="rounded-xl border border-rose-500/40 bg-crimson-900/20 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-rose-200">
                  术士超魔法（Metamagic · 选择 {levelInfo.metamagicChoicesCount} 项）
                </span>
                <span className="font-mono text-rose-300">
                  {pickedMetamagic.length} / {levelInfo.metamagicChoicesCount}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SORCERER_METAMAGIC.map((mm) => {
                  const active = pickedMetamagic.includes(mm.id);
                  return (
                    <button
                      key={mm.id}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          mm.id,
                          pickedMetamagic,
                          setPickedMetamagic,
                          levelInfo.metamagicChoicesCount
                        )
                      }
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                          : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300'
                      }`}
                    >
                      <div className="font-bold">{mm.name}</div>
                      <p className="mt-0.5 text-[10px] text-slate-400">{mm.summary}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ASI or Feat Selection */}
          {levelInfo.unlocksAsiOrFeat && (
            <div className="rounded-xl border border-amber-500/40 bg-obsidian-950/85 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-300">属性值提升（ASI +2）或 经典专长二选一</span>
                <div className="inline-flex rounded-lg border border-obsidian-700 bg-obsidian-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setAsiMode('asi')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      asiMode === 'asi' ? 'bg-gold-500 text-obsidian-950' : 'text-slate-400'
                    }`}
                  >
                    属性提升 (+2)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAsiMode('feat')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      asiMode === 'feat' ? 'bg-gold-500 text-obsidian-950' : 'text-slate-400'
                    }`}
                  >
                    选择专长 (Feat)
                  </button>
                </div>
              </div>

              {asiMode === 'asi' ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">属性点 +1（第一项）</span>
                    <select
                      value={asiPick1}
                      onChange={(e) => setAsiPick1(e.target.value as AbilityKey)}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-100"
                    >
                      {ASI_ABILITIES.map((k) => (
                        <option key={k} value={k}>
                          {ABILITY_LIST.find((a) => a.key === k)?.label}（当前 {character.abilities[k]}）
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">属性点 +1（第二项，可重复选同一项 +2）</span>
                    <select
                      value={asiPick2}
                      onChange={(e) => setAsiPick2(e.target.value as AbilityKey)}
                      className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-100"
                    >
                      {ASI_ABILITIES.map((k) => (
                        <option key={k} value={k}>
                          {ABILITY_LIST.find((a) => a.key === k)?.label}（当前 {character.abilities[k]}）
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    {SRD_FEATS.map((ft) => (
                      <button
                        key={ft.id}
                        type="button"
                        onClick={() => setPickedFeatId(ft.id)}
                        className={`rounded-xl border p-2.5 text-left transition ${
                          pickedFeatId === ft.id
                            ? 'border-gold-400 bg-gold-500/15'
                            : 'border-obsidian-700 bg-obsidian-900 hover:border-gold-500/40'
                        }`}
                      >
                        <div className="font-bold text-gold-200">{ft.name}</div>
                        <p className="mt-0.5 text-[11px] text-slate-400">{ft.summary}</p>
                      </button>
                    ))}
                  </div>
                  {chosenFeat?.chooseSaveAbility && (
                    <div className="flex items-center gap-2 rounded-lg border border-gold-500/40 bg-obsidian-900 px-3 py-2">
                      <span className="font-bold text-gold-300">强韧专长属性 +1 并获得该项豁免熟练：</span>
                      <select
                        value={resilientAbility}
                        onChange={(e) => setResilientAbility(e.target.value as AbilityKey)}
                        className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-slate-100"
                      >
                        {ASI_ABILITIES.map((k) => (
                          <option key={k} value={k}>
                            {ABILITY_LIST.find((a) => a.key === k)?.label}（当前 {character.abilities[k]}）
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* New Spells Learning for Casters */}
          {(learnableCantrips.length > 0 || learnableLeveled.length > 0) && (
            <div className="rounded-xl border border-purple-500/35 bg-purple-950/15 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-purple-200">
                  <BookOpen className="h-4 w-4 text-purple-400" />
                  本级新学习法术
                </span>
                <span className="text-[11px] text-purple-300/90">
                  {spellQuota.cantrips > 0 ? `戏法最多选 ${spellQuota.cantrips} 道` : ''}
                  {spellQuota.cantrips > 0 && spellQuota.leveledSpells > 0 ? ' · ' : ''}
                  {spellQuota.leveledSpells > 0 ? `环阶法术最多选 ${spellQuota.leveledSpells} 道` : ''}
                </span>
              </div>

              {learnableCantrips.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-300">0 环戏法</span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono font-bold ${
                        pickedCantripCount >= spellQuota.cantrips
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-purple-500/20 text-purple-200'
                      }`}
                    >
                      已选 {pickedCantripCount} / {spellQuota.cantrips}
                    </span>
                  </div>
                  <div className="grid max-h-32 grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {learnableCantrips.map((sp) => {
                      const checked = pickedNewSpellIds.includes(sp.id);
                      const locked = !checked && pickedCantripCount >= spellQuota.cantrips;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          disabled={locked}
                          onClick={() => toggleQuotaSpell(sp.id, true)}
                          className={`flex flex-col items-start rounded-xl border p-2 text-left transition ${
                            checked
                              ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                              : locked
                                ? 'border-obsidian-800 bg-obsidian-950/40 text-slate-500 opacity-45 cursor-not-allowed'
                                : 'border-obsidian-700 bg-obsidian-900/90 text-slate-300 hover:border-purple-500/40'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="font-bold">{sp.name}</span>
                            {sp.concentration && <Flame className="h-3 w-3 text-amber-400" />}
                          </div>
                          <RichTooltip
                            title={sp.name}
                            meta={`${sp.level === 0 ? '戏法' : `${sp.level} 环`}${sp.range ? ` · ${sp.range}` : ''}${sp.concentration ? ' · 专注' : ''}`}
                            content={sp.summary}
                          >
                            <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">{sp.summary}</p>
                          </RichTooltip>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {learnableLeveled.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-300">
                      有环法术（最高 {spellProg.maxSpellLevel} 环）
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono font-bold ${
                        pickedLeveledCount >= spellQuota.leveledSpells
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-purple-500/20 text-purple-200'
                      }`}
                    >
                      已选 {pickedLeveledCount} / {spellQuota.leveledSpells}
                    </span>
                  </div>
                  <div className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {learnableLeveled.map((sp) => {
                      const checked = pickedNewSpellIds.includes(sp.id);
                      const locked = !checked && pickedLeveledCount >= spellQuota.leveledSpells;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          disabled={locked}
                          onClick={() => toggleQuotaSpell(sp.id, false)}
                          className={`flex flex-col items-start rounded-xl border p-2 text-left transition ${
                            checked
                              ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                              : locked
                                ? 'border-obsidian-800 bg-obsidian-950/40 text-slate-500 opacity-45 cursor-not-allowed'
                                : 'border-obsidian-700 bg-obsidian-900/90 text-slate-300 hover:border-purple-500/40'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="font-bold">
                              {sp.name}{' '}
                              <span className="rounded bg-obsidian-950 px-1 text-[10px] text-purple-300">
                                {sp.level}环
                              </span>
                            </span>
                            {sp.concentration && <Flame className="h-3 w-3 text-amber-400" />}
                          </div>
                          <RichTooltip
                            title={sp.name}
                            meta={`${sp.level === 0 ? '戏法' : `${sp.level} 环`}${sp.range ? ` · ${sp.range}` : ''}${sp.concentration ? ' · 专注' : ''}`}
                            content={sp.summary}
                          >
                            <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">{sp.summary}</p>
                          </RichTooltip>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bard Magical Secrets (Cross-Class 2 Spells!) */}
          {levelInfo.magicalSecretsCount > 0 && magicalSecretCandidates.length > 0 && (
            <div className="rounded-xl border border-gold-500/40 bg-gold-500/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-gold-200">
                  ✨ 魔法秘密（跨职业任选 {levelInfo.magicalSecretsCount} 道法术，最高 {spellProg.maxSpellLevel} 环）
                </span>
                <span className="font-mono text-gold-300">
                  {pickedMagicalSecrets.length} / {levelInfo.magicalSecretsCount}
                </span>
              </div>
              <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                {magicalSecretCandidates.map((sp) => {
                  const active = pickedMagicalSecrets.includes(sp.id);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        toggleMultiPick(
                          sp.id,
                          pickedMagicalSecrets,
                          setPickedMagicalSecrets,
                          levelInfo.magicalSecretsCount
                        )
                      }
                      className={`rounded-lg border p-2 text-left transition ${
                        active
                          ? 'border-gold-400 bg-gold-500/20 text-gold-100'
                          : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>{sp.name}</span>
                        <span className="text-[10px] text-gold-300">{sp.level === 0 ? '戏法' : `${sp.level}环`}</span>
                      </div>
                      <RichTooltip
                        title={sp.name}
                        meta={`${sp.level === 0 ? '戏法' : `${sp.level} 环`}${sp.range ? ` · ${sp.range}` : ''}`}
                        content={sp.summary}
                      >
                        <p className="line-clamp-1 text-[10px] text-slate-400">{sp.summary}</p>
                      </RichTooltip>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Warlock Mystic Arcanum (Lv.11/13/15/17 -> 6/7/8/9th Spell) */}
          {levelInfo.mysticArcanumLevel && arcanumCandidates.length > 0 && (
            <div className="rounded-xl border border-purple-500/50 bg-purple-950/30 p-3.5 space-y-2">
              <div className="font-bold text-purple-200">
                🔮 秘法奥义（选择 1 道 {levelInfo.mysticArcanumLevel} 环法术，每长休免费施放 1 次）
              </div>
              <div className="grid grid-cols-2 gap-2">
                {arcanumCandidates.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setPickedArcanumId(sp.id)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      pickedArcanumId === sp.id
                        ? 'border-purple-400 bg-purple-500/25 text-purple-100'
                        : 'border-obsidian-700 bg-obsidian-950/80 text-slate-300'
                    }`}
                  >
                    <div className="font-bold">{sp.name}</div>
                    <p className="mt-0.5 text-[10px] text-slate-400">{sp.summary}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Known-Caster Optional 1-for-1 Spell Swap */}
          {levelInfo.canSwapSpell && swappableExistingSpells.length > 0 && (
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-3 space-y-2">
              <div className="font-bold text-slate-200">可选：替换 1 道旧法术</div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={swapOutSpellId}
                  onChange={(e) => {
                    setSwapOutSpellId(e.target.value);
                    setSwapInSpellId('');
                  }}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-200"
                >
                  <option value="">不替换旧法术</option>
                  {swappableExistingSpells.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      遗忘：{sp.name} ({sp.level}环)
                    </option>
                  ))}
                </select>
                <select
                  value={swapInSpellId}
                  disabled={!swapOutSpellId}
                  onChange={(e) => setSwapInSpellId(e.target.value)}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-200 disabled:opacity-40"
                >
                  <option value="">选择替换为的新法术…</option>
                  {swapInCandidates.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      习得：{sp.name} ({sp.level}环)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Final Step: HP Gain Choice */}
          <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-3.5 space-y-2">
            {missingRequired.length > 0 && (
              <div className="rounded-lg border border-rose-500/50 bg-crimson-950/50 px-3 py-1.5 text-[11px] font-semibold text-rose-200">
                请先完成必选项：{missingRequired.join('、')}
              </div>
            )}
            <div className="font-bold text-slate-200">
              选择生命值成长方式并完成升级（生命骰 d{character.hitDie}，体质修正 {formatSigned(conMod)}
              {retroactiveConHp > 0 ? `，体质提升追溯 +${retroactiveConHp} HP` : ''}
              {toughBonus > 0 ? `，健壮专长 +${toughBonus} HP` : ''}）：
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={missingRequired.length > 0}
                onClick={() => applyLevelUp(avgGain, '取平均值')}
                className="flex flex-col items-center rounded-xl border border-emerald-500/50 bg-emerald-500/15 p-3 text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="font-bold">取平均值并完成升级</span>
                <span className="mt-1 font-mono text-lg font-extrabold text-emerald-300">
                  +{avgGain} HP
                </span>
              </button>

              <button
                type="button"
                disabled={rolling || missingRequired.length > 0}
                onClick={handleRollHitDie}
                className="flex flex-col items-center rounded-xl border border-gold-500/50 bg-gold-500/15 p-3 text-gold-200 transition hover:bg-gold-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="flex items-center gap-1 font-bold">
                  <Dices className="h-3.5 w-3.5" />
                  掷生命骰并完成升级
                </span>
                <span className="mt-1 font-mono text-lg font-extrabold text-gold-300">
                  1d{character.hitDie}{formatSigned(conMod)}
                  {retroactiveConHp + toughBonus + draconicBonus > 0
                    ? `+${retroactiveConHp + toughBonus + draconicBonus}`
                    : ''}
                </span>
              </button>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export const ShortRestModal: React.FC<{
  open: boolean;
  onClose: () => void;
  character: CharacterSheet;
}> = ({ open, onClose, character }) => {
  const { updateCharacter, rollDice, pushToast } = useVttStore();
  const [totalHealed, setTotalHealed] = useState(0);
  const [diceSpent, setDiceSpent] = useState(0);
  const [songOfRestUsed, setSongOfRestUsed] = useState(false);
  const [partyBardSong, setPartyBardSong] = useState(false);
  const [recoveryPicks, setRecoveryPicks] = useState<Partial<Record<SpellLevel, number>>>({});

  if (!open) return null;

  const conMod = calcAbilityMod(character.abilities.con);
  const shortRestResources = character.resources.filter((r) => r.resetOn === 'short');
  const ownSongDie = getBardSongOfRestDie5e(character);
  const effectiveSongDie = ownSongDie > 0 ? ownSongDie : partyBardSong ? 6 : 0;

  // V25: Wizard Arcane Recovery & Land Druid Natural Recovery (1/long rest, budget = ceil(level/2), max 5th-level slots)
  const isArcaneRecoveryEligible =
    character.className.includes('法师') ||
    (character.className.includes('德鲁伊') && (character.subclass || '').includes('大地'));
  const recoveryBudget = Math.max(1, Math.ceil(character.level / 2));
  const recoveryName = character.className.includes('法师') ? '奥术复苏' : '自然复苏';
  const recoveryUsedBudget = ([1, 2, 3, 4, 5] as SpellLevel[]).reduce(
    (sum, lvl) => sum + lvl * (recoveryPicks[lvl] || 0),
    0
  );
  const expendableRecoveryLevels = ([1, 2, 3, 4, 5] as SpellLevel[]).filter(
    (lvl) => (character.spellSlots[lvl]?.used || 0) > 0
  );

  const handleSpendHitDie = async () => {
    if (character.hitDice.current <= 0) {
      pushToast('已无剩余生命骰可用', 'warn');
      return;
    }
    const addSong = effectiveSongDie > 0 && !songOfRestUsed;
    const expr = `1d${character.hitDie}${formatSigned(conMod)}${addSong ? `+1d${effectiveSongDie}` : ''}`;
    const entry = await rollDice({
      expression: expr,
      label: `短休消耗生命骰回血${addSong ? ` + 休憩曲(1d${effectiveSongDie})` : ''}`,
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
    });
    if (!entry?.roll) return;
    if (addSong) setSongOfRestUsed(true);
    const heal = Math.max(1, entry.roll.total);
    updateCharacter((prev) => {
      const nextHp = Math.min(prev.hp.max, prev.hp.current + heal);
      const wokeUp = prev.hp.current === 0 && nextHp > 0;
      return {
        ...prev,
        hp: {
          ...prev.hp,
          current: nextHp,
        },
        hitDice: {
          ...prev.hitDice,
          current: Math.max(0, prev.hitDice.current - 1),
        },
        ...(wokeUp
          ? {
              conditions: (prev.conditions || []).filter((c) => c !== '昏迷'),
              deathSaves: { successes: 0, failures: 0, stable: false },
            }
          : {}),
      };
    });
    setTotalHealed((h) => h + heal);
    setDiceSpent((d) => d + 1);
  };

  const handleCompleteShortRest = () => {
    const recoveredNotes: string[] = [];
    updateCharacter((prev) => {
      const nextSlots = { ...prev.spellSlots };
      let usedRecovery = false;
      if (isArcaneRecoveryEligible && !prev.arcaneRecoveryUsed && recoveryUsedBudget > 0) {
        usedRecovery = true;
        for (const lvl of [1, 2, 3, 4, 5] as SpellLevel[]) {
          const cnt = recoveryPicks[lvl] || 0;
          if (cnt > 0 && nextSlots[lvl]) {
            nextSlots[lvl] = {
              ...nextSlots[lvl],
              used: Math.max(0, nextSlots[lvl].used - cnt),
            };
            recoveredNotes.push(`${lvl}环×${cnt}`);
          }
        }
      }
      return {
        ...prev,
        spellSlots: nextSlots,
        arcaneRecoveryUsed: prev.arcaneRecoveryUsed || usedRecovery,
        pactSlots: { ...prev.pactSlots, used: 0 },
        resources: prev.resources.map((r) =>
          r.resetOn === 'short'
            ? { ...r, current: r.max }
            : usedRecovery && r.effectKind === 'arcaneRecovery'
              ? { ...r, current: 0 }
              : r
        ),
      };
    });
    getSocket().emit('log:system-note', {
      title: '短休完成',
      content: `${character.name} 完成了一次短休（消耗 ${diceSpent} 枚生命骰，共恢复 ${totalHealed} HP）${
        recoveredNotes.length > 0 ? `，发动【${recoveryName}】恢复法术位：${recoveredNotes.join('、')}` : ''
      }，并恢复了所有短休职业资源与契约法术位。`,
    });
    pushToast('短休完成，短休资源已恢复！', 'gold');
    setTotalHealed(0);
    setDiceSpent(0);
    setSongOfRestUsed(false);
    setRecoveryPicks({});
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="fantasy-panel max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-gold-500/30 pb-3">
          <div className="flex items-center gap-2 text-amber-300">
            <Coffee className="h-5 w-5" />
            <h3 className="font-fantasy text-base font-bold">短休（Short Rest · 1 小时）</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div className="flex items-center justify-between rounded-xl border border-obsidian-700 bg-obsidian-950 p-3">
            <div>
              <div className="text-slate-400">当前生命值</div>
              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-base font-bold text-emerald-300">
                <Heart className="h-4 w-4 text-rose-400" />
                {character.hp.current} / {character.hp.max}
              </div>
            </div>
            <div className="text-right">
              <div className="text-slate-400">剩余生命骰</div>
              <div className="mt-0.5 font-mono text-base font-bold text-gold-300">
                {character.hitDice.current} / {character.hitDice.max} (d{character.hitDie})
              </div>
            </div>
          </div>

          {/* Bard Song of Rest Toggle */}
          {ownSongDie > 0 ? (
            <div className="rounded-lg border border-purple-500/40 bg-purple-950/30 px-2.5 py-1.5 text-[11px] text-purple-200">
              🎵 吟游诗人【休憩曲】：本次短休首次耗生命骰回血自动额外 +{`1d${ownSongDie}`}{songOfRestUsed ? '（已生效）' : ''}
            </div>
          ) : (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-obsidian-700 bg-obsidian-950/60 px-2.5 py-1.5 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={partyBardSong}
                onChange={(e) => setPartyBardSong(e.target.checked)}
              />
              🎵 队内有吟游诗人演奏【休憩曲】（首次耗生命骰额外 +1d6 HP）
            </label>
          )}

          <button
            type="button"
            disabled={character.hitDice.current <= 0 || character.hp.current >= character.hp.max}
            onClick={handleSpendHitDie}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 py-2.5 font-bold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Dices className="h-4 w-4" />
            消耗 1 枚生命骰掷骰回血（1d{character.hitDie}{formatSigned(conMod)}
            {effectiveSongDie > 0 && !songOfRestUsed ? `+1d${effectiveSongDie}` : ''}）
          </button>

          {/* Wizard Arcane Recovery / Land Druid Natural Recovery */}
          {isArcaneRecoveryEligible && (
            <div className="rounded-xl border border-indigo-500/45 bg-indigo-950/25 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-200">
                  ✨ {recoveryName}（每日 1 次 · 最高 5 环）
                </span>
                <span className="font-mono text-[11px] text-indigo-300">
                  {character.arcaneRecoveryUsed
                    ? '今日已用（长休重置）'
                    : `环阶预算：${recoveryUsedBudget} / ${recoveryBudget}`}
                </span>
              </div>
              {!character.arcaneRecoveryUsed && (
                expendableRecoveryLevels.length === 0 ? (
                  <div className="text-[11px] text-slate-400">当前 1–5 环法术位均未消耗</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {expendableRecoveryLevels.map((lvl) => {
                      const used = character.spellSlots[lvl]?.used || 0;
                      const picked = recoveryPicks[lvl] || 0;
                      const canAdd = picked < used && recoveryUsedBudget + lvl <= recoveryBudget;
                      return (
                        <div
                          key={lvl}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-obsidian-950 px-2 py-1 text-[11px]"
                        >
                          <span className="text-indigo-200">{lvl}环(耗{used})</span>
                          <button
                            type="button"
                            disabled={picked <= 0}
                            onClick={() =>
                              setRecoveryPicks((p) => ({ ...p, [lvl]: Math.max(0, (p[lvl] || 0) - 1) }))
                            }
                            className="rounded bg-obsidian-800 px-1.5 font-bold text-slate-300 disabled:opacity-30"
                          >
                            -
                          </button>
                          <span className="w-4 text-center font-mono font-bold text-gold-300">{picked}</span>
                          <button
                            type="button"
                            disabled={!canAdd}
                            onClick={() =>
                              setRecoveryPicks((p) => ({ ...p, [lvl]: (p[lvl] || 0) + 1 }))
                            }
                            className="rounded bg-indigo-500/35 px-1.5 font-bold text-indigo-100 disabled:opacity-30"
                          >
                            +
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>
          )}

          <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-3">
            <div className="mb-1.5 font-semibold text-slate-300">本次短休将恢复以下资源：</div>
            <ul className="space-y-1 text-slate-400">
              {character.pactSlots.max > 0 && (
                <li className="flex items-center gap-1.5 text-purple-300">
                  <Sparkles className="h-3 w-3" />
                  邪术师契约法术位（{character.pactSlots.level} 环 · {character.pactSlots.max} 格）
                </li>
              )}
              {shortRestResources.map((r) => (
                <li key={r.id} className="flex items-center justify-between text-gold-200">
                  <span>• {r.name}</span>
                  <span className="font-mono">
                    {r.current} → {r.max}
                  </span>
                </li>
              ))}
              {shortRestResources.length === 0 && character.pactSlots.max === 0 && (
                <li className="text-slate-500">当前无标记为“短休恢复”的特殊资源</li>
              )}
            </ul>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-slate-400 hover:text-white"
            >
              关闭
            </button>
            <button
              type="button"
              onClick={handleCompleteShortRest}
              className="rounded-lg bg-gold-500 px-4 py-1.5 font-bold text-obsidian-950 hover:bg-gold-400"
            >
              完成短休并恢复资源
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
