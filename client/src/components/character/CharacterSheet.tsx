import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowUpCircle,
  Coffee,
  Dices,
  Download,
  Flame,
  Heart,
  Moon,
  MoreHorizontal,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ABILITY_LIST,
  buildClassFeatureKit,
  buildSpellSlotsForClassLevel,
  calcAbilityMod,
  calcProficiencyBonus,
  CLASS_SUBCLASSES,
  computeAttackAdvantage5e,
  computeBlessBaneRollModifier5e,
  computeConcentrationDc,
  computeEncumbrancePenalty5e,
  computeEquipmentDerivedStats5e,
  CONDITION_RULES,
  CONDITION_TAGS,
  consolidateCurrency5e,
  convertCurrencyToGp5e,
  doubleDamageDiceExpression,
  evaluateActionRange5e,
  evaluateAbilityCheckModifiers5e,
  applyConChangeRetroactiveHp5e,
  applyLongRest5e,
  calcPassivePerception5e,
  evaluateArmorProficiencyPenalty5e,
  evaluateCustomBuffModifiers5e,
  evaluateDeathSaveRoll5e,
  evaluateSavingThrowModifiers5e,
  evaluateSneakAttack5e,
  extractSingleWeaponDie5e,
  formatSigned,
  getBarbarianRageDamageBonus,
  getBrutalCriticalExtraDice5e,
  getChampionCritThreshold5e,
  getCharacterFeatsAndInvocations5e,
  getCharacterInitBonus5e,
  getCharacterSaveBonus5e,
  getCharacterSkillBonus5e,
  getExhaustionEffects5e,
  getPaladinAuraBonus5e,
  getPreparedSpellRule5e,
  getRacialPassives5e,
  getSpellcastingStats5e,
  hasBarbarianDangerSense5e,
  hasBarbarianFeralInstinct5e,
  hasEvasion5e,
  hasImprovedDivineSmite5e,
  hasJackOfAllTrades5e,
  hasReliableTalent5e,
  INCAPACITATING_CONDITIONS,
  inferAttackRangeFt,
  isAttackMagicalOrSilvered5e,
  isCharacterProficientWithWeapon5e,
  isCombatantDead,
  isCombatantIncapacitated,
  resolveClassIdByName,
  resolveWeaponAttackProfile5e,
  rollDiceExpression,
  sanitizeCharacterSheet5e,
  SKILL_LIST,
  SRD_ALIGNMENTS,
  SRD_ATTACK_PRESETS,
  SRD_BACKGROUNDS,
  SRD_CLASSES,
  SRD_RACES,
  SRD_SPELLS,
  type AbilityKey,
  type CharacterAttack,
  type CharacterSheet,
  type ConditionTag,
  type ProficiencyLevel,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { RichTooltip } from '../common/RichTooltip';
import { downloadJsonFile } from '../../utils/imageCompress';
import { CharacterBuilderModal } from './CharacterBuilderModal';
import { LevelUpModal, ShortRestModal } from './CharacterModals';
import { EquipmentInventoryPanel } from './EquipmentInventoryPanel';

const SPELL_LEVELS: SpellLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function cycleProf(level: ProficiencyLevel): ProficiencyLevel {
  return ((level + 1) % 3) as ProficiencyLevel;
}

function profBadge(level: ProficiencyLevel): { text: string; cls: string } {
  if (level === 2) return { text: '专', cls: 'bg-gold-400 text-obsidian-950 font-extrabold' };
  if (level === 1) return { text: '熟', cls: 'bg-sky-500/30 text-sky-200 border border-sky-400/50' };
  return { text: '○', cls: 'bg-obsidian-900 text-slate-500 border border-obsidian-700' };
}

export const CharacterSheetView: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const {
    role,
    nickname,
    character,
    characterBuilt,
    members,
    clientId,
    houseRules,
    canPlFreeEdit,
    updateCharacter,
    replaceCharacter,
    rollDice,
    inspirationArmed,
    setInspirationArmed,
    bardicInspirationDie,
    bardicInspirationArmed,
    setBardicInspirationArmed,
    setCharacterExhaustion,
    critAttackIds,
    setCritAttack,
    setConcentrationPrompt,
    canAffordMyAction,
    tryConsumeMyAction,
    triggerClassResource,
    canAffordFeatureAction,
    triggerFeatureAction,
    syncClassFeatureKit,
    revertWildShape,
    setWildShapeModalOpen,
    selectedTargetId,
    combat,
    battleMap,
    defaultAdvantage,
    pendingHitAttack,
    setPendingHitAttack,
    isMyPcActiveTurn,
    deathSaveRolledThisTurn,
    setDeathSaveRolledThisTurn,
    sneakAttackUsedThisTurn,
    setUsedLightMainhandAttackThisTurn,
    absorbElementsCharge,
    setAbsorbElementsCharge,
    lastPreLevelUpSnapshot,
    undoLastLevelUp,
    requestConfirm,
    saveStatus,
    lastSavedAt,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      nickname: s.nickname,
      character: s.character,
      characterBuilt: s.characterBuilt,
      members: s.members,
      clientId: s.clientId,
      houseRules: s.houseRules,
      canPlFreeEdit: s.canPlFreeEdit,
      updateCharacter: s.updateCharacter,
      replaceCharacter: s.replaceCharacter,
      rollDice: s.rollDice,
      inspirationArmed: s.inspirationArmed,
      setInspirationArmed: s.setInspirationArmed,
      bardicInspirationDie: s.bardicInspirationDie,
      bardicInspirationArmed: s.bardicInspirationArmed,
      setBardicInspirationArmed: s.setBardicInspirationArmed,
      setCharacterExhaustion: s.setCharacterExhaustion,
      critAttackIds: s.critAttackIds,
      setCritAttack: s.setCritAttack,
      setConcentrationPrompt: s.setConcentrationPrompt,
      canAffordMyAction: s.canAffordMyAction,
      tryConsumeMyAction: s.tryConsumeMyAction,
      triggerClassResource: s.triggerClassResource,
      canAffordFeatureAction: s.canAffordFeatureAction,
      triggerFeatureAction: s.triggerFeatureAction,
      syncClassFeatureKit: s.syncClassFeatureKit,
      revertWildShape: s.revertWildShape,
      setWildShapeModalOpen: s.setWildShapeModalOpen,
      selectedTargetId: s.selectedTargetId,
      combat: s.combat,
      battleMap: s.battleMap,
      defaultAdvantage: s.defaultAdvantage,
      pendingHitAttack: s.pendingHitAttack,
      setPendingHitAttack: s.setPendingHitAttack,
      isMyPcActiveTurn: s.isMyPcActiveTurn,
      deathSaveRolledThisTurn: s.deathSaveRolledThisTurn,
      setDeathSaveRolledThisTurn: s.setDeathSaveRolledThisTurn,
      sneakAttackUsedThisTurn: s.sneakAttackUsedThisTurn,
      setUsedLightMainhandAttackThisTurn: s.setUsedLightMainhandAttackThisTurn,
      absorbElementsCharge: s.absorbElementsCharge,
      setAbsorbElementsCharge: s.setAbsorbElementsCharge,
      lastPreLevelUpSnapshot: s.lastPreLevelUpSnapshot,
      undoLastLevelUp: s.undoLastLevelUp,
      requestConfirm: s.requestConfirm,
      saveStatus: s.saveStatus,
      lastSavedAt: s.lastSavedAt,
      pushToast: s.pushToast,
    }))
  );

  const [builderOpen, setBuilderOpen] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [showAddAttack, setShowAddAttack] = useState(false);
  const [showAddResource, setShowAddResource] = useState(false);
  const [sheetSection, setSheetSection] = useState<'combat' | 'magic' | 'gear' | 'all'>('combat');
  const [sheetMoreOpen, setSheetMoreOpen] = useState(false);
  const [hpInputAmt, setHpInputAmt] = useState('');
  const [conditionPickerOpen, setConditionPickerOpen] = useState(false);
  const [activeCondAction, setActiveCondAction] = useState<{ tag: ConditionTag; dc: number } | null>(
    null
  );

  // New Attack draft
  const [atkName, setAtkName] = useState('');
  const [atkAbility, setAtkAbility] = useState<AbilityKey | 'spell'>('str');
  const [atkDamage, setAtkDamage] = useState('1d8');
  const [atkDmgType, setAtkDmgType] = useState('挥砍');
  const [atkAddMod, setAtkAddMod] = useState(true);

  // New Resource draft
  const [resName, setResName] = useState('');
  const [resMax, setResMax] = useState(1);
  const [resReset, setResReset] = useState<'short' | 'long'>('short');

  const importRef = useRef<HTMLInputElement>(null);
  const sheetMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sheetMoreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sheetMoreRef.current && !sheetMoreRef.current.contains(e.target as Node)) {
        setSheetMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetMoreOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sheetMoreOpen]);

  const spellStats = getSpellcastingStats5e(character);
  const pb = spellStats.proficiencyBonus;
  const initBonus = getCharacterInitBonus5e(character);

  const passivePerception = calcPassivePerception5e(character, {
    advantage: defaultAdvantage === 'advantage',
    disadvantage: defaultAdvantage === 'disadvantage',
  });

  const hasJackOfAllTrades = hasJackOfAllTrades5e(character);
  const paladinAuraBonus = getPaladinAuraBonus5e(character);
  const champCritThreshold = getChampionCritThreshold5e(character);
  const hasReliableTalent = hasReliableTalent5e(character);
  const hasEvasion = hasEvasion5e(character);

  const spellMod = spellStats.spellMod;
  const spellSaveDc = spellStats.spellSaveDc;
  const spellAtkBonus = spellStats.spellAttackBonus;

  // HP adjustment with Concentration Check, 0 HP unconscious/prone, and Death Save auto-handling!
  const adjustHp = (delta: number) => {
    const prevHp = character.hp.current;
    const prevTemp = character.hp.temp;
    let nextHp = prevHp;
    let nextTemp = prevTemp;

    const nextConditions = new Set<string>(character.conditions || []);
    if (character.concentrating) nextConditions.add('专注');
    let nextConcentrating = character.concentrating;

    if (delta < 0) {
      let remainingDamage = Math.abs(delta);
      // V21: Client-side Druid Wild Shape HP Pool guard (mirrors 5e PHB p.67 server rule)
      if (character.wildShapeForm && remainingDamage > 0) {
        const ws = character.wildShapeForm;
        const absorbed = Math.min(ws.hp, remainingDamage);
        const nextWsHp = Math.max(0, ws.hp - absorbed);
        const overflow = remainingDamage - absorbed;
        if (nextWsHp > 0) {
          const nextForm = { ...ws, hp: nextWsHp };
          updateCharacter((prev) => ({ ...prev, wildShapeForm: nextForm }));
          if (nextConcentrating && !myPcCombatant) {
            const dc = computeConcentrationDc(remainingDamage);
            setConcentrationPrompt({
              targetClientId: clientId,
              characterName: character.name,
              damage: remainingDamage,
              dc,
            });
          }
          pushToast(`🐾 【${ws.name}形态】吸收 ${absorbed} 点伤害（野兽 HP ${ws.hp} → ${nextWsHp}/${ws.maxHp}）`, 'info');
          return;
        }
        // Beast HP reached 0 -> Revert to humanoid and carry over ONLY overflow damage!
        const myCmbId = combat.combatants.find(
          (c) => c.type === 'pc' && c.ownerClientId === clientId
        )?.id;
        getSocket().emit('combat:wild-shape', { action: 'revert', combatantId: myCmbId });
        if (overflow <= 0) {
          updateCharacter((prev) => ({ ...prev, wildShapeForm: null }));
          pushToast(`🐾 【${ws.name}形态】HP 归 0，自动恢复人形（无溢出伤害）！`, 'warn');
          return;
        }
        remainingDamage = overflow;
        pushToast(`💥 【${ws.name}形态】HP 归 0 强制恢复人形，溢出 ${overflow} 点伤害转扣本体！`, 'warn');
      }
      if (nextTemp > 0) {
        const absorbed = Math.min(nextTemp, remainingDamage);
        nextTemp -= absorbed;
        remainingDamage -= absorbed;
      }
      nextHp = Math.max(0, nextHp - remainingDamage);

      if (nextHp === 0) {
        // 5e exact rule: 0 HP -> Unconscious + Prone + breaks Concentration immediately
        nextConditions.add('昏迷');
        nextConditions.add('倒地');
        if (nextConcentrating) {
          nextConcentrating = false;
          nextConditions.delete('专注');
          pushToast('HP 归 0 陷入【昏迷】【倒地】，【专注】已自动中断！', 'error');
        }
      } else if (nextConcentrating && Math.abs(delta) > 0 && !myPcCombatant) {
        // 5e Concentration check auto-prompt when out of combat (in combat server sends concentration:prompt)
        const dc = computeConcentrationDc(Math.abs(delta));
        setConcentrationPrompt({
          targetClientId: clientId,
          characterName: character.name,
          damage: Math.abs(delta),
          dc,
        });
      }
    } else {
      nextHp = Math.min(character.hp.max, nextHp + delta);
      if (prevHp === 0 && nextHp > 0) {
        nextConditions.delete('昏迷');
      }
    }

    updateCharacter((prev) => ({
      ...prev,
      wildShapeForm: delta < 0 && prev.wildShapeForm ? null : prev.wildShapeForm,
      hp: { ...prev.hp, current: nextHp, temp: nextTemp },
      concentrating: nextConcentrating,
      concentrationSpell: nextConcentrating ? prev.concentrationSpell : '',
      conditions: Array.from(nextConditions),
      deathSaves:
        nextHp > 0 ? { successes: 0, failures: 0, stable: false } : prev.deathSaves,
    }));
  };

  const toggleCharacterCondition = (tag: ConditionTag) => {
    updateCharacter((prev) => {
      const set = new Set<string>(prev.conditions || []);
      if (prev.concentrating) set.add('专注');
      if (set.has(tag)) {
        set.delete(tag);
      } else {
        set.add(tag);
        if (INCAPACITATING_CONDITIONS.includes(tag)) {
          set.delete('专注');
        }
      }
      const nextConc = set.has('专注');
      return {
        ...prev,
        conditions: Array.from(set),
        concentrating: nextConc,
        concentrationSpell: nextConc ? prev.concentrationSpell : '',
      };
    });
  };

  const handleConditionRecoveryRoll = async (tag: ConditionTag, dc: number) => {
    const rule = CONDITION_RULES[tag];
    const rec = rule?.recoveryCheck;
    if (!rec || rec.kind === 'instant') {
      toggleCharacterCondition(tag);
      setActiveCondAction(null);
      pushToast(`已解除【${tag}】状态`, 'gold');
      return;
    }

    let bonus = 0;
    let reliableMinRoll: number | undefined;
    if (rec.kind === 'save' && rec.ability) {
      bonus = getCharacterSaveBonus5e(character, rec.ability).bonus;
    } else if (rec.kind === 'skill' && rec.skill) {
      bonus = getCharacterSkillBonus5e(character, rec.skill).bonus;
      if ((character.skills[rec.skill] || 0) >= 1 && hasReliableTalent) {
        reliableMinRoll = 10;
      }
    }

    const warCasterAdv =
      tag === '专注' && getCharacterFeatsAndInvocations5e(character).warCaster;
    await rollDice({
      expression: `1d20${formatSigned(bonus)}`,
      label: `${rec.label} (DC ${dc})${warCasterAdv ? ' [战地施法者优势]' : ''}`,
      advantage: warCasterAdv ? 'advantage' : undefined,
      senderOverride: character.name,
      meta: {
        dcTarget: dc,
        targetClientId: clientId,
        isConcentrationSave: tag === '专注',
        onSuccessRemoveCondition: tag === '专注' ? undefined : tag,
        reliableMinRoll,
      },
    });
    setActiveCondAction(null);
  };

  // Death Save Roll (5e PHB p.197 exact rules: natural 1 = 2 fails, natural 20 = restore 1 HP, total >=10 = 1 success, <10 = 1 fail; Paladin Aura & Bless/Bane apply!)
  const handleRollDeathSave = async () => {
    if (character.deathSaves.failures >= 3) {
      pushToast('☠️ 角色已累计 3 次死亡豁免失败（阵亡），无法继续投掷死亡豁免', 'error');
      return;
    }
    if (character.deathSaves.stable) {
      pushToast('🩹 伤势已稳定，无需继续投掷死亡豁免（等待治疗或休整苏醒）', 'info');
      return;
    }
    if (combat.activeTurnIndex >= 0 && !isMyPcActiveTurn()) {
      pushToast('⏳ 死亡豁免仅能在你的回合开始时投掷！', 'warn');
      return;
    }
    if (combat.activeTurnIndex >= 0 && deathSaveRolledThisTurn) {
      pushToast('本回合已投掷过死亡豁免，请等待下一回合', 'warn');
      return;
    }
    if (combat.activeTurnIndex >= 0) {
      setDeathSaveRolledThisTurn(true);
    }

    const auraBonus = getPaladinAuraBonus5e(character);
    const bb = computeBlessBaneRollModifier5e(character.conditions);
    const customBuffMod = evaluateCustomBuffModifiers5e(character.customBuffs);
    const exh = getExhaustionEffects5e(character.exhaustion);
    const hasAdv = customBuffMod.saveAdvantage === 'advantage';
    const hasDis = exh.attackSaveDisadv || customBuffMod.saveAdvantage === 'disadvantage';
    const deathSaveAdv = hasAdv && !hasDis ? 'advantage' : hasDis && !hasAdv ? 'disadvantage' : 'normal';
    const expr = `1d20${auraBonus > 0 ? `+${auraBonus}` : ''}${bb.exprSuffix}${customBuffMod.saveExprSuffix}`;
    const labelParts = ['死亡豁免检定'];
    if (auraBonus > 0) labelParts.push(`守护灵光+${auraBonus}`);
    if (bb.label) labelParts.push(bb.label);
    customBuffMod.saveLabels.forEach((l) => labelParts.push(l));
    if (exh.attackSaveDisadv) labelParts.push('力竭 3+ 级劣势');

    const entry = await rollDice({
      expression: expr,
      label: labelParts.join(' · '),
      advantage: deathSaveAdv,
      senderOverride: character.name,
      consumeInspiration: false,
    });
    if (!entry?.roll) return;
    const d20Term = entry.roll.terms.find((t) => t.sides === 20);
    const nat = d20Term?.kept?.[0] ?? (entry.roll.isCritSuccess ? 20 : entry.roll.isCritFail ? 1 : entry.roll.total);
    const total = entry.roll.total;

    const dsEval = evaluateDeathSaveRoll5e(character.deathSaves, nat, {
      totalRoll: total,
      threeSuccessHealHouseRule: houseRules.deathSaveThreeSuccessHeal,
    });

    if (dsEval.hpRestored > 0) {
      updateCharacter((prev) => {
        const nextConds = (prev.conditions || []).filter((c) => c !== '昏迷');
        if (!nextConds.includes('倒地')) nextConds.push('倒地');
        return {
          ...prev,
          hp: { ...prev.hp, current: dsEval.hpRestored },
          conditions: nextConds,
          deathSaves: dsEval.deathSaves,
        };
      });
      getSocket().emit('combat:death-save-wake', {
        combatantId: myPcCombatant?.id,
        reason:
          nat === 20
            ? '死亡豁免掷出自然 20，奇迹恢复 1 HP 并苏醒'
            : '累计 3 次死亡豁免成功（房规）恢复 1 HP 并苏醒',
      });
      pushToast(
        nat === 20
          ? '🌟 NAT 20 奇迹生还！恢复 1 点生命值并苏醒（可消耗半速起身）！'
          : '✨ 累计 3 次成功（房规生效）！恢复 1 HP 并恢复意识！',
        'gold'
      );
    } else if (!dsEval.noRollNeeded) {
      const nextDs = dsEval.deathSaves;
      updateCharacter((prev) => ({
        ...prev,
        deathSaves: nextDs,
      }));
      getSocket().emit('combat:record-death-save', {
        combatantId: myPcCombatant?.id,
        deathSaves: nextDs,
        naturalRoll: nat,
        outcome: dsEval.outcome === 'none' ? undefined : dsEval.outcome,
      });
      if (dsEval.outcome === 'dead') {
        pushToast(
          nat === 1
            ? '☠️ NAT 1 大失败！累计 3 次失败，角色阵亡……'
            : '☠️ 累计 3 次死亡豁免失败，角色阵亡……',
          'error'
        );
      } else if (dsEval.outcome === 'crit_fail') {
        pushToast('💀 NAT 1 大失败！记入 2 次死亡豁免失败！', 'error');
      } else if (dsEval.outcome === 'stable') {
        pushToast('🩹 累计 3 次成功，伤势已稳定（5e 标准规则维持 0 HP 昏迷）！', 'gold');
      } else if (dsEval.outcome === 'success') {
        pushToast(`✅ 死亡豁免成功 (${total} ≥ 10 · ${nextDs.successes}/3)！`, 'gold');
      } else {
        pushToast(`❌ 死亡豁免失败 (${total} < 10 · ${nextDs.failures}/3)`, 'error');
      }
    }
  };

  // Long Rest (5e exact rules)
  const handleLongRest = () => {
    if (combat.activeTurnIndex >= 0 && !freeEditAllowed) {
      pushToast('⚔️ 战斗进行中无法执行长休！', 'error');
      return;
    }
    if ((character.hp.current <= 0 || character.deathSaves.failures >= 3) && !freeEditAllowed) {
      pushToast('☠️ 角色处于 0 HP 昏迷或阵亡状态（至少需要 1 HP 才能受益于长休，请先接受治疗或回生术）！', 'error');
      return;
    }
    // PHB p.186 + p.7: Recover HALF of max Hit Dice rounded DOWN (minimum 1)
    const recoverDice = Math.max(1, Math.floor(character.hitDice.max / 2));
    const nextHitDice = Math.min(character.hitDice.max, character.hitDice.current + recoverDice);
    const clk = useVttStore.getState().gameClock;
    if (
      !freeEditAllowed &&
      clk?.lastLongRestMinute !== undefined &&
      clk.totalMinutes - clk.lastLongRestMinute < 24 * 60
    ) {
      const remHrs = Math.ceil((24 * 60 - (clk.totalMinutes - clk.lastLongRestMinute)) / 60);
      pushToast(`⏳ 距离上次长休不足 24 小时（还需约 ${remHrs} 小时）；若 DM 允许推进时间请告知 DM`, 'warn');
    }

    if (character.wildShapeForm) {
      const myCmbId = combat.combatants.find(
        (c) => c.type === 'pc' && c.ownerClientId === clientId
      )?.id;
      getSocket().emit('combat:wild-shape', { action: 'revert', combatantId: myCmbId });
    }

    updateCharacter((prev) => {
      const rested = applyLongRest5e(prev).nextCharacter;
      const nextInventory = (prev.inventory || []).map((item) => {
        if (!item.charges) return item;
        let recovered = item.charges.max - item.charges.current;
        if (item.charges.rechargeExpr && recovered > 0) {
          try {
            recovered = Math.max(1, rollDiceExpression(item.charges.rechargeExpr).total);
          } catch {
            recovered = item.charges.max;
          }
        }
        return {
          ...item,
          charges: {
            ...item.charges,
            current: Math.min(item.charges.max, item.charges.current + Math.max(0, recovered)),
          },
        };
      });
      return {
        ...rested,
        inventory: nextInventory,
      };
    });

    getSocket().emit('log:system-note', {
      title: '长休完成',
      content: `${character.name} 完成了一次长休：HP 回满、临时 HP 清空、全部法术位与资源恢复，生命骰恢复至 ${nextHitDice}/${character.hitDice.max}。`,
    });
    pushToast(`长休完成！HP 与法术位已回满，恢复 ${recoverDice} 枚生命骰。`, 'gold');
  };

  // Attack Hit & Crit-Double-Damage Helpers
  const freeEditAllowed = canPlFreeEdit();
  const myMember = members.find((m) => m.clientId === clientId);
  const myLevelUpQuota = myMember?.levelUpQuota || 0;
  const canLevelUp = freeEditAllowed || myLevelUpQuota > 0;
  const racialPassives = getRacialPassives5e(character.race);

  const getAttackBonus = (atk: CharacterAttack): number => {
    return resolveWeaponAttackProfile5e(character, atk).effectiveAttackBonus;
  };

  const getDamageFormula = (atk: CharacterAttack, isCrit: boolean): string => {
    const profile = resolveWeaponAttackProfile5e(character, atk);
    let baseDice = isCrit
      ? doubleDamageDiceExpression(profile.effectiveDamageDiceExpr)
      : profile.effectiveDamageDiceExpr;
    if (isCrit && atk.attackType === 'melee') {
      const extraDie = extractSingleWeaponDie5e(profile.effectiveDamageDiceExpr);
      if (extraDie) {
        const extraCount =
          (racialPassives.savageAttacks ? 1 : 0) + getBrutalCriticalExtraDice5e(character);
        for (let k = 0; k < extraCount; k++) {
          baseDice = `${baseDice}+${extraDie}`;
        }
      }
    }
    let totalMod = profile.effectiveDamageBonus;
    if (
      (character.conditions || []).includes('狂暴') &&
      atk.attackType === 'melee' &&
      profile.effectiveAbility === 'str'
    ) {
      totalMod += getBarbarianRageDamageBonus(character.level);
    }
    return totalMod === 0 ? baseDice : `${baseDice}${formatSigned(totalMod)}`;
  };

  const myPcCombatant =
    combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId) ||
    combat.combatants.find((c) => c.type === 'pc' && c.name === character.name);
  const primaryTarget = selectedTargetId
    ? combat.combatants.find((c) => c.id === selectedTargetId)
    : undefined;

  const handleRollAttackHit = async (atk: CharacterAttack) => {
    const incap = isCombatantIncapacitated(character.conditions || [], character.hp.current);
    if (incap.incapacitated) {
      pushToast(`🚫 ${incap.reason}，无法发动攻击！`, 'error');
      return;
    }
    if (primaryTarget && primaryTarget.type === 'monster' && isCombatantDead(primaryTarget)) {
      pushToast(`💀 目标【${primaryTarget.name}】已阵亡，无法继续攻击！`, 'error');
      return;
    }
    const profile = resolveWeaponAttackProfile5e(character, atk);
    const rangeCheck = primaryTarget
      ? evaluateActionRange5e({
          attacker: myPcCombatant,
          target: primaryTarget,
          battleMap,
          combatants: combat.combatants,
          range: inferAttackRangeFt(atk),
          isAttackRoll: true,
        })
      : { status: 'no_tokens' as const };
    if (rangeCheck.status === 'out_of_range') {
      pushToast(`🚫 超出射程/触及：${rangeCheck.reason}`, 'error');
      return;
    }

    const isWeapon = atk.attackType === 'melee' || atk.attackType === 'ranged';
    if (!tryConsumeMyAction(atk.actionCost || 'action', { isWeaponAttack: isWeapon })) {
      return;
    }
    if (isWeapon && atk.attackType === 'melee' && profile.properties.includes('light')) {
      setUsedLightMainhandAttackThisTurn(true);
    }
    const exh = getExhaustionEffects5e(character.exhaustion);
    const extraDisadvReasons: string[] = [];
    if (rangeCheck.status === 'disadvantage') {
      if (!(profile.ignoreLongRangeDisadv && rangeCheck.reason?.includes('远射程'))) {
        extraDisadvReasons.push(rangeCheck.reason || '射程劣势');
      }
    }
    if (profile.heavySmallDisadvantage) extraDisadvReasons.push('小型体型使用重型武器劣势');
    if (exh.attackSaveDisadv) extraDisadvReasons.push('力竭 3+ 级攻击劣势');
    if (myPcCombatant?.nextAttackDisadvantage) extraDisadvReasons.push('恶言相加：下次攻击劣势');

    const condEval = computeAttackAdvantage5e({
      attackerConditions: character.conditions,
      targetConditions: primaryTarget?.conditions,
      attackerSensesText: character.featuresAndNotes,
      targetSensesText: primaryTarget?.statBlock?.senses,
      isMelee: atk.attackType === 'melee',
      distanceFt: rangeCheck.distanceFt,
      rangeDisadvantageReason: extraDisadvReasons.length > 0 ? extraDisadvReasons.join(' + ') : undefined,
      userOverride: defaultAdvantage !== 'normal' ? defaultAdvantage : undefined,
    });
    const bonus = profile.effectiveAttackBonus;
    const atkBb = computeBlessBaneRollModifier5e(character.conditions);
    const atkBuff = evaluateCustomBuffModifiers5e(character.customBuffs);
    const atkLabels = [
      atkBb.label || '',
      ...atkBuff.attackLabels,
      profile.ignoreCover ? '无视掩体' : '',
    ].filter(Boolean);
    const atkAdvMode =
      condEval.mode !== 'normal' ? condEval.mode : atkBuff.attackAdvantage || 'normal';
    const entry = await rollDice({
      expression: `1d20${formatSigned(bonus)}${atkBb.exprSuffix}${atkBuff.attackExprSuffix}`,
      label: `${atk.name} · 命中检定${atkLabels.length ? ` (${atkLabels.join(' / ')})` : ''}`,
      advantage: atkAdvMode,
      senderOverride: character.name,
      meta: {
        isAttack: true,
        attackId: atk.id,
        attackerCombatantId: myPcCombatant?.id,
        attackIsMelee: atk.attackType === 'melee',
        attackIsRanged: atk.attackType === 'ranged',
        isSpellCast: atk.attackType === 'spell',
        ignoreCover: profile.ignoreCover || undefined,
        targetCombatantId: selectedTargetId || undefined,
        attackAutoCrit: condEval.autoCritOnHit,
        critThreshold: isWeapon ? champCritThreshold : undefined,
        rangeNote: extraDisadvReasons.length > 0 ? extraDisadvReasons.join(' · ') : undefined,
        conditionAdvNote: condEval.summary || undefined,
      },
    });
    if (entry?.roll) {
      const outcome: 'hit' | 'miss' | 'untargeted' = !selectedTargetId
        ? 'untargeted'
        : entry.meta?.attackHit
          ? 'hit'
          : 'miss';
      const isCrit = Boolean(entry.roll.isCritSuccess);
      setCritAttack(atk.id, outcome !== 'miss' && (isCrit || condEval.autoCritOnHit));
      const sneakEval =
        outcome !== 'miss'
          ? evaluateSneakAttack5e({
              character,
              attack: atk,
              attackAdvMode: condEval.mode,
              alreadyUsedThisTurn: sneakAttackUsedThisTurn,
              attacker: myPcCombatant,
              target: primaryTarget,
              battleMap,
              combatants: combat.combatants,
            })
          : { eligible: false, diceCount: 1, diceExpr: '1d6' };
      setPendingHitAttack({
        id: `ph-${Date.now()}`,
        actorKind: 'pc',
        actorId: myPcCombatant?.id,
        actorName: character.name,
        attackId: atk.id,
        attackName: atk.name,
        targetId: selectedTargetId || undefined,
        targetName: primaryTarget?.name,
        outcome,
        rollTotal: entry.roll.total,
        attackBonus: bonus,
        isCrit,
        isAutoCrit: outcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: getDamageFormula(atk, false),
        damageType: atk.damageType,
        isWeaponAttack: isWeapon,
        isMelee: atk.attackType === 'melee',
        gwfEligible: profile.gwfEligible,
        riderLabel: sneakEval.eligible ? '偷袭' : undefined,
        riderExtraDice: sneakEval.eligible ? sneakEval.diceExpr : undefined,
      });
      if (outcome === 'miss') {
        pushToast(`❌ ${atk.name} 未穿透目标 AC，伤害已锁定`, 'info');
      } else if (isCrit || condEval.autoCritOnHit) {
        pushToast(
          sneakEval.eligible
            ? `🔥 ${atk.name} 重击命中！已自动挂载【偷袭 +${sneakEval.diceExpr}】（重击翻倍）！`
            : `🔥 ${atk.name} 重击命中！伤害骰自动翻倍！`,
          'gold'
        );
      } else if (sneakEval.eligible) {
        pushToast(`🗡️ 偷袭自动生效 (+${sneakEval.diceExpr} · ${sneakEval.reason})！`, 'gold');
      }
    }
  };

  const handleRollAttackDamage = async (atk: CharacterAttack) => {
    const matchedPending =
      pendingHitAttack?.attackId === atk.id && pendingHitAttack.outcome !== 'miss'
        ? pendingHitAttack
        : null;
    const isCrit = Boolean(
      critAttackIds[atk.id] || matchedPending?.isCrit || matchedPending?.isAutoCrit
    );
    const profile = resolveWeaponAttackProfile5e(character, atk);
    let expr = getDamageFormula(atk, isCrit);
    const riderExpr = matchedPending?.riderExtraDice
      ? isCrit
        ? doubleDamageDiceExpression(matchedPending.riderExtraDice)
        : matchedPending.riderExtraDice
      : '';
    if (riderExpr) {
      expr = `${expr}+${riderExpr}`;
    }

    await rollDice({
      expression: expr,
      label: `${atk.name}${matchedPending?.riderLabel ? ` + ${matchedPending.riderLabel}` : ''} · ${isCrit ? '重击' : ''}${atk.damageType}伤害`,
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
      meta: {
        isCritDamage: isCrit,
        attackerCombatantId: myPcCombatant?.id,
        attackIsMelee: atk.attackType === 'melee',
        attackIsRanged: atk.attackType === 'ranged',
        gwfReroll12: profile.gwfEligible || undefined,
        isMagicalOrSilvered:
          isAttackMagicalOrSilvered5e(atk.name, atk.damageType, character) || undefined,
        targetCombatantId: selectedTargetId || undefined,
        applyEffect: selectedTargetId ? 'damage' : undefined,
        damageType: atk.damageType,
      },
    });

    if (matchedPending?.riderLabel?.includes('偷袭')) {
      useVttStore.getState().setSneakAttackUsedThisTurn(true);
    }

    // Roll typed riders (Divine Smite / Hex) separately with their own damageType!
    if (matchedPending?.typedRiders?.length) {
      for (const tr of matchedPending.typedRiders) {
        const trExpr = isCrit ? doubleDamageDiceExpression(tr.diceExpr) : tr.diceExpr;
        await rollDice({
          expression: trExpr,
          label: `${atk.name} · ${tr.label} · ${isCrit ? '重击' : ''}${tr.damageType}伤害`,
          advantage: 'normal',
          senderOverride: character.name,
          consumeInspiration: false,
          meta: {
            isCritDamage: isCrit,
            attackerCombatantId: myPcCombatant?.id,
            targetCombatantId: selectedTargetId || undefined,
            applyEffect: selectedTargetId ? 'damage' : undefined,
            damageType: tr.damageType,
            isMagicalOrSilvered: true,
          },
        });
      }
    }

    // Roll Absorb Elements separately with its own elemental damageType!
    const useAbsorb = Boolean(absorbElementsCharge && atk.attackType === 'melee');
    if (useAbsorb && absorbElementsCharge) {
      const bonusDice = isCrit
        ? doubleDamageDiceExpression(absorbElementsCharge.extraDice)
        : absorbElementsCharge.extraDice;
      await rollDice({
        expression: bonusDice,
        label: `吸收元素附魔 · ${isCrit ? '重击' : ''}${absorbElementsCharge.damageType}伤害`,
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
        meta: {
          isCritDamage: isCrit,
          attackerCombatantId: myPcCombatant?.id,
          targetCombatantId: selectedTargetId || undefined,
          applyEffect: selectedTargetId ? 'damage' : undefined,
          damageType: absorbElementsCharge.damageType,
          isMagicalOrSilvered: true,
        },
      });
      setAbsorbElementsCharge(null);
    }

    // Paladin Lv.11 Improved Divine Smite (+1d8 Radiant on every melee weapon hit)
    if (atk.attackType === 'melee' && hasImprovedDivineSmite5e(character)) {
      await rollDice({
        expression: isCrit ? '2d8' : '1d8',
        label: `精通至圣斩 · ${isCrit ? '重击' : ''}光耀伤害`,
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
        meta: {
          isCritDamage: isCrit,
          attackerCombatantId: myPcCombatant?.id,
          targetCombatantId: selectedTargetId || undefined,
          applyEffect: selectedTargetId ? 'damage' : undefined,
          damageType: '光耀',
          isMagicalOrSilvered: true,
        },
      });
    }

    if (isCrit) {
      setCritAttack(atk.id, false);
    }
    if (pendingHitAttack?.attackId === atk.id) {
      setPendingHitAttack(null);
    }
  };

  const handleAddAttack = (e: React.FormEvent) => {
    e.preventDefault();
    if (!atkName.trim() || !atkDamage.trim()) return;
    const nextAtk: CharacterAttack = {
      id: `atk-${Date.now()}`,
      name: atkName.trim(),
      attackType: atkAbility === 'spell' ? 'spell' : 'melee',
      ability: atkAbility,
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: atkDamage.trim(),
      addAbilityToDamage: atkAbility !== 'spell' && atkAddMod,
      damageType: atkDmgType.trim() || '挥砍',
    };
    updateCharacter((prev) => ({ ...prev, attacks: [...prev.attacks, nextAtk] }));
    setAtkName('');
    setShowAddAttack(false);
  };

  const handleAddResource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resName.trim()) return;
    updateCharacter((prev) => ({
      ...prev,
      resources: [
        ...prev.resources,
        {
          id: `res-${Date.now()}`,
          name: resName.trim(),
          current: Math.max(1, resMax),
          max: Math.max(1, resMax),
          resetOn: resReset,
        },
      ],
    }));
    setResName('');
    setShowAddResource(false);
  };

  const handleImportSheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (character.createdLocked && !freeEditAllowed) {
      pushToast('🔒 角色已建卡锁定，须由 DM 开放自由编辑权限后方可覆盖导入 JSON！', 'error');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!parsed || typeof parsed !== 'object') throw new Error('无效 JSON 对象');
      const rawObj = parsed as Partial<CharacterSheet>;
      if (!rawObj.abilities && !rawObj.hp && !rawObj.name) {
        throw new Error('缺少人物卡关键字段');
      }
      const clean = sanitizeCharacterSheet5e(parsed, rawObj.name || '冒险者');
      if (characterBuilt) {
        const ok = await requestConfirm({
          title: '覆盖当前人物卡？',
          message: `确定要用导入的【${clean.name}（Lv.${clean.level} ${clean.className}）】覆盖当前角色【${character.name}】吗？建议先导出当前角色备份。`,
          confirmLabel: '确认覆盖导入',
          tone: 'danger',
        });
        if (!ok) return;
      }
      replaceCharacter(clean);
      pushToast(`已导入人物卡：${clean.name}`, 'gold');
    } catch (err) {
      pushToast(err instanceof Error ? `人物卡 JSON 解析失败：${err.message}` : '人物卡 JSON 解析失败', 'error');
    }
  };

  // Gate new PLs behind the Guided Character Builder (or JSON import) until they create their hero!
  if (role === 'PL' && !characterBuilt) {
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto bg-obsidian-950 p-6 text-xs">
        <div className="fantasy-panel w-full max-w-lg rounded-2xl border border-gold-500/40 bg-obsidian-900/95 p-7 text-center shadow-2xl">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-400/45 bg-gold-500/15 text-gold-300 shadow-gold">
            <Wand2 className="h-7 w-7" />
          </div>
          <h2 className="font-fantasy text-xl font-bold tracking-wide text-gold-300">
            创建你的 D&amp;D 5e 冒险者
          </h2>
          <p className="mt-2 leading-relaxed text-slate-300">
            欢迎加入秘境桌台{nickname ? `，${nickname}` : ''}！请先通过
            <strong className="text-gold-200">「引导车卡向导」</strong>
            选择种族、职业、属性分配与初始法术装备，完成后即可解锁完整交互人物卡并同步至当前房间。
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => setBuilderOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-600 via-gold-500 to-gold-600 px-5 py-3 text-sm font-extrabold text-obsidian-950 shadow-gold transition hover:brightness-110"
            >
              <Wand2 className="h-4 w-4" />
              启动 5e 引导车卡向导
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-obsidian-700 bg-obsidian-950 px-4 py-3 text-xs font-semibold text-slate-200 transition hover:border-gold-500/50 hover:text-gold-200"
            >
              <Upload className="h-4 w-4" />
              导入已有 JSON 人物卡
            </button>
          </div>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportSheet}
            className="hidden"
          />
          <p className="mt-4 text-[11px] text-slate-500">
            人物卡创建后会自动保存在本地浏览器，下次进房无需重复建卡。
          </p>
        </div>

        <CharacterBuilderModal
          open={builderOpen}
          defaultName={nickname}
          onClose={() => setBuilderOpen(false)}
          onComplete={(sheet) => {
            replaceCharacter(sheet);
            setBuilderOpen(false);
            pushToast(`🎉 角色【${sheet.name}】创建完成并已同步到房间！`, 'gold');
          }}
        />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-obsidian-950 p-4 text-xs">
      <div className={`mx-auto space-y-4 ${compact ? 'max-w-full' : 'max-w-5xl'}`}>
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold-500/30 bg-obsidian-900/95 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(character.createdLocked && !freeEditAllowed)}
              title={
                character.createdLocked && !freeEditAllowed
                  ? '角色已建卡锁定（5e 规则模式下禁止随意重捏，如需重置请向 DM 申请开放自由编辑权限）'
                  : '打开引导式 5e 车卡向导快速建卡'
              }
              onClick={() => setBuilderOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-3 py-1.5 font-bold text-obsidian-950 shadow-gold hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {character.createdLocked && !freeEditAllowed ? '已建卡锁定' : '引导车卡向导'}
            </button>

            {/* Inspiration Toggle & Arm */}
            <div className="inline-flex items-center overflow-hidden rounded-xl border border-gold-500/40 bg-obsidian-950">
              <button
                type="button"
                disabled={!freeEditAllowed && !character.inspiration}
                title={
                  freeEditAllowed
                    ? '点击切换激励点状态'
                    : character.inspiration
                      ? '由 DM 授予的激励点（点击右侧按钮在下次检定中使用）'
                      : '5e 规则模式下激励点须由 DM 在「🎛️ 裁决/改数」中授予'
                }
                onClick={() => {
                  if (!freeEditAllowed) {
                    if (character.inspiration) setInspirationArmed(!inspirationArmed);
                    return;
                  }
                  const next = !character.inspiration;
                  updateCharacter((p) => ({ ...p, inspiration: next }));
                  if (!next) setInspirationArmed(false);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-bold transition disabled:cursor-not-allowed disabled:opacity-65 ${
                  character.inspiration
                    ? 'bg-gold-500/25 text-gold-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                激励点：{character.inspiration ? '持有' : '无'}
              </button>
              {character.inspiration && (
                <button
                  type="button"
                  onClick={() => setInspirationArmed(!inspirationArmed)}
                  className={`border-l border-gold-500/30 px-2.5 py-1.5 font-bold transition ${
                    inspirationArmed
                      ? 'bg-gold-400 text-obsidian-950'
                      : 'text-gold-300 hover:bg-gold-500/15'
                  }`}
                >
                  {inspirationArmed ? '✓ 下次检定优势' : '使用(附优势)'}
                </button>
              )}
            </div>

            {/* Teammate-Granted Bardic Inspiration Die Toggle */}
            {bardicInspirationDie && (
              <button
                type="button"
                onClick={() => setBardicInspirationArmed(!bardicInspirationArmed)}
                title="点击勾选：下一次攻击、技能或豁免 d20 检定自动叠加此诗人激励骰"
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-bold transition ${
                  bardicInspirationArmed
                    ? 'border-gold-300 bg-gold-400 text-obsidian-950 shadow-gold'
                    : 'border-gold-500/45 bg-gold-500/15 text-gold-200 hover:bg-gold-500/25'
                }`}
              >
                🎵 诗人激励 +1d{bardicInspirationDie}
                {bardicInspirationArmed ? ' ✓' : ''}
              </button>
            )}

            {/* Concentration Toggle */}
            <button
              type="button"
              onClick={() => toggleCharacterCondition('专注')}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-bold transition ${
                character.concentrating
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400 hover:text-slate-200'
              }`}
              title={CONDITION_RULES['专注'].summary}
            >
              <Flame className="h-3.5 w-3.5" />
              {character.concentrating ? '专注维持中' : '未专注'}
            </button>

            <button
              type="button"
              onClick={() => setConditionPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 font-semibold text-slate-300 hover:border-gold-500/40 hover:text-gold-300"
            >
              状态 ({Array.from(new Set([...(character.conditions || []), ...(character.concentrating ? ['专注'] : [])])).length})
            </button>

            {(character.customBuffs || []).map((b) => (
              <RichTooltip
                key={b.id}
                title={b.name}
                meta={
                  b.durationMode === 'rounds' && b.durationRounds
                    ? `剩余 ${b.durationRounds} 轮`
                    : b.durationMode === 'concentration'
                      ? '专注维持'
                      : '永久/DM手动移除'
                }
                content={
                  [
                    b.attackBonusExpr ? `攻击 ${b.attackBonusExpr}` : '',
                    b.saveBonusExpr ? `豁免 ${b.saveBonusExpr}` : '',
                    b.checkBonusExpr ? `检定 ${b.checkBonusExpr}` : '',
                    b.acBonus ? `AC ${b.acBonus > 0 ? `+${b.acBonus}` : b.acBonus}` : '',
                    b.resistances?.length ? `抗性：${b.resistances.join('、')}` : '',
                    b.vulnerabilities?.length ? `易伤：${b.vulnerabilities.join('、')}` : '',
                    b.note || '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || b.name
                }
              >
                <span
                  className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-bold ${
                    b.polarity === 'debuff'
                      ? 'border-purple-500/50 bg-purple-950/60 text-purple-200'
                      : 'border-emerald-500/50 bg-emerald-950/55 text-emerald-200'
                  }`}
                >
                  ✨{b.name}
                  {b.durationMode === 'rounds' && b.durationRounds ? (
                    <span className="font-mono text-[10px] text-gold-300">{b.durationRounds}轮</span>
                  ) : null}
                </span>
              </RichTooltip>
            ))}

            <RichTooltip
              content={
                freeEditAllowed
                  ? '当前已解锁自由 DIY 编辑权限，可直接手改六维、HP 上限、AC、速度与等级。'
                  : '5e 规则模式：支持车卡、升级、穿脱装备、短/长休与道具结算；如需自由手改核心数值，请让 DM 在「⚙️ 房间设置」为你授权。'
              }
            >
              <span
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                  freeEditAllowed
                    ? 'border-emerald-500/45 bg-emerald-950/50 text-emerald-200'
                    : 'border-obsidian-700 bg-obsidian-950 text-slate-400'
                }`}
              >
                {freeEditAllowed ? '🔓 已授权自由 DIY' : '🔒 5e 规则模式'}
              </span>
            </RichTooltip>
            <span
              title={
                saveStatus === 'error'
                  ? '本地存储配额不足，请及时导出 JSON 备份！'
                  : saveStatus === 'saving'
                    ? '正在自动保存并同步角色卡…'
                    : '角色卡已自动保存至本地缓存'
              }
              className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[10px] font-semibold ${
                saveStatus === 'error'
                  ? 'border-rose-500/60 bg-crimson-950/60 text-rose-200'
                  : saveStatus === 'saving'
                    ? 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                    : 'border-obsidian-700/80 bg-obsidian-950 text-slate-400'
              }`}
            >
              {saveStatus === 'error'
                ? '⚠️ 保存失败'
                : saveStatus === 'saving'
                  ? '⏳ 保存中…'
                  : lastSavedAt
                    ? `✓ 已保存 ${new Date(lastSavedAt).toTimeString().slice(0, 5)}`
                    : '✓ 自动保存'}
            </span>
          </div>

          <div ref={sheetMoreRef} className="relative flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (combat.activeTurnIndex >= 0 && !freeEditAllowed) {
                  pushToast('⚔️ 战斗进行中无法执行短休！', 'error');
                  return;
                }
                setShortRestOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <Coffee className="h-3.5 w-3.5" />
              短休
            </button>
            <button
              type="button"
              onClick={handleLongRest}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-1.5 font-semibold text-indigo-200 hover:bg-indigo-500/25"
            >
              <Moon className="h-3.5 w-3.5" />
              长休
            </button>
            <button
              type="button"
              onClick={() => setSheetMoreOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
                sheetMoreOpen
                  ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                  : 'border-obsidian-700 bg-obsidian-850 text-slate-300 hover:text-gold-300'
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              更多 ▾
            </button>
            {sheetMoreOpen && (
              <div className="absolute right-0 top-10 z-30 w-44 rounded-xl border border-gold-500/40 bg-obsidian-950 p-1 text-xs shadow-2xl">
                <button
                  type="button"
                  disabled={Boolean(character.createdLocked && !freeEditAllowed)}
                  onClick={() => {
                    setBuilderOpen(true);
                    setSheetMoreOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-gold-200 hover:bg-obsidian-800 disabled:opacity-45"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {character.createdLocked && !freeEditAllowed ? '已建卡锁定' : '引导车卡向导'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadJsonFile(character, `${character.name || 'character'}-5e.json`);
                    setSheetMoreOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-obsidian-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  导出人物卡 JSON
                </button>
                <button
                  type="button"
                  disabled={Boolean(character.createdLocked && !freeEditAllowed)}
                  title={
                    character.createdLocked && !freeEditAllowed
                      ? '角色已建卡锁定，如需覆盖导入请向 DM 申请自由编辑权限'
                      : '导入本地人物卡 JSON'
                  }
                  onClick={() => {
                    importRef.current?.click();
                    setSheetMoreOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-obsidian-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  导入人物卡 JSON
                </button>
              </div>
            )}
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportSheet}
              className="hidden"
            />
          </div>
        </div>

        {/* V22: Always-visible Druid Wild Shape Banner (works both IN and OUT of combat, even at 0/2 charges!) */}
        {character.wildShapeForm && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/55 bg-emerald-950/45 px-3.5 py-2.5 text-xs shadow-lg">
            <div className="flex flex-wrap items-center gap-2 text-emerald-100">
              <span className="font-fantasy text-sm font-bold text-emerald-200">
                🐺 当前荒野形态：{character.wildShapeForm.name}（CR {character.wildShapeForm.cr}）
              </span>
              <span className="rounded bg-obsidian-950/90 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">
                野兽 HP {character.wildShapeForm.hp}/{character.wildShapeForm.maxHp}
              </span>
              <span className="rounded bg-obsidian-950/90 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                AC {character.wildShapeForm.ac}
              </span>
              <span className="rounded bg-obsidian-950/90 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                移速 {character.wildShapeForm.speed} 尺
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setWildShapeModalOpen(true)}
                className="rounded-lg border border-emerald-500/45 bg-emerald-900/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-800/50"
              >
                查看野兽面板
              </button>
              <button
                type="button"
                onClick={() => revertWildShape()}
                className="rounded-lg border border-amber-400/65 bg-amber-500/25 px-3 py-1 text-[11px] font-extrabold text-amber-200 hover:bg-amber-500/40"
              >
                🌿 解除变身恢复人形{combat.activeTurnIndex >= 0 ? ' [附赠动作]' : ' [场外自由]'}
              </button>
            </div>
          </div>
        )}

        {/* Active Conditions Strip & 5e Recovery Save Helper */}
        {(() => {
          const activeConds = Array.from(
            new Set([
              ...(character.conditions || []),
              ...(character.concentrating ? ['专注'] : []),
            ])
          ) as ConditionTag[];

          if (activeConds.length === 0 && !conditionPickerOpen) return null;

          return (
            <div className="rounded-2xl border border-obsidian-700 bg-obsidian-900/90 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-slate-400">当前状态（悬停查看详情 / 点击摆脱）：</span>
                  {activeConds.length === 0 && (
                    <span className="text-slate-500">无负面状态</span>
                  )}
                  {activeConds.map((tag) => {
                    const rule = CONDITION_RULES[tag];
                    return (
                      <button
                        key={tag}
                        type="button"
                        title={rule?.summary || tag}
                        onClick={() =>
                          setActiveCondAction(
                            activeCondAction?.tag === tag
                              ? null
                              : { tag, dc: rule?.recoveryCheck?.defaultDc ?? 12 }
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold transition ${
                          tag === '专注'
                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                            : 'border-rose-500/50 bg-crimson-900/45 text-rose-200 hover:bg-crimson-700/60'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-orange-500/40 bg-orange-950/40 px-2 py-0.5 text-[11px]">
                    <span className="font-semibold text-orange-200">力竭</span>
                    {freeEditAllowed && (
                      <button
                        type="button"
                        onClick={() => setCharacterExhaustion((character.exhaustion || 0) - 1)}
                        className="rounded bg-obsidian-900 px-1.5 font-mono text-slate-200 hover:bg-obsidian-800"
                      >
                        -
                      </button>
                    )}
                    <RichTooltip
                      content={
                        getExhaustionEffects5e(character.exhaustion).summary ||
                        '0 级：无力竭惩罚（1级检定劣势，2级移速减半，3级攻/豁劣势，4级HP上限减半，5级移速归0，6级死亡）'
                      }
                    >
                      <span className="min-w-[1.5rem] text-center font-mono font-bold text-orange-300">
                        {character.exhaustion || 0}/6
                      </span>
                    </RichTooltip>
                    {freeEditAllowed && (
                      <button
                        type="button"
                        onClick={() => setCharacterExhaustion((character.exhaustion || 0) + 1)}
                        className="rounded bg-obsidian-900 px-1.5 font-mono text-slate-200 hover:bg-obsidian-800"
                      >
                        +
                      </button>
                    )}
                  </div>
                  {freeEditAllowed && (
                    <button
                      type="button"
                      onClick={() => setConditionPickerOpen((v) => !v)}
                      className="text-[11px] font-semibold text-gold-300 hover:underline"
                    >
                      {conditionPickerOpen ? '收起状态面板' : '+ 增减状态'}
                    </button>
                  )}
                </div>
              </div>

              {activeCondAction && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-500/40 bg-obsidian-950 p-2.5">
                  <div className="space-y-0.5">
                    <div className="font-bold text-gold-300">
                      【{activeCondAction.tag}】状态详情与摆脱检定
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {CONDITION_RULES[activeCondAction.tag]?.summary}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {CONDITION_RULES[activeCondAction.tag]?.recoveryCheck?.kind !== 'instant' && (
                      <label className="flex items-center gap-1 text-slate-300">
                        <span>DC</span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={activeCondAction.dc}
                          onChange={(e) =>
                            setActiveCondAction({
                              ...activeCondAction,
                              dc: Number(e.target.value) || 10,
                            })
                          }
                          className="w-12 rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-center font-mono text-gold-300"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleConditionRecoveryRoll(activeCondAction.tag, activeCondAction.dc)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-gold-400"
                    >
                      <Dices className="h-3.5 w-3.5" />
                      {CONDITION_RULES[activeCondAction.tag]?.recoveryCheck?.label || '摆脱检定'}
                    </button>
                    {(freeEditAllowed || activeCondAction.tag === '专注') && (
                      <button
                        type="button"
                        onClick={() => {
                          toggleCharacterCondition(activeCondAction.tag);
                          setActiveCondAction(null);
                        }}
                        className="rounded-lg border border-obsidian-700 px-2.5 py-1.5 text-slate-300 hover:text-white"
                      >
                        {activeCondAction.tag === '专注' ? '主动终止专注' : '直接移除'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {conditionPickerOpen && (
                <div className="flex flex-wrap gap-1.5 border-t border-obsidian-800 pt-2">
                  {CONDITION_TAGS.map((tag) => {
                    const active = activeConds.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        title={CONDITION_RULES[tag]?.summary}
                        onClick={() => toggleCharacterCondition(tag)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                          active
                            ? 'bg-gold-500 text-obsidian-950'
                            : 'bg-obsidian-850 text-slate-300 hover:bg-obsidian-700'
                        }`}
                      >
                        {active ? `✓ ${tag}` : `+ ${tag}`}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* Death Saves Auto Panel (shown whenever HP === 0) */}
        {character.hp.current <= 0 && (
          <div className="rounded-2xl border-2 border-crimson-500 bg-gradient-to-r from-crimson-900/70 via-obsidian-900 to-crimson-900/60 p-4 shadow-fumble">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Skull className="h-6 w-6 text-rose-400 animate-pulse" />
                <div>
                  <div className="font-fantasy text-sm font-bold text-rose-200">
                    濒死状态 · 死亡豁免检定
                  </div>
                  <div className="text-[11px] text-rose-200/80">
                    规则：≥10 成功 / ≤9 失败 / NAT 1 记 2 次失败 / NAT 20 立即恢复 1 HP
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={
                  character.deathSaves.stable ||
                  character.deathSaves.failures >= 3 ||
                  (combat.activeTurnIndex >= 0 && (!isMyPcActiveTurn() || deathSaveRolledThisTurn))
                }
                onClick={handleRollDeathSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 font-bold text-white shadow hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Dices className="h-4 w-4" />
                {character.deathSaves.failures >= 3
                  ? '已阵亡'
                  : character.deathSaves.stable
                    ? '伤势已稳定'
                    : combat.activeTurnIndex >= 0 && !isMyPcActiveTurn()
                      ? '等待己方回合'
                      : deathSaveRolledThisTurn
                        ? '本回合已投掷'
                        : '投掷死亡豁免 (1d20)'}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-4">
              <div className="flex items-center justify-between rounded-xl bg-obsidian-950/80 px-3 py-2">
                <span className="font-semibold text-emerald-300">成功（3次稳定）</span>
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={!freeEditAllowed}
                      title={freeEditAllowed ? '手动调整死亡豁免成功次数' : '5e 规则模式下请点击上方按钮掷骰记录'}
                      onClick={() => {
                        if (!freeEditAllowed) return;
                        updateCharacter((p) => ({
                          ...p,
                          deathSaves: {
                            ...p.deathSaves,
                            successes: p.deathSaves.successes === n ? n - 1 : n,
                            stable: (p.deathSaves.successes === n ? n - 1 : n) >= 3,
                          },
                        }));
                      }}
                      className={`h-5 w-5 rounded-full border-2 disabled:cursor-not-allowed ${
                        character.deathSaves.successes >= n
                          ? 'border-emerald-400 bg-emerald-500'
                          : 'border-slate-600 bg-obsidian-900'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-obsidian-950/80 px-3 py-2">
                <span className="font-semibold text-rose-300">失败（3次死亡）</span>
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={!freeEditAllowed}
                      title={freeEditAllowed ? '手动调整死亡豁免失败次数' : '5e 规则模式下请点击上方按钮掷骰记录'}
                      onClick={() => {
                        if (!freeEditAllowed) return;
                        updateCharacter((p) => ({
                          ...p,
                          deathSaves: {
                            ...p.deathSaves,
                            failures: p.deathSaves.failures === n ? n - 1 : n,
                          },
                        }));
                      }}
                      className={`h-5 w-5 rounded-full border-2 disabled:cursor-not-allowed ${
                        character.deathSaves.failures >= n
                          ? 'border-rose-400 bg-crimson-500'
                          : 'border-slate-600 bg-obsidian-900'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Identity & Core Combat Vitals */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Identity */}
          <div className="fantasy-panel rounded-2xl p-3.5 lg:col-span-7 space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-[10px] text-slate-400">角色名</label>
                <input
                  type="text"
                  value={character.name}
                  onChange={(e) => updateCharacter((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 font-fantasy text-base font-bold text-gold-300"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">等级</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '自由修改等级' : '5e 规则模式下请点击右侧「升级」按钮按规则升级'}
                    value={character.level}
                    onChange={(e) => {
                      const nextLvl = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                      updateCharacter((p) => {
                        const { spellSlots, pactSlots } = buildSpellSlotsForClassLevel(
                          p.className,
                          nextLvl,
                          p.subclass,
                          p.spellSlots,
                          p.pactSlots
                        );
                        return {
                          ...p,
                          level: nextLvl,
                          hitDice: { ...p.hitDice, max: nextLvl },
                          spellSlots,
                          pactSlots,
                        };
                      });
                    }}
                    className="w-14 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-center font-mono text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-65"
                  />
                  <button
                    type="button"
                    onClick={() => setLevelUpOpen(true)}
                    disabled={character.level >= 20 || !canLevelUp}
                    title={
                      character.level >= 20
                        ? '已达到 20 级上限'
                        : canLevelUp
                          ? '角色升级（生命值、职业特性、法术与专长）'
                          : '须由 DM 在左侧「在线成员」或「⚙️ 房间设置」授予可升级次数'
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 font-bold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    {myLevelUpQuota > 0 ? `升级 (${myLevelUpQuota})` : '升级'}
                  </button>
                  {lastPreLevelUpSnapshot && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await requestConfirm({
                          title: `撤销升级（回退至 Lv.${lastPreLevelUpSnapshot.level}）？`,
                          message: `将恢复升级前的角色卡完整快照（含 HP、属性、专长、法术与职业资源），并尝试返还刚才消耗的 1 次升级额度。`,
                          confirmLabel: '确认撤销升级',
                          tone: 'danger',
                        });
                        if (ok) await undoLastLevelUp();
                      }}
                      title={`撤销刚才的升级，回退至 Lv.${lastPreLevelUpSnapshot.level} 快照`}
                      className="rounded-lg border border-amber-500/45 bg-amber-500/15 px-2 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      ↩️ 撤销
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <label className="text-[10px] text-slate-400">种族</label>
                <select
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改种族' : '5e 规则模式下建卡后锁定种族（如需修改请由 DM 开放自由编辑权限）'}
                  value={SRD_RACES.some((r) => r.name === character.race) ? character.race : '__custom__'}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') return;
                    const preset = SRD_RACES.find((r) => r.name === val);
                    updateCharacter((p) => ({
                      ...p,
                      race: val,
                      speed: preset ? preset.speed : p.speed,
                    }));
                  }}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-200 focus:border-gold-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {SRD_RACES.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                  {!SRD_RACES.some((r) => r.name === character.race) && (
                    <option value="__custom__">{character.race}（自定义）</option>
                  )}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400">职业</label>
                <select
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改职业' : '5e 规则模式下建卡后锁定职业（如需修改请由 DM 开放自由编辑权限）'}
                  value={
                    SRD_CLASSES.some((c) => c.name === character.className)
                      ? character.className
                      : '__custom__'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') return;
                    const preset = SRD_CLASSES.find((c) => c.name === val);
                    updateCharacter((p) => {
                      const { spellSlots, pactSlots } = buildSpellSlotsForClassLevel(
                        val,
                        p.level,
                        undefined,
                        p.spellSlots,
                        p.pactSlots
                      );
                      const kit = buildClassFeatureKit(val, p.level, undefined, p.abilities);
                      const nextResources = kit.resources.map((r, idx) => ({
                        ...r,
                        id: `res-${preset?.id || 'cls'}-${Date.now()}-${idx}`,
                      }));
                      return {
                        ...p,
                        className: val,
                        subclass: undefined,
                        hitDie: preset ? preset.hitDie : p.hitDie,
                        spellcastingAbility: preset ? preset.spellcastingAbility : p.spellcastingAbility,
                        spellSlots,
                        pactSlots,
                        resources: nextResources,
                        featureActions: kit.featureActions,
                      };
                    });
                    pushToast(`已切换为【${val}】，已同步法术位、生命骰与职业特技`, 'gold');
                  }}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-200 focus:border-gold-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {SRD_CLASSES.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} (d{c.hitDie})
                    </option>
                  ))}
                  {!SRD_CLASSES.some((c) => c.name === character.className) && (
                    <option value="__custom__">{character.className}（自定义）</option>
                  )}
                </select>
                {character.multiclassLevels && character.multiclassLevels.length > 1 && (
                  <div className="mt-1 rounded-md border border-purple-500/40 bg-purple-950/35 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
                    🔀 兼职：{character.multiclassLevels.map((m) => `${m.className} ${m.level}`).join(' / ')}
                  </div>
                )}
                {houseRules.encumbranceSpeedPenalty && (() => {
                  const enc = computeEncumbrancePenalty5e(character, true);
                  if (enc.tier === 'normal') return null;
                  return (
                    <div
                      title={enc.label}
                      className={`mt-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                        enc.tier === 'heavily_encumbered' || enc.tier === 'overloaded'
                          ? 'border-rose-500/50 bg-crimson-950/50 text-rose-200'
                          : 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                      }`}
                    >
                      🎒 {enc.label || (enc.tier === 'encumbered' ? '轻度负重 (-10尺)' : '重度负重 (-20尺 · 物理劣势)')}
                    </div>
                  );
                })()}
              </div>
              <div>
                <label className="text-[10px] text-slate-400">背景</label>
                <select
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改背景' : '5e 规则模式下建卡后锁定背景（如需修改请由 DM 开放自由编辑权限）'}
                  value={
                    SRD_BACKGROUNDS.some((b) => b.name === character.background)
                      ? character.background
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value === '__custom__') return;
                    updateCharacter((p) => ({ ...p, background: e.target.value }));
                  }}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-200 focus:border-gold-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {SRD_BACKGROUNDS.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                  {!SRD_BACKGROUNDS.some((b) => b.name === character.background) && (
                    <option value="__custom__">{character.background}（自定义）</option>
                  )}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400">阵营</label>
                <select
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改阵营' : '5e 规则模式下建卡后锁定阵营（如需修改请由 DM 开放自由编辑权限）'}
                  value={
                    SRD_ALIGNMENTS.includes(character.alignment) ? character.alignment : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value === '__custom__') return;
                    updateCharacter((p) => ({ ...p, alignment: e.target.value }));
                  }}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-slate-200 focus:border-gold-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {SRD_ALIGNMENTS.map((al) => (
                    <option key={al} value={al}>
                      {al}
                    </option>
                  ))}
                  {!SRD_ALIGNMENTS.includes(character.alignment) && (
                    <option value="__custom__">{character.alignment}（自定义）</option>
                  )}
                </select>
              </div>
            </div>

            {/* Subclass Selector & One-Click 5e Feature Sync */}
            {(() => {
              const clsId = resolveClassIdByName(character.className);
              const subMeta = CLASS_SUBCLASSES[clsId];
              if (!subMeta || character.level < subMeta.unlockLevel) return null;
              const subclassLocked = Boolean(character.subclass && !freeEditAllowed);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-500/30 bg-obsidian-950/70 px-2.5 py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gold-300 font-semibold">子职业：</span>
                    <select
                      disabled={subclassLocked}
                      title={subclassLocked ? '子职业选定后锁定（如需更改请由 DM 开放自由编辑权限）' : '选择子职业'}
                      value={character.subclass || ''}
                      onChange={(e) => {
                        const sub = e.target.value || undefined;
                        updateCharacter((p) => {
                          const { spellSlots, pactSlots } = buildSpellSlotsForClassLevel(
                            p.className,
                            p.level,
                            sub,
                            p.spellSlots,
                            p.pactSlots
                          );
                          const kit = buildClassFeatureKit(p.className, p.level, sub, p.abilities);
                          const existingResPrefixes = new Set(p.resources.map((r) => r.name.split(' ')[0]));
                          const addedRes = kit.resources
                            .filter((r) => !existingResPrefixes.has(r.name.split(' ')[0]))
                            .map((r, i) => ({ ...r, id: `res-sub-${Date.now()}-${i}` }));
                          const existingActIds = new Set((p.featureActions || []).map((a) => a.id));
                          const addedActs = kit.featureActions.filter((a) => !existingActIds.has(a.id));
                          return {
                            ...p,
                            subclass: sub,
                            spellSlots,
                            pactSlots,
                            resources: [...p.resources, ...addedRes],
                            featureActions: [...(p.featureActions || []), ...addedActs],
                          };
                        });
                      }}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-xs text-gold-200 disabled:cursor-not-allowed disabled:opacity-65"
                    >
                      <option value="">选择子职业...</option>
                      {subMeta.options.map((opt) => (
                        <option key={opt.id} value={opt.name}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={syncClassFeatureKit}
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
                  >
                    <Sparkles className="h-3 w-3" />
                    同步职业战技
                  </button>
                </div>
              );
            })()}

            {/* Active High-Level Class Passives Strip */}
            {(hasJackOfAllTrades ||
              paladinAuraBonus > 0 ||
              champCritThreshold < 20 ||
              hasReliableTalent ||
              hasEvasion) && (
              <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
                {hasJackOfAllTrades && (
                  <span
                    title={`未熟练属性/技能与先攻自动附加半熟练加值 (+${Math.floor(pb / 2)})`}
                    className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-200"
                  >
                    🎵 万事通 +{Math.floor(pb / 2)}
                  </span>
                )}
                {paladinAuraBonus > 0 && (
                  <span
                    title={`所有六维豁免与专注检定自动获得魅力加值 (+${paladinAuraBonus})`}
                    className="rounded-md border border-gold-500/40 bg-gold-500/15 px-2 py-0.5 font-semibold text-gold-200"
                  >
                    🛡️ 守护灵光 +{paladinAuraBonus}
                  </span>
                )}
                {champCritThreshold < 20 && (
                  <span
                    title={`武器攻击出 ${champCritThreshold}-20 即触发重击`}
                    className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200"
                  >
                    ⚔️ 重击 {champCritThreshold}-20
                  </span>
                )}
                {hasReliableTalent && (
                  <span
                    title="所有熟练技能检定掷骰低于 10 时自动视为 10"
                    className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-200"
                  >
                    🎯 可靠才能 (≥10)
                  </span>
                )}
                {hasEvasion && (
                  <span
                    title="敏捷豁免减半效果：成功 0 伤，失败仅受半伤"
                    className="rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 font-semibold text-purple-200"
                  >
                    💨 反射闪避
                  </span>
                )}
              </div>
            )}

            {/* Auto-Derived 5e Stats Panel */}
            <div className="grid grid-cols-4 gap-2 pt-1">
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">熟练加值 PB</div>
                <div className="font-mono text-base font-extrabold text-gold-300">+{pb}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const feralAdv = hasBarbarianFeralInstinct5e(character);
                  rollDice({
                    expression: `1d20${formatSigned(initBonus)}`,
                    label: `先攻检定${feralAdv ? ' (野性本能优势)' : ''}`,
                    advantage: feralAdv ? 'advantage' : undefined,
                    senderOverride: character.name,
                  });
                }}
                className="rounded-xl border border-gold-500/40 bg-gold-500/10 p-2 text-center hover:bg-gold-500/20"
              >
                <div className="text-[10px] text-gold-300">先攻加值 🎲</div>
                <div className="font-mono text-base font-extrabold text-white">
                  {formatSigned(initBonus)}
                </div>
              </button>
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">被动察觉 / 调查 / 洞悉</div>
                <div className="font-mono text-sm font-extrabold text-sky-300">
                  {passivePerception} / {10 + getCharacterSkillBonus5e(character, 'investigation').bonus} /{' '}
                  {10 + getCharacterSkillBonus5e(character, 'insight').bonus}
                </div>
              </div>
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">生命骰 (d{character.hitDie})</div>
                <div className="font-mono text-base font-extrabold text-rose-300">
                  {character.hitDice.current}/{character.hitDice.max}
                </div>
              </div>
            </div>

            {/* Active 5e Racial Passive Badges */}
            {racialPassives.badges.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                <span className="font-semibold text-slate-400">种族被动：</span>
                {racialPassives.badges.map((b) => (
                  <span
                    key={b}
                    className="rounded-md border border-gold-500/35 bg-gold-500/10 px-2 py-0.5 font-semibold text-gold-200"
                  >
                    {b}
                  </span>
                ))}
                {racialPassives.relentlessEndurance && character.relentlessEnduranceUsed && (
                  <span className="rounded-md bg-obsidian-900 px-1.5 py-0.5 text-slate-500 line-through">
                    坚韧不屈已触发(长休恢复)
                  </span>
                )}
              </div>
            )}
          </div>

          {/* HP / AC / Speed / Spell DC */}
          <div className="fantasy-panel rounded-2xl p-3.5 lg:col-span-5 space-y-2.5">
            {/* HP Block */}
            <div className="rounded-xl border border-rose-500/30 bg-obsidian-950/90 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-bold text-rose-300">
                  <Heart className="h-4 w-4" />
                  生命值 HP
                </span>
                <div className="flex items-center gap-1">
                  {(freeEditAllowed ? [-5, -1, 1, 5] : [-5, -1]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => adjustHp(d)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                        d < 0
                          ? 'bg-crimson-900/80 text-rose-200 hover:bg-crimson-700'
                          : 'bg-emerald-900/80 text-emerald-200 hover:bg-emerald-700'
                      }`}
                    >
                      {d > 0 ? `+${d}` : d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] text-slate-400">当前</div>
                  <input
                    type="number"
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '自由修改当前 HP' : '请通过扣血、休息、药水或治疗法术变更 HP'}
                    value={character.hp.current}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      adjustHp(val - character.hp.current);
                    }}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-emerald-400 disabled:cursor-not-allowed disabled:opacity-75"
                  />
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">上限</div>
                  <input
                    type="number"
                    min={1}
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '自由修改最大 HP' : '5e 规则模式下请通过「升级」增加最大 HP'}
                    value={character.hp.max}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        hp: { ...p.hp, max: Math.max(1, Number(e.target.value) || 1) },
                      }))
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-slate-200 disabled:cursor-not-allowed disabled:opacity-75"
                  />
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">临时 HP</div>
                  <input
                    type="number"
                    min={0}
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '自由修改临时 HP' : '临时 HP 由法术、药水或特性自动赋予'}
                    value={character.hp.temp}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        hp: { ...p.hp, temp: Math.max(0, Number(e.target.value) || 0) },
                      }))
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-sky-300 disabled:cursor-not-allowed disabled:opacity-75"
                  />
                </div>
              </div>

              {/* Custom Damage / Half-Damage (Resistance/Save) / Heal Bar */}
              <div className="mt-2 flex items-center gap-1.5 border-t border-obsidian-800 pt-2">
                <input
                  type="number"
                  min={1}
                  value={hpInputAmt}
                  onChange={(e) => setHpInputAmt(e.target.value)}
                  placeholder="输入数值(如火球28)"
                  className="w-28 flex-1 rounded-md border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-[11px] text-slate-100 placeholder:text-slate-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = parseInt(hpInputAmt, 10);
                    if (n > 0) {
                      adjustHp(-n);
                      setHpInputAmt('');
                    }
                  }}
                  className="rounded-md bg-crimson-700 px-2 py-1 text-[11px] font-bold text-rose-100 hover:bg-crimson-500"
                >
                  扣血
                </button>
                <button
                  type="button"
                  title="抗性或豁免减半（向下取整）"
                  onClick={() => {
                    const n = parseInt(hpInputAmt, 10);
                    if (n > 0) {
                      adjustHp(-Math.floor(n / 2));
                      setHpInputAmt('');
                    }
                  }}
                  className="rounded-md bg-amber-900/80 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-700"
                >
                  减半扣
                </button>
                {freeEditAllowed && (
                  <button
                    type="button"
                    onClick={() => {
                      const n = parseInt(hpInputAmt, 10);
                      if (n > 0) {
                        adjustHp(n);
                        setHpInputAmt('');
                      }
                    }}
                    className="rounded-md bg-emerald-800 px-2 py-1 text-[11px] font-bold text-emerald-100 hover:bg-emerald-700"
                  >
                    回血
                  </button>
                )}
              </div>
            </div>

            {/* AC, Speed, Spell DC & Spell Attack */}
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-1.5">
                <div className="flex items-center justify-center gap-0.5 text-[10px] text-sky-300">
                  <Shield className="h-3 w-3" /> AC
                  {character.tempAcBonus ? (
                    <span className="ml-0.5 rounded bg-gold-500/25 px-1 text-[9px] font-bold text-gold-300">
                      +{character.tempAcBonus}
                    </span>
                  ) : null}
                </div>
                <input
                  type="number"
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改 AC' : '5e 规则模式下请通过下方「装备穿戴」穿戴护甲/盾牌自动计算 AC'}
                  value={character.ac}
                  onChange={(e) =>
                    updateCharacter((p) => ({ ...p, ac: Number(e.target.value) || 10 }))
                  }
                  className="mt-0.5 w-full bg-transparent text-center font-mono text-base font-extrabold text-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-75"
                />
              </div>

              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-1.5">
                <div className="text-[10px] text-slate-400">速度(尺)</div>
                <input
                  type="number"
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改基础速度' : '5e 规则模式下由种族与装备自动推导速度'}
                  value={character.speed}
                  onChange={(e) =>
                    updateCharacter((p) => ({ ...p, speed: Number(e.target.value) || 30 }))
                  }
                  className="mt-0.5 w-full bg-transparent text-center font-mono text-base font-extrabold text-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-75"
                />
              </div>

              <div className="col-span-2 rounded-xl border border-purple-500/30 bg-purple-950/25 p-1.5">
                <div className="flex items-center justify-between px-1 text-[10px] text-purple-300">
                  <span>施法能力</span>
                  <select
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '选择施法属性' : '5e 规则模式下由职业自动设定施法属性'}
                    value={character.spellcastingAbility || ''}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        spellcastingAbility: (e.target.value || null) as AbilityKey | null,
                      }))
                    }
                    className="rounded bg-obsidian-950 px-1 text-[10px] text-purple-200 disabled:cursor-not-allowed disabled:opacity-70"
                  >
                    <option value="">无施法</option>
                    <option value="int">智力 INT</option>
                    <option value="wis">感知 WIS</option>
                    <option value="cha">魅力 CHA</option>
                  </select>
                </div>
                {spellSaveDc !== null && spellAtkBonus !== null ? (
                  <div className="mt-1 flex items-center justify-around font-mono text-xs">
                    <span>
                      DC <strong className="text-purple-200">{spellSaveDc}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        rollDice({
                          expression: `1d20${formatSigned(spellAtkBonus)}`,
                          label: '法术攻击检定',
                          senderOverride: character.name,
                        })
                      }
                      className="rounded bg-purple-500/25 px-1.5 py-0.5 font-bold text-purple-200 hover:bg-purple-500/40"
                    >
                      法攻 {formatSigned(spellAtkBonus)} 🎲
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 text-[10px] text-slate-500">选择施法属性自动算 DC</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Six Abilities Row */}
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {ABILITY_LIST.map((ab) => {
            const score = character.abilities[ab.key];
            const mod = calcAbilityMod(score);
            return (
              <div
                key={ab.key}
                className="fantasy-panel flex flex-col items-center rounded-xl p-2.5 text-center"
              >
                <button
                  type="button"
                  onClick={() => {
                    const cb = evaluateCustomBuffModifiers5e(character.customBuffs);
                    const conds = character.conditions || [];
                    const armorPen = evaluateArmorProficiencyPenalty5e(character);
                    const encPen = computeEncumbrancePenalty5e(character, houseRules.encumbranceSpeedPenalty);
                    const joat = hasJackOfAllTrades ? Math.floor(pb / 2) : 0;
                    const chkEval = evaluateAbilityCheckModifiers5e({
                      ability: ab.key,
                      conditions: conds,
                      exhaustion: character.exhaustion,
                      unproficientArmor: armorPen.strDexDisadvantage,
                      encumbranceDisadvantage: encPen.physicalDisadvantage,
                      isRageStr: ab.key === 'str' && conds.includes('狂暴'),
                    });
                    const lbls = [
                      ...cb.checkLabels,
                      joat > 0 ? `万事通 +${joat}` : '',
                      ...chkEval.advReasons,
                      ...chkEval.disReasons,
                    ].filter(Boolean);
                    rollDice({
                      expression: `1d20${formatSigned(mod + joat)}${cb.checkExprSuffix}`,
                      label: `${ab.label}属性检定${lbls.length ? ` (${lbls.join(' / ')})` : ''}`,
                      advantage: chkEval.mode !== 'normal' ? chkEval.mode : undefined,
                      senderOverride: character.name,
                    });
                  }}
                  className="text-xs font-bold text-gold-300 hover:underline"
                  title={`点击进行${ab.label}检定`}
                >
                  {ab.label} ({ab.short})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cb = evaluateCustomBuffModifiers5e(character.customBuffs);
                    const conds = character.conditions || [];
                    const armorPen = evaluateArmorProficiencyPenalty5e(character);
                    const encPen = computeEncumbrancePenalty5e(character, houseRules.encumbranceSpeedPenalty);
                    const joat = hasJackOfAllTrades ? Math.floor(pb / 2) : 0;
                    const chkEval = evaluateAbilityCheckModifiers5e({
                      ability: ab.key,
                      conditions: conds,
                      exhaustion: character.exhaustion,
                      unproficientArmor: armorPen.strDexDisadvantage,
                      encumbranceDisadvantage: encPen.physicalDisadvantage,
                      isRageStr: ab.key === 'str' && conds.includes('狂暴'),
                    });
                    const lbls = [
                      ...cb.checkLabels,
                      joat > 0 ? `万事通 +${joat}` : '',
                      ...chkEval.advReasons,
                      ...chkEval.disReasons,
                    ].filter(Boolean);
                    rollDice({
                      expression: `1d20${formatSigned(mod + joat)}${cb.checkExprSuffix}`,
                      label: `${ab.label}属性检定${lbls.length ? ` (${lbls.join(' / ')})` : ''}`,
                      advantage: chkEval.mode !== 'normal' ? chkEval.mode : undefined,
                      senderOverride: character.name,
                    });
                  }}
                  className="my-1 font-mono text-xl font-extrabold text-white hover:text-gold-300"
                >
                  {formatSigned(mod)}
                </button>
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!freeEditAllowed}
                  title={freeEditAllowed ? '自由修改属性值' : '5e 规则模式下请通过「车卡向导」或「升级 ASI」调整六维属性'}
                  value={score}
                  onChange={(e) =>
                    updateCharacter((p) => {
                      const nextScore = Math.max(1, Math.min(30, Number(e.target.value) || 10));
                      const nextAb = { ...p.abilities, [ab.key]: nextScore };
                      const prevDerived = computeEquipmentDerivedStats5e(p);
                      let nextHpState = p.hp;
                      if (ab.key === 'con' && nextScore !== p.abilities.con) {
                        const retro = applyConChangeRetroactiveHp5e({
                          currentMaxHp: p.hp.max,
                          currentHp: p.hp.current,
                          level: p.level,
                          oldConScore: p.abilities.con,
                          newConScore: nextScore,
                        });
                        nextHpState = { ...p.hp, max: retro.maxHp, current: retro.hp };
                      }
                      const nextDraft = { ...p, abilities: nextAb, hp: nextHpState };
                      const nextDerived = computeEquipmentDerivedStats5e(nextDraft);
                      const speedDelta = nextDerived.speedBonus - prevDerived.speedBonus;
                      return {
                        ...nextDraft,
                        ac: nextDerived.computedAc ?? p.ac,
                        speed: Math.max(5, p.speed + speedDelta),
                      };
                    })
                  }
                  className="w-12 rounded-md border border-obsidian-700 bg-obsidian-950 py-0.5 text-center font-mono text-xs text-slate-300 disabled:cursor-not-allowed disabled:opacity-70"
                />
              </div>
            );
          })}
        </div>

        {/* Section Filter Bar: Keeps Character Sheet clean and avoids scrolling endlessly */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-obsidian-800 bg-obsidian-900/80 px-2.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['combat', '⚔️ 战斗与技能'],
                ['magic', '✨ 法术与资源'],
                ['gear', '🎒 装备与笔记'],
                ['all', '📑 全部展开'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSheetSection(k)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  sheetSection === k
                    ? 'border border-gold-400/60 bg-gold-500/20 text-gold-200'
                    : 'text-slate-400 hover:bg-obsidian-850 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <span className="text-[10px] text-slate-500">
            武器 {(character.attacks || []).length} · 装备 {(character.inventory || []).length} · 法术 {(character.knownSpells || []).length}
          </span>
        </div>

        {/* Main 3-Column Body: Saves & Skills | Attacks & Resources | Spell Slots & Gear */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Column 1: Saving Throws & 18 Skills (3-state Prof/Expertise) */}
          <div
            className={`space-y-3 lg:col-span-5 ${
              sheetSection === 'combat' || sheetSection === 'all' ? '' : 'hidden'
            }`}
          >
            {/* Saving Throws */}
            <div className="fantasy-panel rounded-2xl p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-gold-300">
                  六维豁免检定
                  {paladinAuraBonus > 0 && (
                    <span className="rounded bg-gold-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-gold-200">
                      含灵光 +{paladinAuraBonus}
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500">点徽章切 未/熟/专 · 点名称掷骰</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ABILITY_LIST.map((ab) => {
                  const prof = character.savingThrows[ab.key] || 0;
                  const bonus = getCharacterSaveBonus5e(character, ab.key).bonus;
                  const badge = profBadge(prof);
                  return (
                    <div
                      key={ab.key}
                      className="flex items-center justify-between rounded-lg bg-obsidian-950/75 px-2 py-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!freeEditAllowed}
                          title={freeEditAllowed ? '点击切换豁免熟练（未/熟）' : '5e 规则模式下由职业与专长决定豁免熟练'}
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              savingThrows: {
                                ...p.savingThrows,
                                [ab.key]: (prof >= 1 ? 0 : 1) as ProficiencyLevel,
                              },
                            }))
                          }
                          className={`flex h-5 w-5 items-center justify-center rounded text-[10px] disabled:cursor-not-allowed ${badge.cls}`}
                        >
                          {badge.text}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const bb = computeBlessBaneRollModifier5e(character.conditions);
                            const cb = evaluateCustomBuffModifiers5e(character.customBuffs);
                            const conds = character.conditions || [];
                            const armorPen = evaluateArmorProficiencyPenalty5e(character);
                            const encPen = computeEncumbrancePenalty5e(character, houseRules.encumbranceSpeedPenalty);
                            const saveEval = evaluateSavingThrowModifiers5e({
                              ability: ab.key,
                              conditions: conds,
                              exhaustion: character.exhaustion,
                              unproficientArmor: armorPen.strDexDisadvantage,
                              encumbranceDisadvantage: encPen.physicalDisadvantage,
                              isBarbarianDangerSense: hasBarbarianDangerSense5e(character),
                              isRage: conds.includes('狂暴'),
                              userMode: cb.saveAdvantage || 'normal',
                            });
                            if (saveEval.autoFail) {
                              pushToast(`⚠️ ${saveEval.autoFailReason}`, 'error');
                              getSocket().emit('log:system-note', {
                                title: `${ab.label}豁免（自动失败）`,
                                content: `❌【${character.name}】${saveEval.autoFailReason}！`,
                              });
                              return;
                            }
                            const slowDexPenalty =
                              ab.key === 'dex' && myPcCombatant?.slowedActive ? -2 : 0;
                            const lbls = [
                              bb.label || '',
                              ...cb.saveLabels,
                              ...saveEval.advReasons,
                              ...saveEval.disReasons,
                              slowDexPenalty < 0 ? '缓慢 -2' : '',
                            ].filter(Boolean);
                            rollDice({
                              expression: `1d20${formatSigned(bonus + slowDexPenalty)}${bb.exprSuffix}${cb.saveExprSuffix}`,
                              label: `${ab.label}豁免${lbls.length ? ` (${lbls.join(' / ')})` : ''}`,
                              advantage: saveEval.mode !== 'normal' ? saveEval.mode : undefined,
                              senderOverride: character.name,
                            });
                          }}
                          className="font-medium text-slate-200 hover:text-gold-300"
                        >
                          {ab.label}豁免
                        </button>
                      </div>
                      <span className="font-mono font-bold text-gold-300">
                        {formatSigned(bonus)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 18 Skills */}
            <div className="fantasy-panel rounded-2xl p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-gold-300">
                  技能检定
                  {hasJackOfAllTrades && (
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                      万事通
                    </span>
                  )}
                  {hasReliableTalent && (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                      可靠才能
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500">专精自动 +2×PB</span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {SKILL_LIST.map((sk) => {
                  const prof = character.skills[sk.key] || 0;
                  const bonus = getCharacterSkillBonus5e(character, sk.key).bonus;
                  const badge = profBadge(prof);
                  const useReliable = prof >= 1 && hasReliableTalent;
                  return (
                    <div
                      key={sk.key}
                      className="flex items-center justify-between rounded-lg bg-obsidian-950/65 px-2 py-1 hover:bg-obsidian-850"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          disabled={!freeEditAllowed}
                          title={freeEditAllowed ? '点击切换技能熟练度（未/熟/专）' : '5e 规则模式下由车卡、背景与升级专精决定技能熟练'}
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              skills: { ...p.skills, [sk.key]: cycleProf(prof) },
                            }))
                          }
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] disabled:cursor-not-allowed ${badge.cls}`}
                        >
                          {badge.text}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cb = evaluateCustomBuffModifiers5e(character.customBuffs);
                            const eqDerived = computeEquipmentDerivedStats5e(character);
                            const conds = character.conditions || [];
                            const exh = getExhaustionEffects5e(character.exhaustion);
                            const hasElvenCloak =
                              sk.key === 'stealth' &&
                              (character.inventory || []).some(
                                (it) =>
                                  it.equipped &&
                                  (!it.requiresAttunement || it.attuned) &&
                                  /精灵斗篷|elvenkind/i.test(it.name)
                              );
                            const advSources: string[] = [];
                            const disadvSources: string[] = [];
                            if (hasElvenCloak) advSources.push('精灵斗篷隐匿优势');
                            if (sk.key === 'stealth' && eqDerived.stealthDisadvantage) {
                              disadvSources.push('护甲隐匿劣势');
                            }
                            if (conds.includes('中毒')) disadvSources.push('中毒劣势');
                            if (conds.includes('恐慌')) disadvSources.push('恐慌劣势');
                            if (exh.abilityCheckDisadv) disadvSources.push('力竭 1+ 级劣势');
                            const advMode =
                              advSources.length > 0 && disadvSources.length > 0
                                ? 'normal'
                                : advSources.length > 0
                                  ? 'advantage'
                                  : disadvSources.length > 0
                                    ? 'disadvantage'
                                    : undefined;
                            const hasPassWithoutTrace =
                              sk.key === 'stealth' &&
                              (character.customBuffs || []).some((b) => /行动无踪/.test(b.name));
                            const effectiveSkillBonus = bonus + (hasPassWithoutTrace ? 10 : 0);
                            const lbls = [
                              hasPassWithoutTrace ? '行动无踪 +10' : '',
                              ...cb.checkLabels,
                              ...advSources,
                              ...disadvSources,
                            ].filter(Boolean);
                            rollDice({
                              expression: `1d20${formatSigned(effectiveSkillBonus)}${cb.checkExprSuffix}`,
                              label: `${sk.label}检定${useReliable ? '（可靠才能）' : ''}${lbls.length ? ` (${lbls.join(' / ')})` : ''}`,
                              advantage: advMode,
                              senderOverride: character.name,
                              meta: useReliable ? { reliableMinRoll: 10 } : undefined,
                            });
                          }}
                          className="truncate text-left text-slate-200 hover:text-gold-300"
                        >
                          {sk.label}
                          <span className="ml-1 text-[9px] uppercase text-slate-500">
                            {sk.ability}
                          </span>
                        </button>
                      </div>
                      <span className="shrink-0 font-mono font-bold text-gold-300">
                        {formatSigned(bonus)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Column 2 & 3: Attacks, Class Resources, Spell Slots, Currency, Gear */}
          <div
            className={`space-y-3 ${
              sheetSection === 'combat' || sheetSection === 'all'
                ? 'lg:col-span-7'
                : 'lg:col-span-12'
            }`}
          >
            {/* Weapon & Spell Quick Actions */}
            <div
              className={`fantasy-panel rounded-2xl p-3.5 ${
                sheetSection === 'combat' || sheetSection === 'all' ? '' : 'hidden'
              }`}
            >
              <div className="mb-2.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-gold-300">
                  <Swords className="h-4 w-4" />
                  武器与法术快捷动作
                </span>
                {freeEditAllowed ? (
                  <button
                    type="button"
                    onClick={() => setShowAddAttack((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-1 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
                  >
                    <Plus className="h-3 w-3" />
                    新增动作
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-500">穿戴武器自动同步</span>
                )}
              </div>

              {freeEditAllowed && showAddAttack && (
                <form
                  onSubmit={handleAddAttack}
                  className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-gold-500/30 bg-obsidian-950 p-2.5"
                >
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      if (Number.isNaN(idx) || e.target.value === '') return;
                      const preset = SRD_ATTACK_PRESETS[idx];
                      if (!preset) return;
                      setAtkName(preset.name);
                      setAtkAbility(preset.ability);
                      setAtkDamage(preset.damageExpr);
                      setAtkDmgType(preset.damageType);
                      setAtkAddMod(preset.addAbilityToDamage);
                    }}
                    className="col-span-2 rounded border border-gold-500/40 bg-obsidian-900 px-2 py-1.5 text-gold-200"
                  >
                    <option value="">✨ 快速套用常用武器 / 法术模板...</option>
                    {SRD_ATTACK_PRESETS.map((p, idx) => (
                      <option key={p.name} value={idx}>
                        {p.name} — {p.damageExpr} {p.damageType}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={atkName}
                    onChange={(e) => setAtkName(e.target.value)}
                    placeholder="名称（如：火焰箭 / 长剑）"
                    className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                  />
                  <select
                    value={atkAbility}
                    onChange={(e) => setAtkAbility(e.target.value as AbilityKey | 'spell')}
                    className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                  >
                    <option value="str">力量 (近战)</option>
                    <option value="dex">敏捷 (灵巧/远程)</option>
                    <option value="spell">法术攻击</option>
                  </select>
                  <input
                    type="text"
                    value={atkDamage}
                    onChange={(e) => setAtkDamage(e.target.value)}
                    placeholder="伤害骰（如 1d8 / 1d10）"
                    className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono text-slate-100"
                  />
                  <input
                    type="text"
                    value={atkDmgType}
                    onChange={(e) => setAtkDmgType(e.target.value)}
                    placeholder="伤害类型（如 挥砍/火焰）"
                    className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                  />
                  <label className="flex items-center gap-1.5 text-slate-300">
                    <input
                      type="checkbox"
                      checked={atkAddMod}
                      onChange={(e) => setAtkAddMod(e.target.checked)}
                      className="accent-gold-400"
                    />
                    伤害加属性调整值
                  </label>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAddAttack(false)}
                      className="px-2 py-1 text-slate-400"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="rounded bg-gold-500 px-3 py-1 font-bold text-obsidian-950"
                    >
                      添加
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {character.attacks.map((atk) => {
                  const hitBonus = getAttackBonus(atk);
                  const isCrit = Boolean(critAttackIds[atk.id]);
                  const dmgPreview = getDamageFormula(atk, isCrit);
                  const cost = atk.actionCost || 'action';
                  const isWeapon = atk.attackType === 'melee' || atk.attackType === 'ranged';
                  const canHit = canAffordMyAction(cost, { isWeaponAttack: isWeapon });
                  const costLabel =
                    cost === 'bonus'
                      ? '附赠'
                      : cost === 'reaction'
                        ? '反应'
                        : cost === 'free'
                          ? '免费'
                          : '动作';

                  return (
                    <div
                      key={atk.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                        isCrit
                          ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                          : 'border-obsidian-700 bg-obsidian-950/75'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-slate-100">
                          {atk.name}
                          <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] font-normal text-slate-400">
                            {atk.damageType}
                          </span>
                          <span className="rounded bg-emerald-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            {costLabel}
                          </span>
                          {(atk.attackType === 'melee' || atk.attackType === 'ranged') &&
                            !isCharacterProficientWithWeapon5e(character, atk.name).proficient && (
                              <span
                                title={isCharacterProficientWithWeapon5e(character, atk.name).reason}
                                className="rounded bg-crimson-900/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-300"
                              >
                                未熟练 (不加PB)
                              </span>
                            )}
                          {isCrit && (
                            <span className="rounded bg-gold-400 px-1.5 py-0.5 text-[10px] font-extrabold text-obsidian-950 animate-pulse">
                              🔥 重击就绪（骰数×2）
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canHit}
                          title={!canHit ? `本回合${costLabel}资源已耗尽，无法命中投掷` : undefined}
                          onClick={() => handleRollAttackHit(atk)}
                          className="rounded-lg border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 font-mono font-bold text-sky-200 hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          {!canHit ? `${costLabel}不足` : `命中 ${formatSigned(hitBonus)}`}
                        </button>
                        {(() => {
                          const canRollSheetDmg =
                            !selectedTargetId ||
                            (pendingHitAttack?.attackId === atk.id &&
                              pendingHitAttack?.outcome !== 'miss');
                          return (
                            <button
                              type="button"
                              disabled={!canRollSheetDmg}
                              title={
                                !canRollSheetDmg
                                  ? '已锁定目标时，请先投掷命中检定并命中后再掷伤害'
                                  : undefined
                              }
                              onClick={() => handleRollAttackDamage(atk)}
                              className={`rounded-lg border px-2.5 py-1 font-mono font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${
                                isCrit
                                  ? 'border-gold-300 bg-gold-400 text-obsidian-950 hover:bg-gold-300'
                                  : 'border-rose-500/50 bg-crimson-900/50 text-rose-200 hover:bg-crimson-700/70'
                              }`}
                            >
                              {isCrit ? '重击伤害 ' : '伤害 '}
                              {dmgPreview}
                            </button>
                          );
                        })()}
                        {freeEditAllowed && (
                          <button
                            type="button"
                            onClick={() => setCritAttack(atk.id, !isCrit)}
                            title="手动切换重击双倍骰"
                            className={`rounded px-1.5 py-1 text-[10px] font-bold ${
                              isCrit ? 'bg-gold-500/30 text-gold-300' : 'text-slate-500 hover:text-gold-300'
                            }`}
                          >
                            ×2
                          </button>
                        )}
                        {freeEditAllowed && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCharacter((p) => ({
                                ...p,
                                attacks: p.attacks.filter((a) => a.id !== atk.id),
                              }))
                            }
                            className="p-1 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Special Class & Subclass Combat Maneuvers / Feature Actions */}
            {(character.featureActions || []).length > 0 && (
              <div
                className={`fantasy-panel rounded-2xl p-3.5 space-y-2.5 ${
                  sheetSection === 'combat' || sheetSection === 'all' ? '' : 'hidden'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-bold text-gold-300">
                    <Sparkles className="h-4 w-4" />
                    职业战技与特殊行动
                  </span>
                  <button
                    type="button"
                    onClick={syncClassFeatureKit}
                    className="text-[11px] text-slate-400 hover:text-gold-300"
                  >
                    同步刷新
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(character.featureActions || []).map((fa) => {
                    const check = canAffordFeatureAction(fa);
                    const costLabel =
                      fa.actionCost === 'bonus'
                        ? '附赠'
                        : fa.actionCost === 'reaction'
                          ? '反应'
                          : fa.actionCost === 'free'
                            ? '免费'
                            : '动作';
                    const resHint = fa.resourceNameMatch
                      ? `耗 ${fa.resourceCost ?? 1} ${fa.resourceNameMatch}`
                      : fa.spellSlotLevel
                        ? `耗 ${fa.spellSlotLevel} 环法术位`
                        : '';
                    return (
                      <div
                        key={fa.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-gold-500/30 bg-obsidian-950/80 p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-gold-200">
                            <span className="truncate">{fa.name}</span>
                            <span className="shrink-0 rounded bg-obsidian-800 px-1.5 py-0.5 text-[9px] text-slate-300">
                              {costLabel}
                            </span>
                            {resHint && (
                              <span className="shrink-0 rounded bg-amber-950/70 px-1.5 py-0.5 text-[9px] text-amber-300">
                                {resHint}
                              </span>
                            )}
                          </div>
                          <RichTooltip
                            title={fa.name}
                            meta={[costLabel, resHint].filter(Boolean).join(' · ')}
                            content={fa.summary}
                          >
                            <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">
                              {fa.summary}
                            </p>
                          </RichTooltip>
                        </div>
                        <button
                          type="button"
                          disabled={!check.ok}
                          title={check.ok ? fa.summary : check.reason}
                          onClick={() => triggerFeatureAction(fa)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2.5 py-1.5 text-[11px] font-bold text-obsidian-950 hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <Dices className="h-3 w-3" />
                          发动
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Class Resources (Short/Long Rest) */}
            <div
              className={`fantasy-panel rounded-2xl p-3.5 ${
                sheetSection === 'magic' || sheetSection === 'all' ? '' : 'hidden'
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-gold-300">职业资源与特性次数</span>
                {freeEditAllowed && (
                  <button
                    type="button"
                    onClick={() => setShowAddResource((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-300 hover:text-gold-300"
                  >
                    <Plus className="h-3 w-3" />
                    添加资源
                  </button>
                )}
              </div>

              {freeEditAllowed && showAddResource && (
                <form
                  onSubmit={handleAddResource}
                  className="mb-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-obsidian-700 bg-obsidian-950 p-2"
                >
                  <input
                    type="text"
                    value={resName}
                    onChange={(e) => setResName(e.target.value)}
                    placeholder="如：回气 / 气点 / 狂暴"
                    className="flex-1 rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                  />
                  <input
                    type="number"
                    min={1}
                    value={resMax}
                    onChange={(e) => setResMax(Number(e.target.value) || 1)}
                    className="w-14 rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-center font-mono text-slate-100"
                  />
                  <select
                    value={resReset}
                    onChange={(e) => setResReset(e.target.value as 'short' | 'long')}
                    className="rounded border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100"
                  >
                    <option value="short">短休恢复</option>
                    <option value="long">长休恢复</option>
                  </select>
                  <button
                    type="submit"
                    className="rounded bg-gold-500 px-3 py-1 font-bold text-obsidian-950"
                  >
                    保存
                  </button>
                </form>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {character.resources.map((r) => {
                  const resCost =
                    r.actionCost ||
                    (r.name.includes('动作如潮') || r.name.includes('奥术回想')
                      ? 'free'
                      : r.name.includes('荒野形态') && character.subclass?.includes('月亮')
                        ? 'bonus'
                        : r.name.includes('圣疗') ||
                            r.name.includes('引导神力') ||
                            r.name.includes('荒野形态')
                          ? 'action'
                          : 'bonus');
                  const canTrigger = r.current > 0 && canAffordMyAction(resCost);
                  const costText =
                    resCost === 'free'
                      ? '免费'
                      : resCost === 'action'
                        ? '动作'
                        : resCost === 'reaction'
                          ? '反应'
                          : '附赠';

                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-obsidian-700 bg-obsidian-950/75 px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-200">{r.name}</div>
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <span className={r.resetOn === 'short' ? 'text-amber-300' : 'text-indigo-300'}>
                            {r.resetOn === 'short' ? '短休恢复' : '长休恢复'}
                          </span>
                          <span className="text-slate-500">· {costText}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={!canTrigger}
                          title={
                            !canTrigger
                              ? r.current <= 0
                                ? '次数已耗尽'
                                : `本回合${costText}资源不足`
                              : r.description || '点击消耗 1 次并自动掷骰/结算效果'
                          }
                          onClick={() => triggerClassResource(r)}
                          className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2 py-1 text-[11px] font-bold text-obsidian-950 hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <Dices className="h-3 w-3" />
                          发动
                        </button>
                        <button
                          type="button"
                          title="手动减 1 次（不触发掷骰）"
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              resources: p.resources.map((x) =>
                                x.id === r.id ? { ...x, current: Math.max(0, x.current - 1) } : x
                              ),
                            }))
                          }
                          className="h-6 w-5 rounded bg-obsidian-800 font-bold text-slate-300 hover:bg-obsidian-700"
                        >
                          -
                        </button>
                        <span className="min-w-[30px] text-center font-mono font-bold text-gold-300">
                          {r.current}/{r.max}
                        </span>
                        {freeEditAllowed && (
                          <button
                            type="button"
                            title="手动加 1 次"
                            onClick={() =>
                              updateCharacter((p) => ({
                                ...p,
                                resources: p.resources.map((x) =>
                                  x.id === r.id ? { ...x, current: Math.min(x.max, x.current + 1) } : x
                                ),
                              }))
                            }
                            className="h-6 w-5 rounded bg-obsidian-800 font-bold text-slate-300 hover:bg-obsidian-700"
                          >
                            +
                          </button>
                        )}
                        {freeEditAllowed && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCharacter((p) => ({
                                ...p,
                                resources: p.resources.filter((x) => x.id !== r.id),
                              }))
                            }
                            className="p-0.5 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 1-9 Spell Slots & Warlock Pact Slots */}
            <div
              className={`fantasy-panel rounded-2xl p-3.5 ${
                sheetSection === 'magic' || sheetSection === 'all' ? '' : 'hidden'
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-gold-300">1–9 环法术位（勾选消耗）</span>
                <div className="flex items-center gap-1.5 text-[11px] text-purple-300">
                  <span>邪术师契约位(短休):</span>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    disabled={!freeEditAllowed}
                    title={freeEditAllowed ? '自由调整契约法术位上限' : '5e 规则模式下随等级自动解锁契约法术位'}
                    value={character.pactSlots.max}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        pactSlots: { ...p.pactSlots, max: Math.max(0, Math.min(4, Number(e.target.value) || 0)) },
                      }))
                    }
                    className="w-10 rounded border border-purple-500/40 bg-obsidian-950 px-1 text-center font-mono disabled:cursor-not-allowed disabled:opacity-65"
                  />
                </div>
              </div>

              {character.pactSlots.max > 0 && (
                <div className="mb-2.5 flex items-center justify-between rounded-lg border border-purple-500/40 bg-purple-950/30 px-2.5 py-1.5">
                  <span className="font-semibold text-purple-200">
                    契约法术位（{character.pactSlots.level} 环）
                  </span>
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: character.pactSlots.max }).map((_, i) => {
                      const isUsed = i < character.pactSlots.used;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              pactSlots: {
                                ...p.pactSlots,
                                used: isUsed ? i : i + 1,
                              },
                            }))
                          }
                          className={`h-4 w-4 rounded border ${
                            isUsed
                              ? 'border-slate-600 bg-obsidian-950'
                              : 'border-purple-300 bg-purple-500'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {SPELL_LEVELS.map((lvl) => {
                  const slot = character.spellSlots[lvl];
                  return (
                    <div
                      key={lvl}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-950/75 p-2"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-300">{lvl} 环</span>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          disabled={!freeEditAllowed}
                          title={freeEditAllowed ? '自由调整法术位上限' : '5e 规则模式下随职业等级自动解锁法术位'}
                          value={slot.max}
                          onChange={(e) => {
                            const max = Math.max(0, Math.min(6, Number(e.target.value) || 0));
                            updateCharacter((p) => ({
                              ...p,
                              spellSlots: {
                                ...p.spellSlots,
                                [lvl]: { max, used: Math.min(slot.used, max) },
                              },
                            }));
                          }}
                          className="w-9 rounded border border-obsidian-700 bg-obsidian-900 text-center font-mono text-[11px] text-gold-300 disabled:cursor-not-allowed disabled:opacity-65"
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1 min-h-[16px]">
                        {Array.from({ length: slot.max }).map((_, idx) => {
                          const used = idx < slot.used;
                          return (
                            <button
                              key={idx}
                              type="button"
                              title={used ? '已消耗（点击恢复）' : '可用（点击消耗）'}
                              onClick={() =>
                                updateCharacter((p) => ({
                                  ...p,
                                  spellSlots: {
                                    ...p.spellSlots,
                                    [lvl]: { ...slot, used: used ? idx : idx + 1 },
                                  },
                                }))
                              }
                              className={`h-3.5 w-3.5 rounded-sm border transition ${
                                used
                                  ? 'border-slate-600 bg-obsidian-950'
                                  : 'border-gold-300 bg-gold-500 shadow-sm'
                              }`}
                            />
                          );
                        })}
                        {slot.max === 0 && <span className="text-[10px] text-slate-600">未解锁</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Sorcerer Flexible Casting (PHB p.101): Sorcery Points <-> Spell Slots */}
              {(() => {
                const spRes = character.resources.find((r) => /术法点|sorcery/i.test(r.name));
                if (!spRes || resolveClassIdByName(character.className) !== 'sorcerer') return null;
                const COST_BY_SLOT: Record<number, number> = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 };
                const maxCreatableLevel = Math.min(
                  5,
                  Math.max(1, Math.ceil(character.level / 2))
                );
                return (
                  <div className="mt-3 rounded-xl border border-fuchsia-500/35 bg-fuchsia-950/20 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-fuchsia-200">
                        ✨ 灵活施法（术法点 {spRes.current}/{spRes.max}）
                      </span>
                      <span className="text-[10px] text-slate-400">
                        附赠动作转换 · 1环=2点 / 2环=3点 / 3环=5点 / 4环=6点 / 5环=7点
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {([1, 2, 3, 4, 5] as SpellLevel[])
                        .filter((lvl) => lvl <= maxCreatableLevel)
                        .map((lvl) => {
                          const ptCost = COST_BY_SLOT[lvl];
                          const slot = character.spellSlots[lvl];
                          const canRestore = spRes.current >= ptCost && slot.used > 0;
                          const canMelt = slot.max - slot.used > 0 && spRes.current < spRes.max;
                          return (
                            <div
                              key={lvl}
                              className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/30 bg-obsidian-950 px-2 py-1 text-[10px]"
                            >
                              <span className="font-bold text-fuchsia-200">{lvl}环</span>
                              <button
                                type="button"
                                disabled={!canRestore}
                                title={`消耗 ${ptCost} 术法点恢复 1 个已用的 ${lvl} 环法术位`}
                                onClick={() => {
                                  updateCharacter((p) => ({
                                    ...p,
                                    resources: p.resources.map((r) =>
                                      r.id === spRes.id
                                        ? { ...r, current: Math.max(0, r.current - ptCost) }
                                        : r
                                    ),
                                    spellSlots: {
                                      ...p.spellSlots,
                                      [lvl]: {
                                        ...p.spellSlots[lvl],
                                        used: Math.max(0, p.spellSlots[lvl].used - 1),
                                      },
                                    },
                                  }));
                                  pushToast(`✨ 消耗 ${ptCost} 术法点创造 1 个 ${lvl} 环法术位`, 'gold');
                                }}
                                className="rounded bg-fuchsia-600/30 px-1.5 py-0.5 font-semibold text-fuchsia-100 hover:bg-fuchsia-600/50 disabled:opacity-35"
                              >
                                -{ptCost}点→+位
                              </button>
                              <button
                                type="button"
                                disabled={!canMelt}
                                title={`熔毁 1 个可用 ${lvl} 环法术位换取 +${lvl} 术法点`}
                                onClick={() => {
                                  updateCharacter((p) => ({
                                    ...p,
                                    resources: p.resources.map((r) =>
                                      r.id === spRes.id
                                        ? { ...r, current: Math.min(r.max, r.current + lvl) }
                                        : r
                                    ),
                                    spellSlots: {
                                      ...p.spellSlots,
                                      [lvl]: {
                                        ...p.spellSlots[lvl],
                                        used: Math.min(
                                          p.spellSlots[lvl].max,
                                          p.spellSlots[lvl].used + 1
                                        ),
                                      },
                                    },
                                  }));
                                  pushToast(`✨ 熔毁 1 个 ${lvl} 环法术位换取 +${lvl} 术法点`, 'gold');
                                }}
                                className="rounded bg-obsidian-800 px-1.5 py-0.5 font-semibold text-slate-200 hover:bg-obsidian-700 disabled:opacity-35"
                              >
                                熔→+{lvl}点
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                );
              })()}

              {/* Learned Spells Quick Manager (feeds directly into BG3 Combat Turn Dock!) */}
              {(() => {
                const prepRule = getPreparedSpellRule5e(character);
                const leveledKnown = (character.knownSpells || []).filter((s) => s.level > 0);
                const preparedCount = leveledKnown.filter((s) => s.prepared !== false).length;
                return (
              <div className="mt-3 border-t border-obsidian-800 pt-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-purple-200">
                      已学会的戏法与法术
                    </span>
                    {prepRule.isPreparedCaster && (
                      <span
                        title="点击环位法术标签可切换当日准备状态（戏法常驻无需准备）"
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                          preparedCount > prepRule.maxPrepared
                            ? 'border-amber-500/50 bg-amber-950/60 text-amber-200'
                            : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
                        }`}
                      >
                        📖 当日已准备 {preparedCount}/{prepRule.maxPrepared}
                      </span>
                    )}
                  </div>
                  {freeEditAllowed ? (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const id = e.target.value;
                        e.target.value = '';
                        if (!id) return;
                        const found = SRD_SPELLS.find((s) => s.id === id);
                        if (!found) return;
                        const { classes: _c, ...spell } = found;
                        updateCharacter((p) => ({
                          ...p,
                          knownSpells: (p.knownSpells || []).some((x) => x.id === spell.id)
                            ? p.knownSpells
                            : [...(p.knownSpells || []), { ...spell, prepared: true }],
                        }));
                      }}
                      className="rounded border border-purple-500/40 bg-obsidian-950 px-2 py-1 text-[11px] text-purple-200"
                    >
                      <option value="">+ 从 5e 法术库添加法术...</option>
                      {SRD_SPELLS.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          [{sp.level === 0 ? '戏法' : `${sp.level}环`}] {sp.name}（
                          {sp.actionCost === 'bonus'
                            ? '附赠'
                            : sp.actionCost === 'reaction'
                              ? '反应'
                              : '动作'}
                          ）
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-[10px] text-slate-500">通过升级、卷轴抄录或 DM 赏赐习得</span>
                  )}
                </div>
                {(character.knownSpells || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(character.knownSpells || []).map((sp) => {
                      const isPrepared = sp.level === 0 || sp.prepared !== false;
                      return (
                      <span
                        key={sp.id}
                        title={
                          prepRule.isPreparedCaster && sp.level > 0
                            ? `${sp.summary}\n点击切换准备状态（当前：${isPrepared ? '已准备' : '未准备'}）`
                            : sp.summary
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition ${
                          isPrepared
                            ? 'border-purple-500/40 bg-purple-950/35 text-purple-100'
                            : 'border-obsidian-700 bg-obsidian-950 text-slate-500 line-through'
                        }`}
                      >
                        {prepRule.isPreparedCaster && sp.level > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!isPrepared && !freeEditAllowed && preparedCount >= prepRule.maxPrepared) {
                                pushToast(
                                  `📖 已达每日法术准备上限（${preparedCount}/${prepRule.maxPrepared}），请先取消准备其他法术！`,
                                  'warn'
                                );
                                return;
                              }
                              updateCharacter((p) => ({
                                ...p,
                                knownSpells: (p.knownSpells || []).map((x) =>
                                  x.id === sp.id ? { ...x, prepared: !isPrepared } : x
                                ),
                              }));
                            }}
                            className={`rounded px-1 text-[9px] font-bold ${
                              isPrepared
                                ? 'bg-emerald-500/25 text-emerald-300'
                                : 'bg-obsidian-800 text-slate-400'
                            }`}
                          >
                            {isPrepared ? '已备' : '未备'}
                          </button>
                        )}
                        <span className="text-[9px] text-purple-300">
                          {sp.level === 0 ? '戏法' : `${sp.level}环`}
                        </span>
                        {sp.name}
                        {sp.ritual && (
                          <span className="rounded bg-sky-500/20 px-1 text-[9px] text-sky-300">
                            仪式
                          </span>
                        )}
                        {freeEditAllowed && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCharacter((p) => ({
                                ...p,
                                knownSpells: (p.knownSpells || []).filter((x) => x.id !== sp.id),
                              }))
                            }
                            className="ml-0.5 text-slate-400 hover:text-rose-400"
                          >
                            ×
                          </button>
                        )}
                      </span>
                      );
                    })}
                  </div>
                )}
              </div>
                );
              })()}
            </div>

            {/* Structured 5e Equipment & Battle Consumables Backpack */}
            <div className={sheetSection === 'gear' || sheetSection === 'all' ? 'space-y-4' : 'hidden'}>
              <EquipmentInventoryPanel />

              {/* Currency + Equipment & Notes */}
              <div className="fantasy-panel rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-gold-300">
                  💰 钱袋总价值：{convertCurrencyToGp5e(character.currency).toFixed(2)} GP
                </span>
                <button
                  type="button"
                  onClick={() => {
                    updateCharacter((p) => ({
                      ...p,
                      currency: consolidateCurrency5e(p.currency),
                    }));
                    pushToast('💰 已按 5e 汇率自动兑换整理钱币', 'gold');
                  }}
                  className="rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-0.5 text-[10px] font-bold text-gold-200 hover:bg-gold-500/25"
                >
                  自动整兑
                </button>
              </div>
              <div className="grid grid-cols-5 gap-2 text-center">
                {(
                  [
                    ['cp', '铜币 CP'],
                    ['sp', '银币 SP'],
                    ['ep', '琥珀 EP'],
                    ['gp', '金币 GP'],
                    ['pp', '铂金 PP'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="rounded-lg border border-obsidian-700 bg-obsidian-950 p-1.5">
                    <div className="text-[10px] text-slate-400">{label}</div>
                    <input
                      type="number"
                      min={0}
                      value={character.currency[key]}
                      onChange={(e) =>
                        updateCharacter((p) => ({
                          ...p,
                          currency: { ...p.currency, [key]: Math.max(0, Number(e.target.value) || 0) },
                        }))
                      }
                      className="w-full bg-transparent text-center font-mono text-sm font-bold text-gold-300 focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">装备与熟练项</label>
                  <textarea
                    rows={4}
                    value={character.equipment}
                    onChange={(e) => updateCharacter((p) => ({ ...p, equipment: e.target.value }))}
                    className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5 text-slate-200 focus:border-gold-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">特性、法术与跑团笔记</label>
                  <textarea
                    rows={4}
                    value={character.featuresAndNotes}
                    onChange={(e) =>
                      updateCharacter((p) => ({ ...p, featuresAndNotes: e.target.value }))
                    }
                    className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5 text-slate-200 focus:border-gold-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <CharacterBuilderModal
        open={builderOpen}
        defaultName={nickname}
        onClose={() => setBuilderOpen(false)}
        onComplete={(sheet) => {
          replaceCharacter(sheet);
          setBuilderOpen(false);
          pushToast(`角色【${sheet.name}】创建完成并已同步到房间！`, 'gold');
        }}
      />
      <LevelUpModal
        open={levelUpOpen}
        onClose={() => setLevelUpOpen(false)}
        character={character}
      />
      <ShortRestModal
        open={shortRestOpen}
        onClose={() => setShortRestOpen(false)}
        character={character}
      />
    </div>
  );
};
