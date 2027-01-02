import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Circle,
  Dices,
  Flame,
  Footprints,
  Heart,
  RotateCcw,
  Shield,
  SkipForward,
  Skull,
  Sparkles,
  Swords,
  Triangle,
  Zap,
} from 'lucide-react';
import {
  ABILITY_LIST,
  calcAbilityMod,
  calcProficiencyBonus,
  calcTokenDistanceFt,
  canCreatureSeeTarget5e,
  checkFreeHandForGrapple5e,
  computeAttackAdvantage5e,
  computeBlessBaneRollModifier5e,
  computeEncumbrancePenalty5e,
  computeEquipmentDerivedStats5e,
  CONDITION_RULES,
  createDefaultTurnEconomy,
  doubleDamageDiceExpression,
  evaluateActionRange5e,
  evaluateArmorProficiencyPenalty5e,
  evaluateCustomBuffModifiers5e,
  evaluateDeathSaveRoll5e,
  evaluateLightAndSight5e,
  evaluateMonsterSpecialBonusDamage5e,
  evaluateOpportunityAttack5e,
  evaluateSneakAttack5e,
  evaluateSpellScrollUsability5e,
  evaluateUnderwaterCombat5e,
  extractSingleWeaponDie5e,
  findTokenForCombatant,
  formatSigned,
  getBarbarianRageDamageBonus,
  getChampionCritThreshold5e,
  getCharacterFeatsAndInvocations5e,
  getCharacterMeleeReachFt,
  getCharacterSkillBonus5e,
  getCrossbowExpertBonusAttack5e,
  getExhaustionEffects5e,
  getMonkUnarmedDamageExpr,
  getPaladinAuraBonus5e,
  getPamBonusAttack5e,
  getPreparedSpellRule5e,
  getRacialPassives5e,
  getSuperiorityDie,
  getTwoWeaponOffhandAttack5e,
  hasMonsterSunlightPenalty5e,
  hasPackTacticsAdvantage5e,
  hasReliableTalent5e,
  hasTotalCover5e,
  inferAttackRangeFt,
  inferMultiattackCount,
  isAttackMagicalOrSilvered5e,
  isTargetFlanked5e,
  isCharacterProficientWithWeapon5e,
  isClassRitualCaster5e,
  isCombatantDead,
  isCombatantIncapacitated,
  parseRangeStringFt,
  resolveMonsterActionTargetSpec,
  resolveMonsterStatBlock,
  resolveSpellMeta5e,
  resolveWeaponAttackProfile5e,
  spellRequiresSight5e,
  SRD_SPELLS,
  SRD_WILD_SHAPE_BEASTS,
  validateBonusActionSpellRule5e,
  validateGrappleOrShoveSize5e,
  validateManualTargets5e,
  validateTargetDisposition5e,
  WEAPON_PROPERTY_LABELS,
  type ActionCostType,
  type AdvantageMode,
  type AoeTemplateGeometry,
  type CharacterAttack,
  type CharacterSpell,
  type ClassResource,
  type Combatant,
  type ConditionTag,
  type CoverLevel,
  type InventoryItem,
  type MonsterAction,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { PendingActionStrip, TargetSelectorBar } from './CombatResolutionStrip';
import { RichTooltip } from '../common/RichTooltip';
import { FloatingPortalMenu } from '../common/FloatingPortalMenu';

const SPELL_LEVELS: SpellLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function actionCostBadge(cost?: ActionCostType): { label: string; cls: string } {
  if (cost === 'bonus') return { label: '附赠', cls: 'bg-amber-500/25 text-amber-300 border-amber-400/50' };
  if (cost === 'reaction') return { label: '反应', cls: 'bg-purple-500/25 text-purple-200 border-purple-400/50' };
  if (cost === 'free') return { label: '免费', cls: 'bg-slate-700/60 text-slate-300 border-slate-500/40' };
  return { label: '动作', cls: 'bg-emerald-500/25 text-emerald-300 border-emerald-400/50' };
}

export const CombatTurnDock: React.FC = () => {
  const {
    combat,
    battleMap,
    houseRules,
    role,
    clientId,
    nickname,
    character,
    updateCharacter,
    characterBuilt,
    consumeInventoryItem,
    setDmOverrideTargetId,
    rollDice,
    defaultAdvantage,
    critAttackIds,
    setCritAttack,
    inspectedMonsterId,
    setInspectedMonsterId,
    selectedTargetId,
    selectedTargetIds,
    pendingHitAttack,
    setPendingHitAttack,
    setActiveStrikeQueue,
    activeCombatBuffs,
    setActiveCombatBuffs,
    setAoePlacement,
    setPendingTeleport,
    oaWindow,
    setOaWindow,
    reactionWindow,
    setReactionWindow,
    absorbElementsCharge,
    setAbsorbElementsCharge,
    deathSaveRolledThisTurn,
    setDeathSaveRolledThisTurn,
    sneakAttackUsedThisTurn,
    usedLightMainhandAttackThisTurn,
    setUsedLightMainhandAttackThisTurn,
    toggleWeaponGrip,
    toggleFinesseAbility,
    revertWildShape,
    bardicInspirationDie,
    bardicInspirationArmed,
    setBardicInspirationArmed,
    standUpFromProne,
    spendTurnEconomy,
    extraAttacksRemaining,
    canAffordMyAction,
    tryConsumeMyAction,
    triggerClassResource,
    canAffordFeatureAction,
    triggerFeatureAction,
    pushToast,
    setActiveTab,
  } = useVttStore(
    useShallow((s) => ({
      combat: s.combat,
      battleMap: s.battleMap,
      houseRules: s.houseRules,
      role: s.role,
      clientId: s.clientId,
      nickname: s.nickname,
      character: s.character,
      updateCharacter: s.updateCharacter,
      characterBuilt: s.characterBuilt,
      consumeInventoryItem: s.consumeInventoryItem,
      setDmOverrideTargetId: s.setDmOverrideTargetId,
      rollDice: s.rollDice,
      defaultAdvantage: s.defaultAdvantage,
      critAttackIds: s.critAttackIds,
      setCritAttack: s.setCritAttack,
      inspectedMonsterId: s.inspectedMonsterId,
      setInspectedMonsterId: s.setInspectedMonsterId,
      selectedTargetId: s.selectedTargetId,
      selectedTargetIds: s.selectedTargetIds,
      pendingHitAttack: s.pendingHitAttack,
      setPendingHitAttack: s.setPendingHitAttack,
      setActiveStrikeQueue: s.setActiveStrikeQueue,
      activeCombatBuffs: s.activeCombatBuffs,
      setActiveCombatBuffs: s.setActiveCombatBuffs,
      setAoePlacement: s.setAoePlacement,
      setPendingTeleport: s.setPendingTeleport,
      oaWindow: s.oaWindow,
      setOaWindow: s.setOaWindow,
      reactionWindow: s.reactionWindow,
      setReactionWindow: s.setReactionWindow,
      absorbElementsCharge: s.absorbElementsCharge,
      setAbsorbElementsCharge: s.setAbsorbElementsCharge,
      deathSaveRolledThisTurn: s.deathSaveRolledThisTurn,
      setDeathSaveRolledThisTurn: s.setDeathSaveRolledThisTurn,
      sneakAttackUsedThisTurn: s.sneakAttackUsedThisTurn,
      usedLightMainhandAttackThisTurn: s.usedLightMainhandAttackThisTurn,
      setUsedLightMainhandAttackThisTurn: s.setUsedLightMainhandAttackThisTurn,
      toggleWeaponGrip: s.toggleWeaponGrip,
      toggleFinesseAbility: s.toggleFinesseAbility,
      revertWildShape: s.revertWildShape,
      bardicInspirationDie: s.bardicInspirationDie,
      bardicInspirationArmed: s.bardicInspirationArmed,
      setBardicInspirationArmed: s.setBardicInspirationArmed,
      standUpFromProne: s.standUpFromProne,
      spendTurnEconomy: s.spendTurnEconomy,
      extraAttacksRemaining: s.extraAttacksRemaining,
      canAffordMyAction: s.canAffordMyAction,
      tryConsumeMyAction: s.tryConsumeMyAction,
      triggerClassResource: s.triggerClassResource,
      canAffordFeatureAction: s.canAffordFeatureAction,
      triggerFeatureAction: s.triggerFeatureAction,
      pushToast: s.pushToast,
      setActiveTab: s.setActiveTab,
    }))
  );

  const [collapsed, setCollapsed] = useState(false);
  const [plTab, setPlTab] = useState<'actions' | 'spells' | 'items' | 'resources'>('actions');
  const [dmTab, setDmTab] = useState<'actions' | 'statblock'>('actions');
  const [spellCastLevels, setSpellCastLevels] = useState<Record<string, SpellLevel>>({});
  const [powerAttackOn, setPowerAttackOn] = useState(false);
  const [layOnHandsAmt, setLayOnHandsAmt] = useState(5);
  const [plReadyChoiceId, setPlReadyChoiceId] = useState<string>('');
  const [dmReadyAtkByMon, setDmReadyAtkByMon] = useState<Record<string, string>>({});
  const [activeMetamagic, setActiveMetamagic] = useState<
    'quicken' | 'twin' | 'distant' | 'empowered' | 'careful' | 'subtle' | null
  >(null);
  const [readyDraftOpen, setReadyDraftOpen] = useState(false);
  const [readyTriggerNote, setReadyTriggerNote] = useState('');
  const [readyLeveledSpellId, setReadyLeveledSpellId] = useState('');
  const [usedLoadingThisTurn, setUsedLoadingThisTurn] = useState(false);
  const [usedAttackThisTurn, setUsedAttackThisTurn] = useState(false);
  const [warCasterSpellId, setWarCasterSpellId] = useState('');
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const moreActionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [metamagicMenuOpen, setMetamagicMenuOpen] = useState(false);
  const metamagicBtnRef = useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    setUsedLoadingThisTurn(false);
    setUsedAttackThisTurn(false);
    setActiveMetamagic(null);
  }, [combat.round, combat.activeTurnIndex]);

  const socket = getSocket();

  const activeCombatant: Combatant | undefined =
    combat.activeTurnIndex >= 0 ? combat.combatants[combat.activeTurnIndex] : undefined;

  const inspectedMonster =
    role === 'DM' && inspectedMonsterId
      ? combat.combatants.find(
          (c) => c.id === inspectedMonsterId && (c.type === 'monster' || c.type === 'npc')
        )
      : undefined;

  const myPcCombatant =
    combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId) ||
    combat.combatants.find(
      (c) => c.type === 'pc' && (c.name === character.name || c.name === nickname)
    );

  const activeSaveBatch = useVttStore((s) => s.activeSaveBatch);
  const activeStrikeQueue = useVttStore((s) => s.activeStrikeQueue);

  if (!activeCombatant && !inspectedMonster) {
    if (pendingHitAttack || activeSaveBatch || activeStrikeQueue) {
      return (
        <div className="shrink-0 border-t-2 border-gold-500/60 bg-obsidian-950 text-xs shadow-2xl">
          <PendingActionStrip />
        </div>
      );
    }
    return null;
  }

  const targetMonster =
    role === 'DM'
      ? inspectedMonster ||
        (activeCombatant && (activeCombatant.type === 'monster' || activeCombatant.type === 'npc')
          ? activeCombatant
          : undefined)
      : undefined;

  const isMyPcTurn = Boolean(
    activeCombatant &&
      myPcCombatant &&
      activeCombatant.id === myPcCombatant.id
  );

  // Shared DM Monster Opportunity Attack Handler & Banner (visible in both Mode A and Mode B during PL turns!)
  const dmEligibleOaMonsters =
    role === 'DM' && oaWindow
      ? combat.combatants.filter(
          (c) =>
            c.type === 'monster' &&
            oaWindow.eligibleCombatantIds.includes(c.id) &&
            !isCombatantIncapacitated(c.conditions, c.hp).incapacitated &&
            !c.conditions.includes('失明') &&
            (c.turnEconomy?.reactions ?? 1) > 0
        )
      : [];

  const handleDmMonsterOpportunityAttack = async (monster: Combatant, targetId: string) => {
    const incap = isCombatantIncapacitated(monster.conditions, monster.hp);
    if (incap.incapacitated) {
      pushToast(`🚫 【${monster.name}】${incap.reason}，无法借机攻击`, 'error');
      return;
    }
    if (monster.conditions.includes('失明')) {
      pushToast(`🚫 【${monster.name}】处于失明状态，无法借机攻击`, 'error');
      return;
    }
    const monEco = monster.turnEconomy || createDefaultTurnEconomy(monster.statBlock?.speed || 30);
    if (monEco.reactions <= 0) {
      pushToast(`🚫 【${monster.name}】本轮反应已用尽`, 'error');
      return;
    }
    const targetCmb = combat.combatants.find((c) => c.id === targetId);
    if (!targetCmb) return;

    const monSb = resolveMonsterStatBlock(monster);
    const meleeAct =
      monSb.actions.find(
        (a) => a.attackBonus !== undefined && parseRangeStringFt(a.range, 'melee').kind === 'melee'
      ) || monSb.actions.find((a) => a.attackBonus !== undefined);
    if (!meleeAct || meleeAct.attackBonus === undefined) {
      pushToast(`【${monster.name}】没有可用的近战攻击动作`, 'warn');
      return;
    }

    spendTurnEconomy(monster.id, 'reaction', -1);
    setOaWindow(null);

    const packAdv = hasPackTacticsAdvantage5e({
      attacker: monster,
      target: targetCmb,
      battleMap,
      combatants: combat.combatants,
    });
    const condEval = computeAttackAdvantage5e({
      attackerConditions: monster.conditions,
      targetConditions: targetCmb.conditions,
      attackerSensesText: monster.statBlock?.senses,
      targetSensesText: targetCmb.statBlock?.senses,
      isMelee: true,
      distanceFt: monster.meleeReachFt || 5,
      userOverride:
        defaultAdvantage !== 'normal' ? defaultAdvantage : packAdv ? 'advantage' : undefined,
    });

    const entry = await rollDice({
      expression: `1d20${formatSigned(meleeAct.attackBonus)}`,
      label: `借机攻击 · ${meleeAct.name}命中检定`,
      advantage: condEval.mode,
      senderOverride: monster.name,
      consumeInspiration: false,
      meta: {
        isAttack: true,
        targetCombatantId: targetCmb.id,
        attackAutoCrit: condEval.autoCritOnHit,
        conditionAdvNote:
          [condEval.summary, packAdv ? '集群战术优势' : ''].filter(Boolean).join(' | ') ||
          undefined,
      },
    });

    if (entry?.roll && meleeAct.damageExpr) {
      const outcome: 'hit' | 'miss' = entry.meta?.attackHit ? 'hit' : 'miss';
      setPendingHitAttack({
        id: `ph-moa-${Date.now()}`,
        actorKind: 'monster',
        actorId: monster.id,
        actorName: monster.name,
        attackId: meleeAct.id,
        attackName: `借机攻击 · ${meleeAct.name}`,
        targetId: targetCmb.id,
        targetName: targetCmb.name,
        outcome,
        rollTotal: entry.roll.total,
        attackBonus: meleeAct.attackBonus,
        isCrit: Boolean(entry.roll.isCritSuccess),
        isAutoCrit: outcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: meleeAct.damageExpr,
        damageType: meleeAct.damageType || '物理',
        bonusDamageExpr: meleeAct.bonusDamageExpr,
        bonusDamageType: meleeAct.bonusDamageType,
        lifesteal: meleeAct.lifesteal,
        reduceMaxHpOnFail: meleeAct.reduceMaxHpOnFail,
        forcedMoveFt: meleeAct.forcedMoveFt,
        isWeaponAttack: true,
        isMelee: true,
        saveAbility: meleeAct.saveAbility,
        saveDc: meleeAct.saveDc,
        saveHalfOnSuccess: meleeAct.saveHalfOnSuccess,
        applyConditionOnFail: meleeAct.applyConditionOnFail as ConditionTag | undefined,
        autoApplyConditionOnHit: meleeAct.autoApplyConditionOnHit as ConditionTag | undefined,
        extraSaveDamageExpr: meleeAct.extraSaveDamageExpr,
        extraSaveDamageType: meleeAct.extraSaveDamageType,
      });
      if (outcome === 'miss') {
        pushToast(`❌ 【${monster.name}】借机攻击未命中【${targetCmb.name}】AC`, 'info');
      }
    }
  };

  const dmOaBanner =
    role === 'DM' && oaWindow && dmEligibleOaMonsters.length > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-400/50 bg-crimson-950/75 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 text-rose-100">
          <Swords className="h-4 w-4 text-gold-300 animate-bounce" />
          <span className="font-bold">
            ⚡ 怪物借机攻击触发！【{oaWindow.moverName}】未撤离便离开怪物近战触及！
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {dmEligibleOaMonsters.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleDmMonsterOpportunityAttack(m, oaWindow.moverCombatantId)}
              className="rounded-lg bg-gradient-to-r from-rose-500 to-gold-500 px-3 py-1 font-extrabold text-obsidian-950 shadow hover:brightness-110"
            >
              ⚔️ {m.name} 借机攻击 [反应]
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOaWindow(null)}
            className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1 text-slate-300 hover:text-white"
          >
            放弃
          </button>
        </div>
      </div>
    ) : null;

  // Shared DM Off-Turn Monster Ready Reaction & Boss Legendary Actions Executor (works during PL turns!)
  const handleDmMonsterOffTurnTrigger = async (
    monster: Combatant,
    act: MonsterAction,
    mode: 'ready' | 'legendary',
    legendaryCost = 1
  ) => {
    const incap = isCombatantIncapacitated(monster.conditions, monster.hp);
    if (incap.incapacitated || (monster.hp ?? 0) <= 0) {
      pushToast(`🚫 【${monster.name}】无法行动`, 'error');
      return;
    }

    // Target resolution: use locked target, or default to currently active PC during PL turn!
    const fallbackPc =
      activeCombatant && activeCombatant.type === 'pc' && (activeCombatant.hp ?? 0) > 0
        ? activeCombatant
        : combat.combatants.find((c) => c.type === 'pc' && (c.hp ?? 0) > 0);
    const chosenTarget =
      (selectedTargetId ? combat.combatants.find((c) => c.id === selectedTargetId) : undefined) ||
      fallbackPc;

    if (act.saveAbility && act.saveDc && act.targetSpec?.mode === 'aoe') {
      if (mode === 'legendary') {
        const ack = await new Promise<{ ok: boolean; error?: string }>((res) =>
          socket.emit(
            'combat:use-legendary-action',
            { combatantId: monster.id, cost: legendaryCost, actionName: act.name },
            res
          )
        );
        if (!ack?.ok) {
          pushToast(ack?.error || '传奇动作点不足', 'error');
          return;
        }
      } else {
        socket.emit('combat:trigger-ready', { combatantId: monster.id });
      }
      const pcTargets = combat.combatants
        .filter((c) => c.type === 'pc' && (c.hp ?? 0) > 0)
        .map((c) => c.id);
      const targetIds = selectedTargetIds.length > 0 ? selectedTargetIds : pcTargets;
      if (targetIds.length > 0) {
        socket.emit('combat:initiate-save', {
          sourceName: monster.name,
          effectName: act.name,
          targetCombatantIds: targetIds,
          saveAbility: act.saveAbility,
          saveDc: act.saveDc,
          damageExpr: act.damageExpr,
          damageType: act.damageType,
          saveHalfOnSuccess: act.saveHalfOnSuccess !== false,
          applyConditionOnFail: act.applyConditionOnFail as ConditionTag | undefined,
        });
      }
      return;
    }

    if (!chosenTarget) {
      pushToast('请先在先攻表或地图中锁定 1 名攻击目标', 'warn');
      return;
    }
    const parsedRange = parseRangeStringFt(
      act.range,
      act.range && /远程|箭|弓|弩|投掷|射/.test(act.range) ? 'ranged' : 'melee'
    );
    const rangeRes = evaluateActionRange5e({
      attacker: monster,
      target: chosenTarget,
      battleMap,
      combatants: combat.combatants,
      range: parsedRange,
      isAttackRoll: act.attackBonus !== undefined,
    });
    if (rangeRes.status === 'out_of_range') {
      pushToast(`🚫 【${monster.name}·${act.name}】超出射程：${rangeRes.reason}`, 'error');
      return;
    }

    if (mode === 'ready') {
      const monEco = monster.turnEconomy || createDefaultTurnEconomy(monster.statBlock?.speed || 30);
      if (monEco.reactions <= 0) {
        pushToast(`🚫 【${monster.name}】本轮反应已用尽`, 'error');
        return;
      }
      socket.emit('combat:trigger-ready', { combatantId: monster.id });
    } else {
      const ack = await new Promise<{ ok: boolean; error?: string }>((res) =>
        socket.emit(
          'combat:use-legendary-action',
          { combatantId: monster.id, cost: legendaryCost, actionName: act.name },
          res
        )
      );
      if (!ack?.ok) {
        pushToast(ack?.error || '传奇动作点不足', 'error');
        return;
      }
    }

    if (act.attackBonus === undefined) return;
    const isMelee = parsedRange.kind === 'melee';
    const packAdv = hasPackTacticsAdvantage5e({
      attacker: monster,
      target: chosenTarget,
      battleMap,
      combatants: combat.combatants,
    });
    const helpAdv = Boolean(chosenTarget.helpedBy && chosenTarget.helpedBy.bySide === 'monster');
    const hiddenAdv = monster.hiddenStealth !== undefined;
    const exhDis = (monster.exhaustion || 0) >= 3;
    const condEval = computeAttackAdvantage5e({
      attackerConditions: monster.conditions,
      targetConditions: chosenTarget.conditions,
      attackerSensesText: monster.statBlock?.senses,
      targetSensesText: chosenTarget.statBlock?.senses,
      isMelee,
      distanceFt: rangeRes.distanceFt,
      rangeDisadvantageReason:
        [rangeRes.status === 'disadvantage' ? rangeRes.reason : '', exhDis ? '力竭 3+ 级攻击劣势' : '']
          .filter(Boolean)
          .join('；') || undefined,
      userOverride:
        defaultAdvantage !== 'normal'
          ? defaultAdvantage
          : packAdv || helpAdv || hiddenAdv
            ? 'advantage'
            : undefined,
    });

    const prefix = mode === 'ready' ? '预备反应' : '传奇动作';
    const entry = await rollDice({
      expression: `1d20${formatSigned(act.attackBonus)}`,
      label: `${prefix} · ${act.name}命中检定`,
      advantage: condEval.mode,
      senderOverride: monster.name,
      consumeInspiration: false,
      meta: {
        isAttack: true,
        targetCombatantId: chosenTarget.id,
        attackAutoCrit: condEval.autoCritOnHit,
        conditionAdvNote:
          [
            condEval.summary,
            packAdv ? '集群战术优势' : '',
            helpAdv ? '协助优势' : '',
            hiddenAdv ? '隐匿优势' : '',
            exhDis ? '力竭劣势' : '',
          ]
            .filter(Boolean)
            .join(' | ') || undefined,
      },
    });

    if (entry?.roll && act.damageExpr) {
      const outcome: 'hit' | 'miss' = entry.meta?.attackHit ? 'hit' : 'miss';
      setPendingHitAttack({
        id: `ph-dmot-${Date.now()}`,
        actorKind: 'monster',
        actorId: monster.id,
        actorName: monster.name,
        attackId: act.id,
        attackName: `${prefix} · ${act.name}`,
        targetId: chosenTarget.id,
        targetName: chosenTarget.name,
        outcome,
        rollTotal: entry.roll.total,
        isCrit: Boolean(entry.roll.isCritSuccess),
        isAutoCrit: outcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: act.damageExpr,
        damageType: act.damageType || '物理',
        bonusDamageExpr: act.bonusDamageExpr,
        bonusDamageType: act.bonusDamageType,
        lifesteal: act.lifesteal,
        isWeaponAttack: true,
        isMelee,
        autoApplyConditionOnHit: act.autoApplyConditionOnHit as ConditionTag | undefined,
        saveAbility: act.saveAbility,
        saveDc: act.saveDc,
        applyConditionOnFail: act.applyConditionOnFail as ConditionTag | undefined,
        extraSaveDamageExpr: act.extraSaveDamageExpr,
        extraSaveDamageType: act.extraSaveDamageType,
        reduceMaxHpOnFail: act.reduceMaxHpOnFail,
        forcedMoveFt: act.forcedMoveFt,
      });
      if (outcome === 'miss') {
        pushToast(`❌ 【${monster.name}】${prefix}未命中【${chosenTarget.name}】AC`, 'info');
      }
    }
  };

  const dmReadiedMonsters =
    role === 'DM' && combat.activeTurnIndex >= 0
      ? combat.combatants.filter(
          (c) =>
            (c.type === 'monster' || c.type === 'npc') &&
            c.id !== activeCombatant?.id &&
            c.readiedAction &&
            (c.hp ?? 0) > 0 &&
            !isCombatantIncapacitated(c.conditions, c.hp).incapacitated &&
            (c.turnEconomy?.reactions ?? 1) > 0
        )
      : [];

  const dmLegendaryBosses =
    role === 'DM' && combat.activeTurnIndex >= 0
      ? combat.combatants.filter(
          (c) =>
            c.type === 'monster' &&
            c.id !== activeCombatant?.id &&
            c.legendaryActions &&
            c.legendaryActions.current > 0 &&
            (c.hp ?? 0) > 0 &&
            !isCombatantIncapacitated(c.conditions, c.hp).incapacitated
        )
      : [];

  const dmLairAction =
    role === 'DM' && combat.activeTurnIndex >= 0 && combat.lairAction?.enabled
      ? combat.lairAction
      : null;

  const dmReadyAndLegendaryBanner =
    role === 'DM' && (dmReadiedMonsters.length > 0 || dmLegendaryBosses.length > 0 || dmLairAction) ? (
      <div className="flex flex-wrap items-center gap-2 border-b border-gold-500/40 bg-amber-950/45 px-4 py-1.5 text-xs">
        {dmLairAction && (
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-950/70 px-2 py-1">
            <span className="font-bold text-amber-200">
              🌋 巢穴动作 · {dmLairAction.name}
            </span>
            {dmLairAction.saveAbility && dmLairAction.saveDc ? (
              <button
                type="button"
                onClick={() => {
                  const targets =
                    selectedTargetIds.length > 0
                      ? selectedTargetIds
                      : combat.combatants
                          .filter((c) => c.type === 'pc' && (c.hp ?? 0) > 0)
                          .map((c) => c.id);
                  if (targets.length === 0) {
                    pushToast('请先锁定目标或拉入在线 PL 到先攻表', 'warn');
                    return;
                  }
                  socket.emit('combat:initiate-save', {
                    sourceName: `巢穴 · ${dmLairAction.name}`,
                    effectName: dmLairAction.name,
                    targetCombatantIds: targets,
                    saveAbility: dmLairAction.saveAbility,
                    saveDc: dmLairAction.saveDc,
                    damageExpr: dmLairAction.damageExpr,
                    damageType: dmLairAction.damageType || '火焰',
                    saveHalfOnSuccess: dmLairAction.saveHalfOnSuccess !== false,
                    applyConditionOnFail: dmLairAction.applyConditionOnFail,
                  });
                  pushToast(`🌋 已对 ${targets.length} 个目标触发巢穴动作【${dmLairAction.name}】！`, 'gold');
                }}
                title={dmLairAction.description || '点击对当前锁定目标（或全体存活 PC）发起巢穴豁免'}
                className="rounded-md bg-gradient-to-r from-amber-500 to-orange-500 px-2 py-0.5 text-[11px] font-extrabold text-obsidian-950 hover:brightness-110"
              >
                ⚡ 触发豁免 (DC {dmLairAction.saveDc}
                {dmLairAction.damageExpr ? ` · ${dmLairAction.damageExpr}` : ''})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  socket.emit('log:system-note', {
                    title: `🌋 巢穴动作 · ${dmLairAction.name}`,
                    content: dmLairAction.description || `首领触发了巢穴动作【${dmLairAction.name}】！`,
                  });
                  pushToast(`🌋 已播报巢穴动作【${dmLairAction.name}】`, 'gold');
                }}
                className="rounded-md border border-amber-400/60 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-100 hover:bg-amber-500/35"
              >
                📢 播报发动
              </button>
            )}
          </div>
        )}
        {dmReadiedMonsters.map((m) => {
          const msb = resolveMonsterStatBlock(m);
          const atkList = msb.actions.filter((a) => a.attackBonus !== undefined || (a.saveAbility && a.saveDc));
          const chosenAct =
            atkList.find((a) => a.id === dmReadyAtkByMon[m.id]) || atkList[0];
          if (!chosenAct) return null;
          return (
            <div
              key={`rdy-${m.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400/60 bg-obsidian-950/90 px-2 py-1"
            >
              <span className="font-bold text-gold-300">⏳ {m.name}</span>
              {atkList.length > 1 && (
                <select
                  value={chosenAct.id}
                  onChange={(e) =>
                    setDmReadyAtkByMon((prev) => ({ ...prev, [m.id]: e.target.value }))
                  }
                  className="rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-gold-400 focus:outline-none"
                >
                  {atkList.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => handleDmMonsterOffTurnTrigger(m, chosenAct, 'ready')}
                className="rounded-md bg-gradient-to-r from-gold-500 to-amber-400 px-2.5 py-0.5 text-[11px] font-extrabold text-obsidian-950 hover:brightness-110"
              >
                ⚡ 触发{atkList.length <= 1 ? ` ${chosenAct.name}` : ''} [反应]
              </button>
            </div>
          );
        })}

        {dmLegendaryBosses.map((boss) => {
          const bsb = resolveMonsterStatBlock(boss);
          const laList =
            bsb.legendaryActions && bsb.legendaryActions.length > 0
              ? bsb.legendaryActions
              : bsb.actions
                  .filter((a) => a.attackBonus !== undefined)
                  .slice(0, 2)
                  .map((a) => ({ ...a, legendaryCost: 1 }));
          return (
            <div
              key={`la-${boss.id}`}
              className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-purple-400/60 bg-purple-950/60 px-2 py-1"
            >
              <span className="font-bold text-purple-200">
                👑 {boss.name} 传奇动作 ({boss.legendaryActions!.current}/{boss.legendaryActions!.max})
              </span>
              {laList.map((la) => {
                const cost = la.legendaryCost || 1;
                const canAffordLa = boss.legendaryActions!.current >= cost;
                return (
                  <button
                    key={la.id}
                    type="button"
                    disabled={!canAffordLa}
                    onClick={() => handleDmMonsterOffTurnTrigger(boss, la, 'legendary', cost)}
                    title={la.description}
                    className="rounded-md border border-purple-400/60 bg-purple-600/35 px-2 py-0.5 text-[11px] font-bold text-purple-100 hover:bg-purple-500/50 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {la.name} ({cost}点)
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    ) : null;

  // ==========================================================
  // MODE A: DM MONSTER STAT BLOCK & FULL 5E ACTION DOCK
  // ==========================================================
  if (role === 'DM' && targetMonster) {
    // Always resolve a rich 5e StatBlock even for custom or legacy monsters
    const sb = resolveMonsterStatBlock(targetMonster);
    const eco = targetMonster.turnEconomy || createDefaultTurnEconomy(sb.speed || 30);
    const isActiveTurn = activeCombatant?.id === targetMonster.id;
    const monsterDead = (targetMonster.hp ?? 0) <= 0;
    const monsterIncap = isCombatantIncapacitated(targetMonster.conditions, targetMonster.hp);
    const primaryMelee =
      sb.actions.find(
        (a) => a.attackBonus !== undefined && parseRangeStringFt(a.range, 'melee').kind === 'melee'
      ) || sb.actions.find((a) => a.attackBonus !== undefined) || sb.actions[0];
    const multiLeft = targetMonster.multiattackRemaining || 0;
    const primaryTarget = selectedTargetId
      ? combat.combatants.find((c) => c.id === selectedTargetId)
      : undefined;

    const getMonsterActionRangeCheck = (act: MonsterAction) => {
      if (!primaryTarget) return { status: 'no_tokens' as const };
      const parsed = parseRangeStringFt(
        act.range,
        act.range && /远程|锥|球|线/.test(act.range) ? 'ranged' : 'melee'
      );
      return evaluateActionRange5e({
        attacker: targetMonster,
        target: primaryTarget,
        battleMap,
        combatants: combat.combatants,
        range: parsed,
        isAttackRoll: act.attackBonus !== undefined,
      });
    };

    const canMonsterAfford = (act: MonsterAction | ActionCostType): boolean => {
      if (monsterDead || monsterIncap.incapacitated) return false;
      const cost = typeof act === 'string' ? act : act.actionCost;
      if (!isActiveTurn && combat.activeTurnIndex >= 0 && cost !== 'reaction' && cost !== 'free') {
        return false;
      }
      const isWeaponAtk = typeof act !== 'string' && act.attackBonus !== undefined;
      if (cost === 'free') return true;
      if (cost === 'bonus') return eco.bonusActions > 0;
      if (cost === 'reaction') return eco.reactions > 0;
      if (isWeaponAtk && multiLeft > 0) return true;
      return eco.actions > 0;
    };

    const spendMonsterCost = (act: MonsterAction | ActionCostType): boolean => {
      if (monsterDead) {
        pushToast(`💀 【${targetMonster.name}】已阵亡（0 HP），无法执行任何行动！`, 'error');
        return false;
      }
      if (monsterIncap.incapacitated) {
        pushToast(`🚫 【${targetMonster.name}】${monsterIncap.reason}，无法执行行动！`, 'error');
        return false;
      }
      const cost = typeof act === 'string' ? act : act.actionCost;
      if (!isActiveTurn && combat.activeTurnIndex >= 0 && cost !== 'reaction') {
        pushToast(`⏳ 查阅模式：当前不是【${targetMonster.name}】的回合，仅可使用反应动作！`, 'warn');
        return false;
      }
      const isWeaponAtk = typeof act !== 'string' && act.attackBonus !== undefined;
      if (cost === 'free') return true;
      if (cost === 'bonus') {
        if (eco.bonusActions <= 0) {
          pushToast('🚫 该怪物本回合附赠动作已用尽（可点橙三角手动恢复）', 'error');
          return false;
        }
        spendTurnEconomy(targetMonster.id, 'bonus', -1);
        return true;
      }
      if (cost === 'reaction') {
        if (eco.reactions <= 0) {
          pushToast('🚫 该怪物本轮反应已用尽（可点紫反应图标手动恢复）', 'error');
          return false;
        }
        spendTurnEconomy(targetMonster.id, 'reaction', -1);
        return true;
      }
      if (isWeaponAtk && multiLeft > 0) {
        socket.emit('combat:set-turn-flags', {
          combatantId: targetMonster.id,
          multiattackRemaining: Math.max(0, multiLeft - 1),
        });
        return true;
      }
      if (eco.actions <= 0) {
        pushToast('🚫 该怪物本回合标准动作已用尽（多重攻击可先点多重攻击或点绿点恢复）', 'error');
        return false;
      }
      spendTurnEconomy(targetMonster.id, 'action', -1);
      return true;
    };

    // Resolve lowest available spell slot level >= minLevel (5e allows casting lower-level spells using higher-level slots!)
    const findMonsterAvailableSlotLevel = (minLevel?: number): number | null => {
      if (!minLevel || minLevel < 1) return null;
      const slots = targetMonster.monsterSpellSlots;
      if (!slots || Object.keys(slots).length === 0) return minLevel;
      const levels = Object.keys(slots)
        .map(Number)
        .filter((lv) => lv >= minLevel)
        .sort((a, b) => a - b);
      for (const lv of levels) {
        const sl = slots[lv];
        if (sl && sl.used < sl.max) return lv;
      }
      return null;
    };

    const handleMonsterAttackHit = async (act: MonsterAction, forceMapAoe = false) => {
      const lockedCombatants = selectedTargetIds
        .map((id) => combat.combatants.find((c) => c.id === id))
        .filter((c): c is Combatant => Boolean(c));

      // 1) Recharge lock check (e.g. Dragon Breath 5-6, Giant Spider Web 5-6)
      if (act.rechargeMin && targetMonster.rechargingActions?.[act.id]) {
        pushToast(
          `⏳【${act.name}】尚未充能完毕（下回合开始将自动掷 1d6，掷出 ${act.rechargeMin}+ 恢复）！`,
          'warn'
        );
        return;
      }

      // 2) Spell slot availability check (supports using a higher-level slot when base level is exhausted!)
      const hasMonsterSlotPool = Boolean(
        targetMonster.monsterSpellSlots && Object.keys(targetMonster.monsterSpellSlots).length > 0
      );
      const resolvedSlotLevel =
        act.spellLevel && act.spellLevel >= 1
          ? findMonsterAvailableSlotLevel(act.spellLevel)
          : null;
      if (act.spellLevel && act.spellLevel >= 1 && hasMonsterSlotPool && resolvedSlotLevel === null) {
        pushToast(`🚫 ${targetMonster.name} 的 ${act.spellLevel} 环及更高环法术位均已耗尽！`, 'error');
        return;
      }

      const consumeMonsterSlotAndRecharge = () => {
        if (resolvedSlotLevel && targetMonster.monsterSpellSlots?.[resolvedSlotLevel]) {
          socket.emit('combat:monster-spend-slot', {
            combatantId: targetMonster.id,
            level: resolvedSlotLevel,
            delta: 1,
          });
          if (act.spellLevel && resolvedSlotLevel > act.spellLevel) {
            pushToast(`✨ ${act.spellLevel} 环槽位已空，已自动消耗 ${resolvedSlotLevel} 环法术位施放【${act.name}】`, 'gold');
          }
        }
        if (act.rechargeMin) {
          socket.emit('combat:monster-use-recharge', {
            combatantId: targetMonster.id,
            actionId: act.id,
            expended: true,
          });
        }
      };

      // 3) Temp AC Reaction (e.g. Bandit Captain / Knight Parry +2, Mage / Lich Shield +5)
      if (act.tempAcBonus && act.tempAcBonus > 0) {
        if (!spendMonsterCost(act)) return;
        consumeMonsterSlotAndRecharge();
        socket.emit('combat:set-turn-flags', {
          combatantId: targetMonster.id,
          tempAcBonus: Math.max(targetMonster.tempAcBonus || 0, act.tempAcBonus),
        });
        socket.emit('log:system-note', {
          title: `${targetMonster.name} · ${act.name}`,
          content: `🛡️【${targetMonster.name}】触发【${act.name}】，临时获得 +${act.tempAcBonus} AC（当前有效 AC ${(targetMonster.ac ?? 10) + act.tempAcBonus}，持续至下回合开始）！`,
        });
        pushToast(`🛡️ ${targetMonster.name} 临时 AC +${act.tempAcBonus} 已生效！`, 'gold');
        return;
      }

      // 4) Monster/NPC Healing Spell (e.g. Acolyte / Priest Cure Wounds)
      if (act.healingExpr) {
        const healTarget = primaryTarget || targetMonster;
        const disp = validateTargetDisposition5e({
          actionName: act.name,
          actor: targetMonster,
          target: healTarget,
          disposition: 'ally',
          allowDeadTarget: true,
        });
        if (!disp.ok) {
          pushToast(`🚫 ${disp.reason}`, 'error');
          return;
        }
        if (!spendMonsterCost(act)) return;
        consumeMonsterSlotAndRecharge();
        await rollDice({
          expression: act.healingExpr,
          label: `${act.name} · 治疗`,
          advantage: 'normal',
          senderOverride: targetMonster.name,
          consumeInspiration: false,
          meta: {
            targetCombatantId: healTarget.id,
            applyEffect: 'heal',
          },
        });
        pushToast(`💚 ${targetMonster.name} 对【${healTarget.name}】施放了【${act.name}】！`, 'gold');
        return;
      }

      // 5) Auto-Hit Spell (e.g. Mage Magic Missile)
      if (act.isAutoHit && act.damageExpr) {
        if (lockedCombatants.length > 1) {
          pushToast(`🚫 【${act.name}】请先锁定 1 个目标！`, 'error');
          return;
        }
        if (primaryTarget) {
          const disp = validateTargetDisposition5e({
            actionName: act.name,
            actor: targetMonster,
            target: primaryTarget,
            disposition: 'enemy',
          });
          if (!disp.ok) {
            pushToast(`🚫 ${disp.reason}`, 'error');
            return;
          }
        }
        const rangeCheck = getMonsterActionRangeCheck(act);
        if (rangeCheck.status === 'out_of_range') {
          pushToast(`🚫 超出射程：${rangeCheck.reason}`, 'error');
          return;
        }
        if (!spendMonsterCost(act)) return;
        consumeMonsterSlotAndRecharge();

        // 5e Shield spell grants complete immunity to Magic Missile!
        if (primaryTarget && (primaryTarget.tempAcBonus ?? 0) >= 5 && /魔法飞弹/.test(act.name)) {
          socket.emit('log:system-note', {
            title: `${targetMonster.name} · ${act.name}`,
            content: `🛡️【${primaryTarget.name}】正处于【护盾术】保护中，完全免疫【魔法飞弹】伤害！`,
          });
          pushToast(`🛡️ 【${primaryTarget.name}】的护盾术免疫了魔法飞弹！`, 'info');
          return;
        }
        if (primaryTarget && /魔法飞弹/.test(act.name)) {
          socket.emit('combat:magic-missile-target', {
            targetCombatantId: primaryTarget.id,
            attackerName: targetMonster.name,
          });
        }
        await rollDice({
          expression: act.damageExpr,
          label: `${act.name} · 必中${act.damageType || '力场'}伤害`,
          advantage: 'normal',
          senderOverride: targetMonster.name,
          consumeInspiration: false,
          meta: {
            targetCombatantId: primaryTarget?.id,
            applyEffect: primaryTarget ? 'damage' : undefined,
            damageType: act.damageType || '力场',
          },
        });
        return;
      }

      // Multiattack action: spends 1 Action and unlocks N follow-up weapon attacks!
      const multiCount = inferMultiattackCount(act);
      if (multiCount > 0 && act.attackBonus === undefined) {
        if (!spendMonsterCost('action')) return;
        socket.emit('combat:set-turn-flags', {
          combatantId: targetMonster.id,
          multiattackRemaining: multiCount,
        });
        socket.emit('log:system-note', {
          title: `${targetMonster.name} · ${act.name}`,
          content: `${targetMonster.name} 发动【${act.name}】，本回合解锁 ${multiCount} 次武器攻击！`,
        });
        pushToast(`⚔️ ${targetMonster.name} 多重攻击已解锁 ${multiCount} 次攻击！`, 'gold');
        return;
      }

      const { spec: monSpec, castRangeFt: monRangeFt } = resolveMonsterActionTargetSpec(act);

      // AoE Monster Ability (e.g. Young Red Dragon 30ft Cone Fire Breath, Mage Fireball, Ghost Visage!)
      if (act.saveAbility && act.saveDc && monSpec.mode === 'aoe') {
        const executeBreath = (targetIds: string[]) => {
          if (!spendMonsterCost(act)) return;
          consumeMonsterSlotAndRecharge();
          if (targetIds.length > 0) {
            const inferredCond =
              (act.applyConditionOnFail as ConditionTag | undefined) ||
              (act.description?.includes('倒地')
                ? ('倒地' as ConditionTag)
                : act.description?.includes('麻痹')
                  ? ('麻痹' as ConditionTag)
                  : act.description?.includes('恐慌')
                    ? ('恐慌' as ConditionTag)
                    : act.description?.includes('束缚')
                      ? ('束缚' as ConditionTag)
                      : undefined);
            socket.emit('combat:initiate-save', {
              sourceName: targetMonster.name,
              effectName: act.name,
              targetCombatantIds: targetIds,
              saveAbility: act.saveAbility!,
              saveDc: act.saveDc!,
              damageExpr: act.damageExpr,
              damageType: act.damageType,
              saveHalfOnSuccess: act.saveHalfOnSuccess !== false,
              applyConditionOnFail: inferredCond,
              forcedMoveFt: act.forcedMoveFt,
              reduceMaxHpOnFail: act.reduceMaxHpOnFail,
            });
            pushToast(`🔥 已对 ${targetIds.length} 个目标发起【${act.name}】豁免！`, 'gold');
          } else if (act.damageExpr) {
            rollDice({
              expression: act.damageExpr,
              label: `${act.name}（DC ${act.saveDc} · 范围内无目标）`,
              advantage: 'normal',
              senderOverride: targetMonster.name,
              consumeInspiration: false,
            });
          } else {
            socket.emit('log:system-note', {
              title: `${targetMonster.name} · ${act.name}`,
              content: `${targetMonster.name} 施放了【${act.name}】（DC ${act.saveDc}，当前范围内无受影响目标）。`,
            });
          }
        };

        const hasMapTokens = Boolean(battleMap && battleMap.tokens.length > 0);
        if (hasMapTokens && (forceMapAoe || lockedCombatants.length === 0)) {
          setActiveTab('map');
          setAoePlacement({
            id: `aoe-mon-${Date.now()}`,
            label: `${targetMonster.name} · ${act.name}`,
            shape: monSpec.aoeShape || 'cone',
            sizeFt: monSpec.aoeSizeFt || 30,
            castRangeFt: monRangeFt,
            originMode: monSpec.aoeOrigin || 'self',
            actorCombatantId: targetMonster.id,
            actorName: targetMonster.name,
            excludeCaster: true,
            onConfirm: executeBreath,
          });
          pushToast(`🗺️ 请在战棋地图旋转/定位【${act.name}】范围模板（左键确认 / Esc 取消）`, 'gold');
          return;
        }

        // Manual multi-target geometric check!
        const geoCheck = validateManualTargets5e({
          actionName: act.name,
          attacker: targetMonster,
          targets: lockedCombatants,
          battleMap,
          spec: monSpec,
          castRangeFt: monRangeFt,
        });
        if (!geoCheck.ok) {
          pushToast(`🚫 范围不合法：${geoCheck.reason}`, 'error');
          return;
        }
        executeBreath(selectedTargetIds);
        return;
      }

      // Single-target enforcement for monster weapon attacks!
      if (act.attackBonus !== undefined && lockedCombatants.length > 1) {
        pushToast(`🚫 【${act.name}】为单体攻击，不能同时锁定 ${lockedCombatants.length} 个目标！`, 'error');
        return;
      }

      // Check 5e Range/Reach BEFORE spending resources!
      const rangeCheck = getMonsterActionRangeCheck(act);
      if (rangeCheck.status === 'out_of_range') {
        pushToast(`🚫 超出射程/触及：${rangeCheck.reason}`, 'error');
        return;
      }

      if (!spendMonsterCost(act)) return;
      consumeMonsterSlotAndRecharge();

      if (act.grantMoveFt && act.grantMoveFt > 0 && act.attackBonus !== undefined) {
        spendTurnEconomy(targetMonster.id, 'movement', act.grantMoveFt);
      }

      if (act.attackBonus !== undefined) {
        const parsed = parseRangeStringFt(act.range, 'melee');
        const isMeleeStrike =
          parsed.kind === 'melee' ||
          Boolean(parsed.meleeReachFt && (rangeCheck.distanceFt ?? 5) <= parsed.meleeReachFt);
        const packAdv = hasPackTacticsAdvantage5e({
          attacker: targetMonster,
          target: primaryTarget,
          battleMap,
          combatants: combat.combatants,
        });
        const monsterSide: 'party' | 'monster' = targetMonster.type === 'monster' ? 'monster' : 'party';
        const helpAdv = Boolean(primaryTarget?.helpedBy && primaryTarget.helpedBy.bySide === monsterSide);
        const hiddenAdv = targetMonster.hiddenStealth !== undefined;
        const targetRecklessAdv = Boolean(primaryTarget?.recklessUntilNextTurn);
        const selfRecklessAdv = Boolean(targetMonster.recklessUntilNextTurn && isMeleeStrike);
        const monFlank =
          houseRules.flankingAdvantage && isMeleeStrike && primaryTarget
            ? isTargetFlanked5e({
                attacker: targetMonster,
                target: primaryTarget,
                combatants: combat.combatants,
                battleMap,
              })
            : { flanked: false };
        const monLightEval =
          battleMap && primaryTarget
            ? evaluateLightAndSight5e({
                observerToken: findTokenForCombatant(targetMonster, battleMap.tokens),
                targetToken: findTokenForCombatant(primaryTarget, battleMap.tokens),
                battleMap,
                observerSensesText: targetMonster.statBlock?.senses,
                observerHasSunlightSensitivity: hasMonsterSunlightPenalty5e(targetMonster.statBlock),
              })
            : null;
        // V28: Assassin Assassinate, Hobgoblin Martial Advantage, Bugbear Surprise Attack, Spy Sneak Attack!
        const monSpecial = evaluateMonsterSpecialBonusDamage5e({
          attacker: targetMonster,
          target: primaryTarget,
          combatants: combat.combatants,
          battleMap,
          round: combat.round,
          attackAdvMode: packAdv || monFlank.flanked || helpAdv || hiddenAdv ? 'advantage' : 'normal',
        });
        const monUnderwater = evaluateUnderwaterCombat5e({
          enabled: Boolean(houseRules.underwaterCombat),
          isMelee: isMeleeStrike,
          damageType: act.damageType,
          weaponName: act.name,
          hasSwimSpeed: /游泳|swim/i.test(`${targetMonster.statBlock?.senses || ''} ${targetMonster.statBlock?.traits?.map((t) => t.name).join(' ') || ''}`),
        });
        const monAdvReasons = [
          packAdv ? '集群战术优势' : '',
          monFlank.flanked ? `夹击优势(协同${monFlank.allyName})` : '',
          helpAdv ? '协助干扰优势' : '',
          hiddenAdv ? '隐匿未察觉优势' : '',
          targetRecklessAdv ? '目标鲁莽攻击优势' : '',
          selfRecklessAdv ? '鲁莽攻击优势' : '',
          monSpecial.autoAdvantageReason || '',
          monSpecial.autoCritReason || '',
          monSpecial.extraDamageLabel || '',
        ].filter(Boolean);
        const condEval = computeAttackAdvantage5e({
          attackerConditions: targetMonster.conditions,
          targetConditions: primaryTarget?.conditions,
          attackerSensesText: targetMonster.statBlock?.senses,
          targetSensesText: primaryTarget?.statBlock?.senses,
          isMelee: isMeleeStrike,
          distanceFt: rangeCheck.distanceFt,
          rangeDisadvantageReason:
            [
              rangeCheck.status === 'disadvantage' ? rangeCheck.reason : '',
              monLightEval?.effectivelyBlindedAgainstTarget ? '黑暗无视觉劣势' : '',
              monLightEval?.sunlightDisadvantage ? '日光/日照敏感劣势' : '',
              monUnderwater.meleeDisadvantage ? monUnderwater.reason || '' : '',
            ]
              .filter(Boolean)
              .join('；') || undefined,
          userOverride:
            defaultAdvantage !== 'normal'
              ? defaultAdvantage
              : packAdv ||
                  monFlank.flanked ||
                  helpAdv ||
                  hiddenAdv ||
                  targetRecklessAdv ||
                  selfRecklessAdv ||
                  monSpecial.autoAdvantage
                ? 'advantage'
                : undefined,
        });

        const monBb = computeBlessBaneRollModifier5e(targetMonster.conditions);
        const monBuff = evaluateCustomBuffModifiers5e(targetMonster.customBuffs);
        const monBonusLabels = [monBb.label || '', ...monBuff.attackLabels].filter(Boolean);
        const monEffectiveAdv =
          condEval.mode !== 'normal' ? condEval.mode : monBuff.attackAdvantage || 'normal';
        const entry = await rollDice({
          expression: `1d20${formatSigned(act.attackBonus)}${monBb.exprSuffix}${monBuff.attackExprSuffix}`,
          label: `${act.name} · 命中检定${monBonusLabels.length ? ` (${monBonusLabels.join(' / ')})` : ''}`,
          advantage: monEffectiveAdv,
          senderOverride: targetMonster.name,
          consumeInspiration: false,
          meta: {
            isAttack: true,
            targetCombatantId: selectedTargetId || undefined,
            attackAutoCrit: condEval.autoCritOnHit || monSpecial.autoCritOnHit,
            attackIsMelee: isMeleeStrike,
            attackIsRanged: !isMeleeStrike,
            isMagicalOrSilvered: isAttackMagicalOrSilvered5e(act.name, act.damageType),
            rangeNote: rangeCheck.status === 'disadvantage' ? rangeCheck.reason : undefined,
            conditionAdvNote:
              [condEval.summary, ...monAdvReasons].filter(Boolean).join(' | ') ||
              undefined,
          },
        });

        if (entry?.roll) {
          const hitOutcome: 'hit' | 'miss' | 'untargeted' = !selectedTargetId
            ? 'untargeted'
            : entry.meta?.attackHit
              ? 'hit'
              : 'miss';
          const inferredCond =
            (act.applyConditionOnFail as ConditionTag | undefined) ||
            (act.description?.includes('倒地')
              ? ('倒地' as ConditionTag)
              : act.description?.includes('麻痹')
                ? ('麻痹' as ConditionTag)
                : act.description?.includes('中毒')
                  ? ('中毒' as ConditionTag)
                  : undefined);
          const autoCond = act.autoApplyConditionOnHit as ConditionTag | undefined;

          if (act.damageExpr) {
            setPendingHitAttack({
              id: `ph-${Date.now()}`,
              actorKind: 'monster',
              actorId: targetMonster.id,
              actorName: targetMonster.name,
              attackId: act.id,
              attackName: act.name,
              targetId: selectedTargetId || undefined,
              targetName: primaryTarget?.name,
              outcome: hitOutcome,
              rollTotal: entry.roll.total,
              isCrit: Boolean(entry.roll.isCritSuccess),
              isAutoCrit: hitOutcome === 'hit' && (condEval.autoCritOnHit || monSpecial.autoCritOnHit),
              damageExpr: act.damageExpr,
              damageType: act.damageType || '物理',
              bonusDamageExpr: act.bonusDamageExpr || monSpecial.extraDamageDice,
              bonusDamageType: act.bonusDamageType || (monSpecial.extraDamageDice ? act.damageType || '穿刺' : undefined),
              lifesteal: act.lifesteal,
              reduceMaxHpOnFail: act.reduceMaxHpOnFail,
              forcedMoveFt: act.forcedMoveFt,
              isWeaponAttack: true,
              isMelee: isMeleeStrike,
              saveAbility: act.saveAbility,
              saveDc: act.saveDc,
              saveHalfOnSuccess: act.saveHalfOnSuccess,
              applyConditionOnFail: inferredCond,
              autoApplyConditionOnHit: autoCond,
              extraSaveDamageExpr: act.extraSaveDamageExpr,
              extraSaveDamageType: act.extraSaveDamageType,
            });
          } else if (hitOutcome === 'hit' && autoCond && primaryTarget) {
            socket.emit('combat:apply-target-effect', {
              targetCombatantId: primaryTarget.id,
              kind: 'condition',
              sourceName: targetMonster.name,
              effectName: act.name,
              condition: autoCond,
            });
            pushToast(`🕸️ 【${act.name}】命中【${primaryTarget.name}】，已触发【${autoCond}】结算！`, 'gold');
          }

          if (hitOutcome === 'hit' && (entry.roll.isCritSuccess || condEval.autoCritOnHit)) {
            pushToast(`🔥 ${targetMonster.name} 的【${act.name}】重击命中！请点击上方「掷重击伤害」！`, 'gold');
          } else if (hitOutcome === 'miss') {
            pushToast(`❌ ${targetMonster.name} 的【${act.name}】未命中目标 AC，伤害已锁定`, 'info');
          }
        }
      } else if (/石化凝视|petrifying gaze/i.test(act.name)) {
        if (!primaryTarget) {
          pushToast('🚫 请先锁定 1 名被凝视的目标！', 'error');
          return;
        }
        const isMedusa = /美杜莎|medusa/i.test(targetMonster.name) || (act.saveDc ?? 12) >= 14;
        socket.emit(
          'combat:petrifying-gaze',
          {
            sourceName: targetMonster.name,
            targetCombatantId: primaryTarget.id,
            saveDc: act.saveDc || (isMedusa ? 14 : 12),
            failByFiveInstant: isMedusa,
          },
          (res: { ok: boolean; stage?: number; passed?: boolean; error?: string }) => {
            if (res?.ok) {
              pushToast(
                res.passed
                  ? `✨【${primaryTarget.name}】豁免通过，避开了石化凝视！`
                  : res.stage === 2
                    ? `🗿【${primaryTarget.name}】已彻底【石化】！`
                    : `🪨【${primaryTarget.name}】开始石化（1阶段·束缚）！`,
                'gold'
              );
            }
          }
        );
      } else if (/疗伤术|治疗术|cure wounds/i.test(act.name)) {
        const healTgt = primaryTarget || targetMonster;
        const exprMatch = /(\d+d\d+(?:\s*[+-]\s*\d+)?)/i.exec(act.description || '');
        socket.emit('combat:apply-target-effect', {
          targetCombatantId: healTgt.id,
          kind: 'monster_heal',
          sourceName: targetMonster.name,
          effectName: act.name,
          damageExpr: exprMatch ? exprMatch[1].replace(/\s+/g, '') : '1d8+2',
        });
        pushToast(`💚【${targetMonster.name}】对【${healTgt.name}】施放【${act.name}】！`, 'gold');
      } else if (act.saveAbility && act.saveDc) {
        // Save-First & Multi-Target (AoE) Monster Breath / Special!
        const targets = selectedTargetIds.length > 0 ? selectedTargetIds : [];
        if (targets.length > 0) {
          const inferredCond =
            (act.applyConditionOnFail as ConditionTag | undefined) ||
            (act.description?.includes('倒地')
              ? ('倒地' as ConditionTag)
              : act.description?.includes('麻痹')
                ? ('麻痹' as ConditionTag)
                : act.description?.includes('恐慌')
                  ? ('恐慌' as ConditionTag)
                  : act.description?.includes('魅惑')
                    ? ('魅惑' as ConditionTag)
                    : act.description?.includes('束缚')
                      ? ('束缚' as ConditionTag)
                      : undefined);
          socket.emit('combat:initiate-save', {
            sourceName: targetMonster.name,
            effectName: act.name,
            targetCombatantIds: targets,
            saveAbility: act.saveAbility,
            saveDc: act.saveDc,
            damageExpr: act.damageExpr,
            damageType: act.damageType,
            saveHalfOnSuccess: act.saveHalfOnSuccess !== false,
            applyConditionOnFail: inferredCond,
            forcedMoveFt: act.forcedMoveFt,
            reduceMaxHpOnFail: act.reduceMaxHpOnFail,
          });
          pushToast(`🔥 已对 ${targets.length} 个目标发起【${act.name}】豁免（豁免后统一掷伤）！`, 'gold');
        } else if (act.damageExpr) {
          await rollDice({
            expression: act.damageExpr,
            label: `${act.name}（DC ${act.saveDc} · 未锁定目标）`,
            advantage: 'normal',
            senderOverride: targetMonster.name,
            consumeInspiration: false,
          });
        }
      } else if (act.damageExpr) {
        // Free/Direct Bonus Damage Actions (Hobgoblin Martial Advantage 2d6, Bugbear Surprise 2d6, Spy/Assassin Sneak Attack!)
        await rollDice({
          expression: act.damageExpr,
          label: `${act.name} · 附加${act.damageType || ''}伤害`,
          advantage: 'normal',
          senderOverride: targetMonster.name,
          consumeInspiration: false,
          meta: {
            targetCombatantId: primaryTarget?.id,
            applyEffect: primaryTarget ? 'damage' : undefined,
            damageType: act.damageType || '穿刺',
          },
        });
        pushToast(
          primaryTarget
            ? `⚔️ ${targetMonster.name} 对【${primaryTarget.name}】触发了【${act.name}】！`
            : `🎲 已掷出【${act.name}】伤害（未锁定目标，仅记录日志）`,
          'gold'
        );
      } else if (act.applySelfConditions && act.applySelfConditions.length > 0) {
        // Self-buff actions (e.g. Imp Invisibility -> ['隐形', '专注'])
        const nextConds = Array.from(
          new Set([...targetMonster.conditions, ...(act.applySelfConditions as ConditionTag[])])
        );
        socket.emit('combat:update-combatant', {
          combatantId: targetMonster.id,
          patch: { conditions: nextConds },
        });
        socket.emit('log:system-note', {
          title: `${targetMonster.name} · ${act.name}`,
          content: `✨【${targetMonster.name}】施展【${act.name}】，自身进入【${act.applySelfConditions.join('、')}】状态！`,
        });
        pushToast(`✨ ${targetMonster.name} 已获得【${act.applySelfConditions.join('、')}】！`, 'gold');
      } else if (act.grantDisengage || act.grantMoveFt || /撤离/.test(act.name) || /冲锋/.test(act.name)) {
        const moveAdd = act.grantMoveFt ?? (/冲锋/.test(act.name) ? eco.maxMovement : 0);
        const doDisengage = Boolean(act.grantDisengage || /撤离/.test(act.name));
        if (doDisengage) {
          socket.emit('combat:set-turn-flags', {
            combatantId: targetMonster.id,
            disengaged: true,
          });
        }
        if (moveAdd > 0) {
          spendTurnEconomy(targetMonster.id, 'movement', moveAdd);
        }
        const effects = [
          moveAdd > 0 ? `获得 +${moveAdd} 尺移动力` : '',
          doDisengage ? '本回合移动不触发借机攻击' : '',
        ]
          .filter(Boolean)
          .join('，且');
        socket.emit('log:system-note', {
          title: `${targetMonster.name} · ${act.name}`,
          content: `⚡【${targetMonster.name}】使用【${act.name}】，${effects}！`,
        });
        pushToast(`⚡ ${targetMonster.name}：${effects}！`, 'gold');
      } else if (/躲藏/.test(act.name)) {
        const stealth =
          sb.skills?.find((s) => s.key === 'stealth')?.bonus ??
          calcAbilityMod(sb.abilities.dex);
        socket.emit('combat:hide-action', {
          combatantId: targetMonster.id,
          stealthBonus: stealth,
          label: `${act.name}（隐匿检定）`,
        });
      } else if (/鲁莽/.test(act.name)) {
        socket.emit('combat:set-turn-flags', {
          combatantId: targetMonster.id,
          recklessUntilNextTurn: true,
        });
        socket.emit('log:system-note', {
          title: `${targetMonster.name} · ${act.name}`,
          content: `🔥【${targetMonster.name}】发动【${act.name}】：本回合近战攻击优势，直到其下回合开始所有针对它的攻击均具优势！`,
        });
        pushToast(`🔥 ${targetMonster.name} 已进入鲁莽状态！`, 'gold');
      } else {
        socket.emit('log:system-note', {
          title: `${targetMonster.name} 执行动作`,
          content: `${targetMonster.name} 使用了【${act.name}】${act.description ? `：${act.description}` : ''}`,
        });
      }
    };

    const handleMonsterContested = async (
      kind: 'grapple' | 'shove',
      shoveMode: 'prone' | 'push' = 'prone'
    ) => {
      const actionLabel =
        kind === 'grapple' ? '擒抱' : shoveMode === 'push' ? '推撞击退' : '推撞倒地';
      if (selectedTargetIds.length !== 1 || !primaryTarget) {
        pushToast(`🚫 【${actionLabel}】须先锁定且仅锁定 1 名 5 尺内的敌对目标！`, 'error');
        return;
      }
      const disp = validateTargetDisposition5e({
        actionName: actionLabel,
        actor: targetMonster,
        target: primaryTarget,
        disposition: 'enemy',
        allowDeadTarget: false,
      });
      if (!disp.ok) {
        pushToast(`🚫 ${disp.reason}`, 'error');
        return;
      }
      const sizeCheck = validateGrappleOrShoveSize5e({
        actionName: actionLabel,
        actor: targetMonster,
        target: primaryTarget,
        battleMap,
      });
      if (!sizeCheck.ok) {
        pushToast(`🚫 ${sizeCheck.reason}`, 'error');
        return;
      }
      const rangeRes = evaluateActionRange5e({
        attacker: targetMonster,
        target: primaryTarget,
        battleMap,
        combatants: combat.combatants,
        range: { kind: 'melee', normalFt: 5 },
        isAttackRoll: false,
      });
      if (rangeRes.status === 'out_of_range') {
        pushToast(`🚫 【${actionLabel}】须在 5 尺近战触及内：${rangeRes.reason}`, 'error');
        return;
      }
      if (!spendMonsterCost('action')) return;
      const entry = await rollDice({
        expression: `1d20${formatSigned(monsterAthBonus)}`,
        label:
          kind === 'grapple'
            ? '擒抱对抗 (运动检定)'
            : shoveMode === 'push'
              ? '推撞击退 5尺 (运动对抗)'
              : '推撞倒地 (运动对抗)',
        senderOverride: targetMonster.name,
        consumeInspiration: false,
      });
      if (entry?.roll && primaryTarget) {
        socket.emit('combat:initiate-save', {
          sourceName: targetMonster.name,
          effectName: actionLabel,
          targetCombatantIds: [primaryTarget.id],
          saveAbility: 'str',
          saveDc: entry.roll.total,
          applyConditionOnFail:
            kind === 'grapple' ? '被擒抱' : shoveMode === 'prone' ? '倒地' : undefined,
          contestedKind: kind,
        });
      }
    };

    const monsterAthBonus =
      sb.skills?.find((s) => s.key === 'athletics')?.bonus ?? calcAbilityMod(sb.abilities.str);
    const monsterStealthBonus =
      sb.skills?.find((s) => s.key === 'stealth')?.bonus ?? calcAbilityMod(sb.abilities.dex);

    return (
      <div className="animate-dock-slide-up shrink-0 border-t-2 border-crimson-500/80 bg-gradient-to-b from-obsidian-900 via-obsidian-950 to-black text-xs shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Skull className="h-4 w-4 text-rose-400" />
              <span className="font-fantasy text-sm font-bold text-rose-200">
                {targetMonster.name}
              </span>
              <span className="rounded bg-crimson-900/70 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
                CR {sb.cr}
              </span>
              {isActiveTurn ? (
                <span className="rounded bg-gold-500/25 px-1.5 py-0.5 text-[10px] font-bold text-gold-300 animate-pulse">
                  ▶ 当前怪物回合
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setInspectedMonsterId(null)}
                  className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
                >
                  查阅模式 · 关闭
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono">
              <Heart className="h-3.5 w-3.5 text-rose-400" />
              <span className="font-bold text-white">
                {targetMonster.hp ?? 0}/{targetMonster.maxHp ?? 0}
              </span>
              <Shield className="ml-1 h-3.5 w-3.5 text-sky-400" />
              <span className="text-sky-200">{targetMonster.ac ?? sb.ac}</span>
            </div>

            <EconomyGemsBar
              eco={eco}
              onSpend={(kind, delta) => spendTurnEconomy(targetMonster.id, kind, delta)}
            />

            {multiLeft > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-gold-500/20 px-2 py-1 font-mono text-[11px] font-bold text-gold-300">
                ⚔️ 多重攻击剩余 {multiLeft} 次
              </span>
            )}

            {targetMonster.disengaged && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                🏃 已撤离 · 免借机
              </span>
            )}

            {targetMonster.hiddenStealth !== undefined && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-purple-400/60 bg-purple-950/60 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-200">
                🥷 隐匿中 ({targetMonster.hiddenStealth})
              </span>
            )}

            {targetMonster.readiedAction && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                ⏳ 已预备动作
              </span>
            )}

            {targetMonster.helpedBy && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-950/50 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                🤝 被【{targetMonster.helpedBy.byName}】干扰（下次受攻优势）
              </span>
            )}

            {sb.regeneration && !monsterDead && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold ${
                  targetMonster.regenSuppressed
                    ? 'border-orange-500/60 bg-orange-950/60 text-orange-200'
                    : 'border-emerald-500/50 bg-emerald-950/50 text-emerald-200'
                }`}
              >
                {targetMonster.regenSuppressed
                  ? `🔥 再生已抑制（${sb.regeneration.suppressedBy.join('/')}）`
                  : `💚 再生 +${sb.regeneration.amount} HP/轮`}
              </span>
            )}

            {sb.undeadFortitude && !monsterDead && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-teal-500/50 bg-teal-950/50 px-2 py-0.5 text-[10px] font-bold text-teal-200">
                🧟 不死坚韧
              </span>
            )}

            {targetMonster.legendaryResistances && !monsterDead && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-gold-400/70 bg-gold-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-gold-200">
                👑 传奇抗性 {targetMonster.legendaryResistances.current}/{targetMonster.legendaryResistances.max}
              </span>
            )}

            {(targetMonster.magicResistance || sb.magicResistance) && !monsterDead && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-950/50 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                🛡️ 魔法抗性
              </span>
            )}

            {(targetMonster.damageAbsorption?.length || sb.damageAbsorption?.length) && !monsterDead ? (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                ⚡ 吸收{(targetMonster.damageAbsorption || sb.damageAbsorption || []).join('/')}回血
              </span>
            ) : null}

            {(targetMonster.hasEvasion || sb.hasEvasion) && !monsterDead && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-950/50 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                💨 反射闪避
              </span>
            )}

            {sb.deathBurst && !monsterDead && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-crimson-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                💥 死亡自爆 ({sb.deathBurst.radiusFt}尺)
              </span>
            )}

            {isCombatantIncapacitated(targetMonster.conditions, targetMonster.hp).incapacitated && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-rose-400/70 bg-crimson-900/70 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                ⚠️ {isCombatantIncapacitated(targetMonster.conditions, targetMonster.hp).reason}
              </span>
            )}

            {targetMonster.conditions.includes('倒地') &&
              isActiveTurn &&
              !monsterDead &&
              !monsterIncap.incapacitated &&
              !targetMonster.conditions.includes('被擒抱') &&
              !targetMonster.conditions.includes('束缚') && (
                <button
                  type="button"
                  disabled={eco.movementRemaining < Math.ceil(eco.maxMovement / 2)}
                  onClick={() =>
                    socket.emit('combat:stand-up', { combatantId: targetMonster.id })
                  }
                  title={`消耗一半移动速度（${Math.ceil(eco.maxMovement / 2)} 尺）从倒地起身`}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  🧍 起身 (-{Math.ceil(eco.maxMovement / 2)}尺)
                </button>
              )}

            {/* Multi-Target Selector & DM Quick-Pull Online PLs */}
            <TargetSelectorBar actorCombatant={targetMonster} />

            {/* 5e Cover Selector & DM Override Button */}
            <select
              value={targetMonster.cover || 'none'}
              onChange={(e) =>
                socket.emit('combat:set-cover', {
                  combatantId: targetMonster.id,
                  cover: e.target.value as CoverLevel,
                })
              }
              title="5e 掩体状态（自动计入有效 AC 与敏捷豁免）"
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 focus:border-gold-400 focus:outline-none"
            >
              <option value="none">无掩体</option>
              <option value="half">🧱 半掩体 +2</option>
              <option value="three_quarters">🏰 3/4掩体 +5</option>
              <option value="total">🛡️ 全身掩体 (不可直瞄)</option>
            </select>

            <button
              type="button"
              onClick={() => setDmOverrideTargetId(targetMonster.id)}
              title="DM 自由裁决：修改任意数值/抗性/力竭/动作"
              className="rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-0.5 text-[10px] font-bold text-gold-200 hover:bg-gold-500/30"
            >
              🎛️ 裁决/改数
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-obsidian-700 bg-obsidian-950 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setDmTab('actions');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  dmTab === 'actions' ? 'bg-crimson-700/70 text-rose-100' : 'text-slate-400 hover:text-white'
                }`}
              >
                ⚔️ 怪物动作与 5e 战术 ({sb.actions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDmTab('statblock');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  dmTab === 'statblock' ? 'bg-crimson-700/70 text-rose-100' : 'text-slate-400 hover:text-white'
                }`}
              >
                📜 属性 / 豁免 / 技能 / 特质
              </button>
            </div>

            <button
              type="button"
              onClick={() => socket.emit('combat:next-turn')}
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-3 py-1.5 font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
            >
              <SkipForward className="h-3.5 w-3.5" />
              下一回合
            </button>

            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-1.5 text-slate-400 hover:text-white"
            >
              {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Two-Step Gated Hit & Save-First AoE Confirmation Strip */}
        <PendingActionStrip />
        {dmOaBanner}
        {dmReadyAndLegendaryBanner}

        {/* Dead Monster Exclusive Lock Banner (0 HP -> cannot act, move, or react) */}
        {!collapsed && dmTab === 'actions' && monsterDead && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-crimson-950/60 px-4 py-3">
            <div className="flex items-center gap-2 text-rose-200">
              <Skull className="h-5 w-5 text-rose-400" />
              <div>
                <div className="font-bold">
                  💀【{targetMonster.name}】已阵亡（0 HP）— 无法再执行任何动作、移动或反应
                </div>
                <div className="text-[11px] text-slate-400">
                  先攻推进将自动跳过已阵亡怪物；如需复活或撤销误伤，可在日志点「撤销」或在先攻栏加血
                </div>
              </div>
            </div>
            {isActiveTurn && (
              <button
                type="button"
                onClick={() => socket.emit('combat:next-turn')}
                className="inline-flex items-center gap-1 rounded-xl bg-gold-500 px-3.5 py-1.5 font-extrabold text-obsidian-950 hover:bg-gold-400"
              >
                <SkipForward className="h-3.5 w-3.5" />
                跳过至下一回合
              </button>
            )}
          </div>
        )}

        {/* Full-HP Incapacitated Monster Lock Banner (Paralyzed / Stunned / Unconscious) */}
        {!collapsed && dmTab === 'actions' && !monsterDead && monsterIncap.incapacitated && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-crimson-950/45 px-4 py-2.5">
            <span className="font-bold text-rose-200">
              🚫【{targetMonster.name}】{monsterIncap.reason} — 无法执行动作、附赠动作或反应（可切至属性页进行回合末摆脱豁免）
            </span>
          </div>
        )}

        {/* Expanded Monster Body */}
        {!collapsed && (dmTab === 'statblock' || (!monsterDead && !monsterIncap.incapacitated)) && (
          <div className="max-h-60 space-y-2.5 overflow-y-auto px-3 py-2.5">
            {dmTab === 'actions' && (
              <>
                {!isActiveTurn && combat.activeTurnIndex >= 0 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-950/35 px-2.5 py-1 text-[11px] text-amber-200">
                    ⏳ 查阅模式：当前是【{activeCombatant?.name}】的回合，非本怪物回合仅可触发反应技（主动作与附赠动作已锁定）。
                  </div>
                )}
                {/* Monster/NPC Spell Slots Bar (for spellcasters like Mage, Priest, Lich, Archmage) */}
                {targetMonster.monsterSpellSlots &&
                  Object.keys(targetMonster.monsterSpellSlots).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-purple-500/35 bg-purple-950/25 px-2.5 py-1.5 text-[11px]">
                      <span className="font-bold text-purple-200">
                        ✨ 法术位{sb.spellSaveDc ? ` (DC ${sb.spellSaveDc})` : ''}：
                      </span>
                      {Object.entries(targetMonster.monsterSpellSlots)
                        .sort((a, b) => Number(a[0]) - Number(b[0]))
                        .map(([lvlStr, slot]) => {
                          const lvl = Number(lvlStr);
                          const rem = Math.max(0, slot.max - slot.used);
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                socket.emit('combat:monster-spend-slot', {
                                  combatantId: targetMonster.id,
                                  level: lvl,
                                  delta: rem > 0 ? 1 : -slot.max,
                                })
                              }
                              title="点击消耗 1 格；归零后再点可恢复满槽"
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition ${
                                rem > 0
                                  ? 'border-purple-400/50 bg-purple-900/50 text-purple-100 hover:bg-purple-800/60'
                                  : 'border-obsidian-700 bg-obsidian-950 text-slate-500 hover:text-purple-300'
                              }`}
                            >
                              {lvl}环 {rem}/{slot.max}
                            </button>
                          );
                        })}
                    </div>
                  )}

                {/* Monster-Specific Attacks & Special Actions */}
                <div className="flex flex-wrap items-stretch gap-2">
                  {sb.actions.map((act) => {
                    const badge = actionCostBadge(act.actionCost);
                    const rangeCheck = getMonsterActionRangeCheck(act);
                    const outOfRange = rangeCheck.status === 'out_of_range';
                    const affordable = canMonsterAfford(act);
                    const isRecharging = Boolean(
                      act.rechargeMin && targetMonster.rechargingActions?.[act.id]
                    );
                    const hasSlotPool = Boolean(
                      targetMonster.monsterSpellSlots &&
                        Object.keys(targetMonster.monsterSpellSlots).length > 0
                    );
                    const availSlotLvl =
                      act.spellLevel && act.spellLevel >= 1
                        ? findMonsterAvailableSlotLevel(act.spellLevel)
                        : null;
                    const slotEmpty = Boolean(
                      act.spellLevel && act.spellLevel >= 1 && hasSlotPool && availSlotLvl === null
                    );
                    const usingHigherSlot = Boolean(
                      act.spellLevel && availSlotLvl && availSlotLvl > act.spellLevel
                    );
                    const isMultiBtn = inferMultiattackCount(act) > 0 && act.attackBonus === undefined;
                    const isPendingHitForThis =
                      pendingHitAttack?.actorId === targetMonster.id &&
                      pendingHitAttack?.attackId === act.id &&
                      pendingHitAttack?.outcome !== 'miss';

                    return (
                      <div
                        key={act.id}
                        className={`flex min-w-[205px] max-w-[275px] flex-col justify-between rounded-xl border p-2.5 transition ${
                          isPendingHitForThis
                            ? 'border-emerald-400 bg-emerald-950/30 shadow-gold'
                            : isRecharging || slotEmpty || outOfRange
                              ? 'border-obsidian-800 bg-obsidian-950/60 opacity-75'
                              : 'border-obsidian-700 bg-obsidian-900/90'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate font-bold text-slate-100">{act.name}</span>
                            <div className="flex shrink-0 items-center gap-1">
                              {act.spellLevel !== undefined && act.spellLevel >= 1 && (
                                <span
                                  title={
                                    usingHigherSlot
                                      ? `${act.spellLevel}环已空，施放时将自动消耗 ${availSlotLvl} 环法术位`
                                      : `${act.spellLevel} 环法术`
                                  }
                                  className={`rounded border px-1 py-0.5 font-mono text-[9px] font-bold ${
                                    usingHigherSlot
                                      ? 'border-amber-400/60 bg-amber-900/50 text-amber-200'
                                      : 'border-purple-400/50 bg-purple-900/50 text-purple-200'
                                  }`}
                                >
                                  {usingHigherSlot ? `用${availSlotLvl}环位` : `${act.spellLevel}环`}
                                </span>
                              )}
                              {act.rechargeMin && (
                                <span
                                  className={`rounded border px-1 py-0.5 text-[9px] font-bold ${
                                    isRecharging
                                      ? 'border-amber-500/40 bg-obsidian-950 text-amber-400/70'
                                      : 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                  }`}
                                >
                                  {isRecharging ? '⏳待充能' : `⚡${act.rechargeMin}-6`}
                                </span>
                              )}
                              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </div>
                          </div>
                          {act.range && <div className="text-[10px] text-slate-400">{act.range}</div>}
                          {rangeCheck.status === 'out_of_range' && (
                            <div className="mt-0.5 text-[10px] font-semibold text-rose-400">
                              🚫 {rangeCheck.reason}
                            </div>
                          )}
                          {rangeCheck.status === 'disadvantage' && (
                            <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                              ⚠️ {rangeCheck.reason}
                            </div>
                          )}
                          {act.description && (
                            <RichTooltip
                              title={act.name}
                              meta={[
                                badge.label,
                                act.range,
                                act.attackBonus !== undefined ? `命中 ${formatSigned(act.attackBonus)}` : '',
                                act.saveDc ? `DC ${act.saveDc}` : '',
                                act.damageExpr
                                  ? `${act.damageExpr}${act.bonusDamageExpr ? `+${act.bonusDamageExpr}` : ''} ${act.damageType || ''}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              content={act.description}
                            >
                              <p className="mt-1 line-clamp-2 cursor-help text-[10px] text-slate-400">
                                {act.description}
                              </p>
                            </RichTooltip>
                          )}
                        </div>

                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!affordable || outOfRange || isRecharging || slotEmpty}
                            title={
                              isRecharging
                                ? `下回合开始自动掷 1d6（${act.rechargeMin}+ 充能完成）`
                                : slotEmpty
                                  ? `${act.spellLevel} 环法术位已耗尽`
                                  : outOfRange
                                    ? rangeCheck.reason
                                    : !affordable
                                      ? '动作资源不足'
                                      : undefined
                            }
                            onClick={() => handleMonsterAttackHit(act)}
                            className={`flex-1 rounded-lg border px-2 py-1 font-mono font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${
                              isMultiBtn
                                ? 'border-gold-500/60 bg-gold-500/20 text-gold-200 hover:bg-gold-500/35'
                                : act.healingExpr
                                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/30'
                                  : act.tempAcBonus
                                    ? 'border-purple-500/50 bg-purple-500/20 text-purple-200 hover:bg-purple-500/35'
                                    : 'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/30'
                            }`}
                          >
                            {isRecharging
                              ? '未充能'
                              : slotEmpty
                                ? '法术位已空'
                                : outOfRange
                                  ? '超出射程'
                                  : !affordable
                                    ? '资源不足'
                                    : act.tempAcBonus
                                      ? `🛡️ 临时 AC +${act.tempAcBonus}`
                                      : act.healingExpr
                                        ? `💚 治疗 ${act.healingExpr}`
                                        : act.isAutoHit
                                          ? `✨ 必中 ${act.damageExpr || ''}`
                                          : act.attackBonus !== undefined
                                            ? `① 掷命中 ${formatSigned(act.attackBonus)}`
                                            : act.saveDc
                                              ? `① 发起豁免 (DC ${act.saveDc})`
                                              : act.damageExpr
                                                ? `🎲 掷额外伤害 ${act.damageExpr}`
                                                : '执行'}
                          </button>
                          {isRecharging && (
                            <button
                              type="button"
                              onClick={() =>
                                socket.emit('combat:monster-use-recharge', {
                                  combatantId: targetMonster.id,
                                  actionId: act.id,
                                  expended: false,
                                })
                              }
                              title="DM 手动立即恢复充能"
                              className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-1.5 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-900/50"
                            >
                              ↻充能
                            </button>
                          )}
                          {resolveMonsterActionTargetSpec(act).spec.mode === 'aoe' &&
                            battleMap &&
                            battleMap.tokens.length > 0 && (
                              <button
                                type="button"
                                disabled={!affordable || isRecharging || slotEmpty}
                                onClick={() => handleMonsterAttackHit(act, true)}
                                title="在战棋地图上直接旋转/放置可视化范围圈框选目标"
                                className="rounded-lg border border-amber-400/60 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-35"
                              >
                                🗺️ 放圈
                              </button>
                            )}
                          {act.damageExpr && !act.isAutoHit && (act.attackBonus !== undefined || act.saveDc !== undefined) && (
                            <span
                              title="命中或豁免结算后请在上方结算条点击「掷伤害」"
                              className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 font-mono text-[10px] text-slate-400"
                            >
                              {act.damageExpr}
                              {act.bonusDamageExpr ? `+${act.bonusDamageExpr}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Complete D&D 5e PHB Chapter 9 Universal Combat Actions */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-obsidian-800 bg-obsidian-900/70 px-2.5 py-2">
                  <span className="mr-1 text-[10px] font-bold text-slate-400">标准战斗动作：</span>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      if (!spendMonsterCost('action')) return;
                      spendTurnEconomy(targetMonster.id, 'movement', eco.maxMovement);
                      socket.emit('log:system-note', {
                        title: '疾走 (Dash)',
                        content: `${targetMonster.name} 消耗 1 动作疾走，获得 +${eco.maxMovement} 尺移动力。`,
                      });
                    }}
                    className="rounded-lg border border-emerald-500/35 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    疾走 (+{eco.maxMovement}尺)
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      if (!spendMonsterCost('action')) return;
                      socket.emit('combat:set-turn-flags', {
                        combatantId: targetMonster.id,
                        disengaged: true,
                      });
                      socket.emit('log:system-note', {
                        title: '撤离 (Disengage)',
                        content: `${targetMonster.name} 消耗 1 动作撤离，本回合移动不触发借机攻击。`,
                      });
                      pushToast(`🏃 ${targetMonster.name} 已撤离（本回合免借机）`, 'gold');
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    撤离
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      if (!spendMonsterCost('action')) return;
                      const nextConds = Array.from(new Set([...targetMonster.conditions, '回避' as ConditionTag]));
                      socket.emit('combat:update-combatant', {
                        combatantId: targetMonster.id,
                        patch: { conditions: nextConds },
                      });
                      socket.emit('log:system-note', {
                        title: '回避 (Dodge)',
                        content: `${targetMonster.name} 消耗 1 动作进入【回避】状态：下回合前对其攻击自动劣势、敏捷豁免自动优势！`,
                      });
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    回避
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      socket.emit(
                        'combat:help-action',
                        {
                          actorCombatantId: targetMonster.id,
                          targetCombatantId: primaryTarget?.id,
                        },
                        (res: { ok: boolean; error?: string }) => {
                          if (!res?.ok) {
                            pushToast(`🚫 ${res?.error || '协助失败'}`, 'error');
                            return;
                          }
                          spendMonsterCost('action');
                          pushToast(
                            primaryTarget
                              ? `🤝 已干扰【${primaryTarget.name}】，下一名盟友攻击自动优势！`
                              : `🤝 ${targetMonster.name} 已执行协助动作`,
                            'gold'
                          );
                        }
                      );
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    协助{primaryTarget ? ` (${primaryTarget.name})` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      if (!spendMonsterCost('action')) return;
                      socket.emit('combat:hide-action', {
                        combatantId: targetMonster.id,
                        stealthBonus: monsterStealthBonus,
                      });
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    躲藏 (隐匿{formatSigned(monsterStealthBonus)})
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => handleMonsterContested('grapple')}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-amber-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    擒抱 (运动{formatSigned(monsterAthBonus)})
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => handleMonsterContested('shove', 'prone')}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-amber-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    推撞倒地 (运动{formatSigned(monsterAthBonus)})
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => handleMonsterContested('shove', 'push')}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-amber-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    推撞击退5尺
                  </button>
                  <button
                    type="button"
                    disabled={!canMonsterAfford('action')}
                    onClick={() => {
                      if (!spendMonsterCost('action')) return;
                      socket.emit('combat:ready-action', { combatantId: targetMonster.id });
                      pushToast(`⏳ ${targetMonster.name} 已进入预备状态（他人回合可消耗反应出招）`, 'gold');
                    }}
                    className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    预备
                  </button>
                  {(targetMonster.conditions.includes('被擒抱') || targetMonster.conditions.includes('束缚')) &&
                    isActiveTurn && (
                      <button
                        type="button"
                        disabled={!canMonsterAfford('action')}
                        onClick={() => {
                          if (!spendMonsterCost('action')) return;
                          const acr =
                            sb.skills?.find((s) => s.key === 'acrobatics')?.bonus ??
                            calcAbilityMod(sb.abilities.dex);
                          const useAth = monsterAthBonus >= acr;
                          socket.emit(
                            'combat:escape-grapple',
                            {
                              combatantId: targetMonster.id,
                              skill: useAth ? 'athletics' : 'acrobatics',
                              bonus: useAth ? monsterAthBonus : acr,
                            },
                            (res: { ok: boolean; escaped?: boolean; total?: number; dc?: number }) => {
                              if (res?.ok) {
                                pushToast(
                                  res.escaped
                                    ? `🔓 ${targetMonster.name} 成功挣脱束缚/擒抱！`
                                    : `❌ ${targetMonster.name} 挣脱失败（${res.total} < DC ${res.dc}）`,
                                  res.escaped ? 'gold' : 'info'
                                );
                              }
                            }
                          );
                        }}
                        className="rounded-lg border border-amber-400 bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        🔓 挣脱擒抱 (DC {targetMonster.grappledBy?.escapeDc ?? 13})
                      </button>
                    )}
                  {targetMonster.readiedAction && !isActiveTurn && (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-gold-400/60 bg-gold-500/10 px-1.5 py-0.5">
                      {sb.actions
                        .filter((a) => a.attackBonus !== undefined || (a.saveAbility && a.saveDc))
                        .slice(0, 3)
                        .map((atkOpt) => (
                          <button
                            key={`mrdy-${atkOpt.id}`}
                            type="button"
                            disabled={!canMonsterAfford('reaction')}
                            onClick={() =>
                              handleDmMonsterOffTurnTrigger(targetMonster, atkOpt, 'ready')
                            }
                            className="rounded-md bg-gold-500/25 px-2 py-0.5 text-[11px] font-bold text-gold-200 hover:bg-gold-500/45 disabled:opacity-35"
                          >
                            ⚡ 预备 · {atkOpt.name} [反应]
                          </button>
                        ))}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={
                      !canMonsterAfford('reaction') ||
                      targetMonster.conditions.includes('失明') ||
                      !primaryTarget
                    }
                    title={
                      !canMonsterAfford('reaction')
                        ? '本轮反应已用尽或处于失能'
                        : targetMonster.conditions.includes('失明')
                          ? '失明状态无法发动借机攻击'
                          : !primaryTarget
                            ? '请先锁定 1 名处于近战触及内的敌对目标'
                            : `用 ${primaryMelee?.name || '近战攻击'} 对【${primaryTarget.name}】发动借机攻击`
                    }
                    onClick={() => {
                      if (primaryTarget) {
                        void handleDmMonsterOpportunityAttack(targetMonster, primaryTarget.id);
                      }
                    }}
                    className="rounded-lg border border-purple-500/40 bg-purple-950/40 px-2 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-900/50 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    借机攻击 [反应]
                  </button>
                </div>
              </>
            )}

            {dmTab === 'statblock' && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-2">
                  <div className="grid grid-cols-6 gap-1.5 text-center">
                    {ABILITY_LIST.map((ab) => {
                      const score = sb.abilities[ab.key];
                      const mod = calcAbilityMod(score);
                      const saveBonus = sb.savingThrows?.[ab.key] ?? mod;
                      return (
                        <div
                          key={ab.key}
                          className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-1.5"
                        >
                          <div className="text-[10px] font-bold text-gold-400">{ab.label}</div>
                          <button
                            type="button"
                            onClick={() =>
                              rollDice({
                                expression: `1d20${formatSigned(mod)}`,
                                label: `${ab.label}属性检定`,
                                senderOverride: targetMonster.name,
                                consumeInspiration: false,
                              })
                            }
                            className="my-0.5 block w-full rounded bg-obsidian-950 py-0.5 font-mono text-sm font-extrabold text-white hover:text-gold-300"
                          >
                            {score} ({formatSigned(mod)})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              rollDice({
                                expression: `1d20${formatSigned(saveBonus)}`,
                                label: `${ab.label}豁免检定`,
                                senderOverride: targetMonster.name,
                                consumeInspiration: false,
                              })
                            }
                            className="w-full rounded bg-sky-500/15 py-0.5 font-mono text-[10px] font-bold text-sky-300 hover:bg-sky-500/30"
                          >
                            豁免 {formatSigned(saveBonus)}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {sb.skills && sb.skills.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">特长技能（点击掷骰）：</span>
                      {sb.skills.map((sk) => (
                        <button
                          key={sk.key}
                          type="button"
                          onClick={() =>
                            rollDice({
                              expression: `1d20${formatSigned(sk.bonus)}`,
                              label: `${sk.label}检定`,
                              senderOverride: targetMonster.name,
                              consumeInspiration: false,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-1 font-mono text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
                        >
                          <Dices className="h-3 w-3" />
                          {sk.label} {formatSigned(sk.bonus)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 space-y-1.5 rounded-xl border border-obsidian-700 bg-obsidian-900/80 p-2.5">
                  <div className="text-[11px] text-slate-400">
                    {sb.sizeAndType} · 移速 {sb.speed} 尺 {sb.senses ? `· ${sb.senses}` : ''}
                  </div>
                  {sb.traits.length === 0 ? (
                    <div className="text-slate-500">无特殊被动特质</div>
                  ) : (
                    sb.traits.map((tr, i) => (
                      <div key={i} className="text-[11px] leading-relaxed text-slate-300">
                        <strong className="text-gold-300">【{tr.name}】</strong>
                        {tr.description}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ==========================================================
  // MODE B: PL BG3-STYLE TACTICAL TURN HOTBAR DOCK
  // ==========================================================
  const eco = myPcCombatant?.turnEconomy || createDefaultTurnEconomy(character.speed || 30);
  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const spellMod = character.spellcastingAbility
    ? calcAbilityMod(character.abilities[character.spellcastingAbility])
    : 0;
  const spellSaveDc = 8 + pb + spellMod;
  const spellAtkBonus = pb + spellMod;
  const athBonus = getCharacterSkillBonus5e(character, 'athletics').bonus;
  const stealthBonus = getCharacterSkillBonus5e(character, 'stealth').bonus;
  const champCritThreshold = getChampionCritThreshold5e(character);

  const activeConditions = Array.from(
    new Set([
      ...(character.conditions || []),
      ...(character.concentrating ? ['专注'] : []),
    ])
  ) as ConditionTag[];

  const getAttackBonus = (atk: CharacterAttack): number => {
    const profile = resolveWeaponAttackProfile5e(character, atk, { powerAttack: powerAttackOn });
    const isWeapon = atk.attackType === 'melee' || atk.attackType === 'ranged';
    const sacredBonus =
      isWeapon && activeCombatBuffs.sacredWeaponActive
        ? Math.max(1, calcAbilityMod(character.abilities.cha))
        : 0;
    return profile.effectiveAttackBonus + sacredBonus;
  };

  const getAttackDamage = (atk: CharacterAttack, isCrit: boolean): string => {
    const profile = resolveWeaponAttackProfile5e(character, atk, { powerAttack: powerAttackOn });
    let base = isCrit
      ? doubleDamageDiceExpression(profile.effectiveDamageDiceExpr)
      : profile.effectiveDamageDiceExpr;
    // 5e Half-Orc Savage Attacks: melee weapon crit adds +1 extra weapon damage die!
    if (isCrit && atk.attackType === 'melee' && getRacialPassives5e(character.race).savageAttacks) {
      const extraDie = extractSingleWeaponDie5e(profile.effectiveDamageDiceExpr);
      if (extraDie) base = `${base}+${extraDie}`;
    }
    let totalMod = profile.effectiveDamageBonus;
    // 5e Barbarian Rage bonus damage on melee Strength weapon attacks
    if (
      activeConditions.includes('狂暴') &&
      atk.attackType === 'melee' &&
      profile.effectiveAbility === 'str'
    ) {
      totalMod += getBarbarianRageDamageBonus(character.level);
    }
    return totalMod === 0 ? base : `${base}${formatSigned(totalMod)}`;
  };

  const offhandTwfAttack = getTwoWeaponOffhandAttack5e(character);
  const eqDerivedStats = computeEquipmentDerivedStats5e(character);
  const hasCloakOfElvenkind = (character.inventory || []).some(
    (i) => i.equipped && (!i.requiresAttunement || i.attuned) && /精灵斗篷/.test(i.name)
  );

  const primaryTarget = selectedTargetId
    ? combat.combatants.find((c) => c.id === selectedTargetId)
    : undefined;

  const myReachFt = getCharacterMeleeReachFt(character);
  const incapState = isCombatantIncapacitated(activeConditions, character.hp.current);
  const activeOaForMe =
    Boolean(
      oaWindow &&
        myPcCombatant &&
        oaWindow.eligibleCombatantIds.includes(myPcCombatant.id)
    )
      ? oaWindow
      : null;
  const oaTargetCandidate =
    primaryTarget ||
    (activeOaForMe
      ? combat.combatants.find((c) => c.id === activeOaForMe.moverCombatantId)
      : undefined);
  const oaEval = evaluateOpportunityAttack5e({
    attacker: myPcCombatant,
    attackerConditions: activeConditions,
    attackerHp: character.hp.current,
    attackerReachFt: myReachFt,
    target: oaTargetCandidate,
    battleMap,
    activeOaWindow: activeOaForMe,
  });

  const getPlAttackRangeCheck = (atk: CharacterAttack) => {
    if (!primaryTarget) return { status: 'no_tokens' as const };
    // Spiritual Weapon is a melee spell attack delivered by the floating spectral weapon (PHB p.278) — no ranged-in-melee disadvantage
    const parsed =
      atk.id === 'sw-ongoing'
        ? { kind: 'melee' as const, normalFt: 60 }
        : inferAttackRangeFt(atk);
    return evaluateActionRange5e({
      attacker: myPcCombatant,
      target: primaryTarget,
      battleMap,
      combatants: combat.combatants,
      range: parsed,
      isAttackRoll: true,
    });
  };

  const getSpellRangeCheck = (spell: CharacterSpell) => {
    const targets = selectedTargetIds
      .map((id) => combat.combatants.find((c) => c.id === id))
      .filter((c): c is Combatant => Boolean(c));
    if (targets.length === 0) return { status: 'no_tokens' as const };
    const parsed = parseRangeStringFt(
      spell.range,
      spell.attackType === 'heal' && !spell.range ? 'melee' : 'ranged'
    );
    // Check primary target (or worst-case out-of-range among locked targets)
    for (const t of targets) {
      const check = evaluateActionRange5e({
        attacker: myPcCombatant,
        target: t,
        battleMap,
        combatants: combat.combatants,
        range: parsed,
        isAttackRoll: spell.attackType === 'spell',
      });
      if (check.status === 'out_of_range') return check;
    }
    return evaluateActionRange5e({
      attacker: myPcCombatant,
      target: targets[0],
      battleMap,
      combatants: combat.combatants,
      range: parsed,
      isAttackRoll: spell.attackType === 'spell',
    });
  };

  const handlePlAttackHit = async (atk: CharacterAttack) => {
    if (incapState.incapacitated) {
      pushToast(`🚫 ${incapState.reason}，无法发动攻击！`, 'error');
      return;
    }
    if (selectedTargetIds.length > 1) {
      pushToast(
        `🚫 【${atk.name}】为单体攻击，无法同时锁定 ${selectedTargetIds.length} 个目标（请仅保留 1 个目标）！`,
        'error'
      );
      return;
    }
    if (primaryTarget) {
      if (myPcCombatant && primaryTarget.id === myPcCombatant.id) {
        pushToast('🚫 不能以自身作为攻击目标！', 'error');
        return;
      }
      if (primaryTarget.type === 'monster' && isCombatantDead(primaryTarget)) {
        pushToast(`💀 目标【${primaryTarget.name}】已阵亡，无法继续攻击！`, 'error');
        return;
      }
      if (hasTotalCover5e(primaryTarget.cover)) {
        pushToast(`🧱 目标【${primaryTarget.name}】处于【全身掩护】后方，无法直接选为攻击目标！`, 'error');
        return;
      }
      if (activeConditions.includes('魅惑') && myPcCombatant?.charmedBy?.combatantId === primaryTarget.id) {
        pushToast(`💘 你正被【${primaryTarget.name}】魅惑，按 5e 规则无法攻击施魅者！`, 'error');
        return;
      }
    }
    const rangeCheck = getPlAttackRangeCheck(atk);
    if (rangeCheck.status === 'out_of_range') {
      pushToast(`🚫 超出武器射程/触及：${rangeCheck.reason}`, 'error');
      return;
    }

    const isWeapon = atk.attackType === 'melee' || atk.attackType === 'ranged';
    const weaponProfile = resolveWeaponAttackProfile5e(character, atk, {
      powerAttack: powerAttackOn,
    });
    const feats5e = getCharacterFeatsAndInvocations5e(character);
    // V25: Loading property (PHB p.147): 1 shot per Action/Bonus unless Crossbow Expert!
    if (
      isWeapon &&
      weaponProfile.properties.includes('loading') &&
      !feats5e.crossbowExpert &&
      usedLoadingThisTurn &&
      combat.activeTurnIndex >= 0
    ) {
      pushToast('🚫 装填（Loading）武器每动作限发射 1 发（拥有【弩手专家】专长可无视装填）！', 'error');
      return;
    }
    // V25: Ammunition auto-check & consume if carrying matching ammo item
    if (isWeapon && weaponProfile.properties.includes('ammunition')) {
      const isCrossbow = /弩|crossbow/i.test(atk.name);
      const ammoName = isCrossbow ? '弩矢' : '箭矢';
      const ammoItem = (character.inventory || []).find((i) => i.name.includes(ammoName));
      if (ammoItem) {
        if (ammoItem.quantity <= 0) {
          pushToast(`🚫 背包中的【${ammoItem.name}】已耗尽，无法射击！`, 'error');
          return;
        }
        consumeInventoryItem(ammoItem.id);
      }
    }
    if (!tryConsumeMyAction(atk.actionCost || 'action', { isWeaponAttack: isWeapon })) {
      return;
    }

    if (isWeapon) {
      setUsedAttackThisTurn(true);
      if (weaponProfile.properties.includes('loading')) {
        setUsedLoadingThisTurn(true);
      }
    }
    // Track 5e Two-Weapon Fighting trigger: Attacking with a Light (or Dual Wielder 1H) melee weapon unlocks Off-hand Bonus Attack!
    if (
      !atk.isOffhand &&
      atk.attackType === 'melee' &&
      (weaponProfile.properties.includes('light') || feats5e.dualWielder)
    ) {
      setUsedLightMainhandAttackThisTurn(true);
    }

    const recklessAdv =
      activeCombatBuffs.recklessAttackTurn &&
      atk.attackType === 'melee' &&
      weaponProfile.effectiveAbility === 'str';
    const vowAdv = Boolean(
      primaryTarget && activeCombatBuffs.vowOfEnmityTargetId === primaryTarget.id
    );
    const helpAdv = Boolean(primaryTarget?.helpedBy && primaryTarget.helpedBy.bySide === 'party');
    const hiddenAdv = myPcCombatant?.hiddenStealth !== undefined;
    const targetRecklessAdv = Boolean(primaryTarget?.recklessUntilNextTurn);
    const buffAdvReasons: string[] = [];
    if (recklessAdv) buffAdvReasons.push('鲁莽攻击优势');
    if (vowAdv) buffAdvReasons.push('仇敌誓言优势');
    if (helpAdv) buffAdvReasons.push('协助干扰优势');
    if (hiddenAdv) buffAdvReasons.push('隐匿未察觉优势');
    if (targetRecklessAdv) buffAdvReasons.push('目标鲁莽攻击优势');

    const exhDis = (character.exhaustion || 0) >= 3;
    const armorPen = evaluateArmorProficiencyPenalty5e(character);
    const armorAtkDis =
      armorPen.strDexDisadvantage &&
      (weaponProfile.effectiveAbility === 'str' || weaponProfile.effectiveAbility === 'dex');
    const cbeNoMeleeDis =
      feats5e.crossbowExpert &&
      rangeCheck.status === 'disadvantage' &&
      /5 尺内有敌对生物/.test(rangeCheck.reason || '') &&
      !/远射程/.test(rangeCheck.reason || '');
    const rangeDisReason =
      rangeCheck.status === 'disadvantage' &&
      !cbeNoMeleeDis &&
      !(weaponProfile.ignoreLongRangeDisadv && /长射程|远射程/.test(rangeCheck.reason || ''))
        ? rangeCheck.reason
        : '';
    const plFlank =
      houseRules.flankingAdvantage && atk.attackType === 'melee' && myPcCombatant && primaryTarget
        ? isTargetFlanked5e({
            attacker: myPcCombatant,
            target: primaryTarget,
            combatants: combat.combatants,
            battleMap,
          })
        : { flanked: false };
    const plLightEval =
      battleMap && myPcCombatant && primaryTarget
        ? evaluateLightAndSight5e({
            observerToken: findTokenForCombatant(myPcCombatant, battleMap.tokens),
            targetToken: findTokenForCombatant(primaryTarget, battleMap.tokens),
            battleMap,
            observerSensesText: `${character.race} ${character.subrace || ''} ${character.featuresAndNotes}`,
            observerHasSunlightSensitivity: /卓尔|drow|日光敏感/i.test(
              `${character.subrace || ''} ${character.featuresAndNotes}`
            ),
          })
        : null;
    const plEncumbrance = computeEncumbrancePenalty5e(
      character,
      Boolean(houseRules.encumbranceSpeedPenalty)
    );
    const plUnderwater = evaluateUnderwaterCombat5e({
      enabled: Boolean(houseRules.underwaterCombat),
      isMelee: atk.attackType === 'melee',
      damageType: atk.damageType,
      weaponName: atk.name,
      hasSwimSpeed: /游泳|swim/i.test(`${character.race} ${character.subrace || ''} ${character.featuresAndNotes}`),
    });
    const plBb = computeBlessBaneRollModifier5e(activeConditions);
    const plBuff = evaluateCustomBuffModifiers5e(myPcCombatant?.customBuffs || character.customBuffs);
    const anyExtraAdv =
      defaultAdvantage === 'advantage' ||
      recklessAdv ||
      vowAdv ||
      plFlank.flanked ||
      helpAdv ||
      hiddenAdv ||
      targetRecklessAdv ||
      plBuff.attackAdvantage === 'advantage';
    const condEval = computeAttackAdvantage5e({
      attackerConditions: activeConditions,
      targetConditions: primaryTarget?.conditions,
      attackerSensesText: character.featuresAndNotes,
      targetSensesText: primaryTarget?.statBlock?.senses,
      isMelee: atk.attackType === 'melee',
      distanceFt: rangeCheck.distanceFt,
      rangeDisadvantageReason:
        [
          rangeDisReason,
          exhDis ? '力竭 3+ 级攻击劣势' : '',
          armorAtkDis ? '未熟练穿甲攻击劣势' : '',
          plEncumbrance.physicalDisadvantage ? plEncumbrance.label || '重度负重攻击劣势' : '',
          plUnderwater.meleeDisadvantage ? plUnderwater.reason || '' : '',
          weaponProfile.heavySmallDisadvantage ? weaponProfile.heavySmallReason || '' : '',
          myPcCombatant?.nextAttackDisadvantage ? '恶意嘲讽下击劣势' : '',
          plLightEval?.effectivelyBlindedAgainstTarget ? '黑暗无视觉劣势' : '',
          plLightEval?.sunlightDisadvantage ? '卓尔日光敏感劣势' : '',
          defaultAdvantage === 'disadvantage' ? '手动劣势' : '',
          plBuff.attackAdvantage === 'disadvantage' ? '减益攻击劣势' : '',
        ]
          .filter(Boolean)
          .join('；') || undefined,
      userOverride: anyExtraAdv ? 'advantage' : undefined,
    });

    const bonus = getAttackBonus(atk);
    const gripTag = weaponProfile.isVersatile
      ? weaponProfile.gripMode === 'two-handed'
        ? '双手'
        : '单手'
      : '';
    const plBonusLabels = [
      gripTag,
      ...weaponProfile.fightingStyleNotes,
      plBb.label || '',
      ...plBuff.attackLabels,
    ].filter(Boolean);
    const plEffectiveAdv = condEval.mode;
    const entry = await rollDice({
      expression: `1d20${formatSigned(bonus)}${plBb.exprSuffix}${plBuff.attackExprSuffix}`,
      label: `${atk.name} · 命中检定${plBonusLabels.length ? ` (${plBonusLabels.join(' / ')})` : ''}`,
      advantage: plEffectiveAdv,
      senderOverride: character.name,
      meta: {
        isAttack: true,
        attackerCombatantId: myPcCombatant?.id,
        attackId: atk.id,
        targetCombatantId: selectedTargetId || undefined,
        critThreshold: isWeapon ? champCritThreshold : undefined,
        attackAutoCrit: condEval.autoCritOnHit,
        attackIsMelee: atk.attackType === 'melee',
        attackIsRanged: atk.attackType === 'ranged',
        ignoreCover: weaponProfile.ignoreCover || undefined,
        isMagicalOrSilvered: isAttackMagicalOrSilvered5e(atk.name, atk.damageType),
        rangeNote:
          [
            rangeCheck.status === 'disadvantage' ? rangeCheck.reason : '',
            weaponProfile.heavySmallDisadvantage ? weaponProfile.heavySmallReason || '' : '',
          ]
            .filter(Boolean)
            .join('；') || undefined,
        conditionAdvNote: [condEval.summary, ...buffAdvReasons].filter(Boolean).join(' | ') || undefined,
      },
    });

    if (entry?.roll) {
      const hitOutcome: 'hit' | 'miss' | 'untargeted' = !selectedTargetId
        ? 'untargeted'
        : entry.meta?.attackHit
          ? 'hit'
          : 'miss';
      const isCrit = Boolean(entry.roll.isCritSuccess);
      setCritAttack(atk.id, hitOutcome !== 'miss' && (isCrit || condEval.autoCritOnHit));

      // Auto-attach active Hex / Hunter's Mark (+1d6) if target is marked and attack hits!
      const mark = activeCombatBuffs.markedTarget;
      const markApplies =
        hitOutcome !== 'miss' &&
        mark &&
        primaryTarget &&
        mark.targetId === primaryTarget.id &&
        (mark.kind === 'hex' || isWeapon);

      // V20 Automatic 5e Rogue Sneak Attack Evaluation & Auto-Attach on Hit!
      const sneakEval =
        hitOutcome !== 'miss'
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

      const riderLabels: string[] = [];
      const riderDiceParts: string[] = [];
      const typedRiders: Array<{ label: string; diceExpr: string; damageType: string }> = [];
      if (markApplies && mark) {
        if (mark.kind === 'hex') {
          typedRiders.push({
            label: '脆弱诅咒',
            diceExpr: mark.extraDice,
            damageType: mark.damageType || '暗蚀',
          });
        } else {
          riderLabels.push('猎人印记');
          riderDiceParts.push(mark.extraDice);
        }
      }
      if (sneakEval.eligible) {
        riderLabels.push('偷袭');
        riderDiceParts.push(sneakEval.diceExpr);
      }

      setPendingHitAttack({
        id: `ph-${Date.now()}`,
        actorKind: 'pc',
        actorId: myPcCombatant?.id,
        actorName: character.name,
        attackId: atk.id,
        attackName: atk.name,
        targetId: selectedTargetId || undefined,
        targetName: primaryTarget?.name,
        outcome: hitOutcome,
        rollTotal: entry.roll.total,
        attackBonus: bonus,
        isCrit,
        isAutoCrit: hitOutcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: getAttackDamage(atk, false),
        damageType: atk.damageType,
        isWeaponAttack: isWeapon,
        isMelee: atk.attackType === 'melee',
        gwfEligible: weaponProfile.gwfEligible,
        riderLabel: riderLabels.length > 0 ? riderLabels.join('+') : undefined,
        riderExtraDice: riderDiceParts.length > 0 ? riderDiceParts.join('+') : undefined,
        typedRiders: typedRiders.length > 0 ? typedRiders : undefined,
      });

      if (hitOutcome === 'hit' && (isCrit || condEval.autoCritOnHit)) {
        pushToast(
          sneakEval.eligible
            ? `🔥 ${atk.name} 重击命中！已自动挂载【偷袭 +${sneakEval.diceExpr}】（${sneakEval.reason}，重击翻倍）！`
            : `🔥 ${atk.name} 重击命中！请点击上方确认条「掷重击伤害」！`,
          'gold'
        );
      } else if (hitOutcome !== 'miss' && sneakEval.eligible) {
        pushToast(
          `🗡️ 偷袭自动生效 (+${sneakEval.diceExpr} · ${sneakEval.reason})！点击上方「掷伤害」一并结算！`,
          'gold'
        );
      } else if (hitOutcome === 'miss') {
        pushToast(`❌ ${atk.name} 未穿透目标 AC（伤害已锁定；战斗大师可用精准攻击补救）`, 'info');
      }
    }
  };

  // V20: Druid Wild Shape Beast Attack Handler (Supports Multiattack, Pack Tactics, Save-on-Hit & Auto-Grapple!)
  const handleWildShapeAttack = async (act: MonsterAction) => {
    const ws = character.wildShapeForm;
    if (!ws) return;
    if (incapState.incapacitated) {
      pushToast(`🚫 ${incapState.reason}，无法发动野兽攻击！`, 'error');
      return;
    }
    if (act.multiattackCount && act.multiattackCount > 1) {
      if (!tryConsumeMyAction('action')) return;
      useVttStore.setState({ extraAttacksRemaining: act.multiattackCount });
      socket.emit('log:system-note', {
        title: `荒野形态 · ${ws.name}`,
        content: `🐺【${character.name}（${ws.name}形态）】发动【${act.name}】，本回合解锁 ${act.multiattackCount} 次野兽攻击！`,
      });
      pushToast(`🐺 已解锁 ${act.multiattackCount} 次【${ws.name}】野兽攻击！`, 'gold');
      return;
    }
    if (selectedTargetIds.length > 1) {
      pushToast(`🚫 【${act.name}】为单体攻击，请仅锁定 1 名目标！`, 'error');
      return;
    }
    if (primaryTarget && primaryTarget.type === 'monster' && isCombatantDead(primaryTarget)) {
      pushToast(`💀 目标【${primaryTarget.name}】已阵亡！`, 'error');
      return;
    }
    const parsed = parseRangeStringFt(act.range, 'melee');
    const isMeleeStrike = parsed.kind === 'melee';
    const rangeCheck = primaryTarget
      ? evaluateActionRange5e({
          attacker: myPcCombatant,
          target: primaryTarget,
          battleMap,
          combatants: combat.combatants,
          range: parsed,
          isAttackRoll: true,
        })
      : { status: 'no_tokens' as const };
    if (rangeCheck.status === 'out_of_range') {
      pushToast(`🚫 超出野兽攻击范围：${rangeCheck.reason}`, 'error');
      return;
    }
    if (!tryConsumeMyAction(act.actionCost || 'action', { isWeaponAttack: true })) return;

    const hasPackTactics = ws.traits.some((t) => /集群战术|pack tactics/i.test(t.name));
    const packAdv =
      hasPackTactics && primaryTarget && myPcCombatant
        ? hasPackTacticsAdvantage5e({
            attacker: {
              ...myPcCombatant,
              statBlock: {
                ...(myPcCombatant.statBlock || ({} as NonNullable<Combatant['statBlock']>)),
                traits: ws.traits,
              },
            },
            target: primaryTarget,
            battleMap,
            combatants: combat.combatants,
          })
        : false;
    const helpAdv = Boolean(primaryTarget?.helpedBy && primaryTarget.helpedBy.bySide === 'party');
    const targetRecklessAdv = Boolean(primaryTarget?.recklessUntilNextTurn);
    const advReasons = [
      packAdv ? '野兽集群战术优势' : '',
      helpAdv ? '协助干扰优势' : '',
      targetRecklessAdv ? '目标鲁莽优势' : '',
    ].filter(Boolean);

    const condEval = computeAttackAdvantage5e({
      attackerConditions: activeConditions,
      targetConditions: primaryTarget?.conditions,
      attackerSensesText: character.featuresAndNotes,
      targetSensesText: primaryTarget?.statBlock?.senses,
      isMelee: isMeleeStrike,
      distanceFt: rangeCheck.distanceFt,
      rangeDisadvantageReason: rangeCheck.status === 'disadvantage' ? rangeCheck.reason : undefined,
      userOverride:
        defaultAdvantage !== 'normal'
          ? defaultAdvantage
          : packAdv || helpAdv || targetRecklessAdv
            ? 'advantage'
            : undefined,
    });
    const wsBb = computeBlessBaneRollModifier5e(activeConditions);
    const hitBonus = act.attackBonus ?? 0;
    const entry = await rollDice({
      expression: `1d20${formatSigned(hitBonus)}${wsBb.exprSuffix}`,
      label: `【${ws.name}】${act.name} · 命中检定${wsBb.label ? ` (${wsBb.label})` : ''}`,
      advantage: condEval.mode,
      senderOverride: `${character.name}(${ws.name})`,
      meta: {
        isAttack: true,
        targetCombatantId: selectedTargetId || undefined,
        attackAutoCrit: condEval.autoCritOnHit,
        attackIsMelee: isMeleeStrike,
        attackIsRanged: !isMeleeStrike,
        conditionAdvNote: [condEval.summary, ...advReasons].filter(Boolean).join(' | ') || undefined,
      },
    });
    if (entry?.roll) {
      const hitOutcome: 'hit' | 'miss' | 'untargeted' = !selectedTargetId
        ? 'untargeted'
        : entry.meta?.attackHit
          ? 'hit'
          : 'miss';
      if (act.damageExpr) {
        setPendingHitAttack({
          id: `ph-ws-${Date.now()}`,
          actorKind: 'pc',
          actorId: myPcCombatant?.id,
          actorName: `${character.name}(${ws.name})`,
          attackId: act.id,
          attackName: `${ws.name}·${act.name}`,
          targetId: selectedTargetId || undefined,
          targetName: primaryTarget?.name,
          outcome: hitOutcome,
          rollTotal: entry.roll.total,
          isCrit: Boolean(entry.roll.isCritSuccess),
          isAutoCrit: hitOutcome === 'hit' && condEval.autoCritOnHit,
          damageExpr: act.damageExpr,
          damageType: act.damageType || '穿刺',
          isWeaponAttack: true,
          isMelee: isMeleeStrike,
          saveAbility: act.saveAbility,
          saveDc: act.saveDc,
          saveHalfOnSuccess: act.saveHalfOnSuccess,
          applyConditionOnFail: act.applyConditionOnFail as ConditionTag | undefined,
          autoApplyConditionOnHit: act.autoApplyConditionOnHit as ConditionTag | undefined,
          extraSaveDamageExpr: act.extraSaveDamageExpr,
          extraSaveDamageType: act.extraSaveDamageType,
        });
      } else if (hitOutcome === 'hit' && act.autoApplyConditionOnHit && primaryTarget) {
        socket.emit('combat:apply-target-effect', {
          targetCombatantId: primaryTarget.id,
          kind: 'condition',
          sourceName: `${character.name}(${ws.name})`,
          effectName: act.name,
          condition: act.autoApplyConditionOnHit as ConditionTag,
        });
        pushToast(`🕸️ 【${act.name}】命中【${primaryTarget.name}】，已施加【${act.autoApplyConditionOnHit}】！`, 'gold');
      } else if (hitOutcome === 'miss') {
        pushToast(`❌ 【${ws.name}·${act.name}】未命中目标 AC`, 'info');
      }
    }
  };

  const getAvailableCastLevels = (spell: CharacterSpell): SpellLevel[] => {
    if (spell.level === 0) return [];
    const levels: SpellLevel[] = [];
    for (const lvl of SPELL_LEVELS) {
      if (lvl < spell.level) continue;
      const reg = character.spellSlots[lvl];
      const hasReg = Boolean(reg && reg.used < reg.max);
      const hasPact =
        character.pactSlots.max > 0 &&
        character.pactSlots.used < character.pactSlots.max &&
        character.pactSlots.level === lvl;
      if (hasReg || hasPact) levels.push(lvl);
    }
    return levels;
  };

  const canAffordSpellSlot = (spell: CharacterSpell): boolean => {
    if (spell.level === 0) return true;
    return getAvailableCastLevels(spell).length > 0;
  };

  const bonusSpellLockActive = Boolean(myPcCombatant?.bonusLeveledSpellCast);
  const actionSpellLockActive = Boolean(myPcCombatant?.actionLeveledSpellCast);
  const getBonusSpellRuleCheck = (spell: CharacterSpell) =>
    validateBonusActionSpellRule5e({
      bonusLeveledSpellCast: bonusSpellLockActive,
      actionLeveledSpellCast: actionSpellLockActive,
      spellLevel: spell.level,
      actionCost: spell.actionCost,
    });
  const isBlockedByBonusSpellRule = (spell: CharacterSpell): boolean =>
    !getBonusSpellRuleCheck(spell).ok;

  const handleCastSpell = async (
    spell: CharacterSpell,
    forceMapAoe = false,
    scrollOverride?: { itemId: string; saveDc: number; attackBonus: number; isWandCharge?: boolean },
    isRitualCast = false
  ) => {
    if (incapState.incapacitated) {
      pushToast(`🚫 ${incapState.reason}，无法施放法术！`, 'error');
      return;
    }
    // V25: PHB p.144 Armor Proficiency Penalty blocks all spellcasting!
    const armorPen = evaluateArmorProficiencyPenalty5e(character);
    if (armorPen.blocksSpellcasting) {
      pushToast(`🚫 ${armorPen.reason}`, 'error');
      return;
    }
    if (activeConditions.includes('狂暴')) {
      pushToast('🚫 处于【狂暴】状态时无法施放法术或维持专注！', 'error');
      return;
    }
    // V25: Silence zone blocks Verbal (V) component spells unless Sorcerer Subtle Spell!
    const needsVerbal = spell.components ? Boolean(spell.components.v) : true;
    if (activeConditions.includes('沉默') && needsVerbal && activeMetamagic !== 'subtle') {
      pushToast('🔇 你正处于【沉默】领域中，无法施放包含言语成分（V）的法术（精妙法术超魔除外）！', 'error');
      return;
    }
    if (character.wildShapeForm) {
      pushToast(
        `🚫 处于荒野形态【${character.wildShapeForm.name}】时无法施放新法术（已维持的专注不受影响，可用附赠动作解除变身）！`,
        'error'
      );
      return;
    }

    // PHB p.201 Ritual Casting class eligibility validation
    if (isRitualCast) {
      const ritualCheck = isClassRitualCaster5e(character);
      if (!ritualCheck.allowed && !useVttStore.getState().canPlFreeEdit()) {
        pushToast(`🚫 ${ritualCheck.reason}`, 'error');
        return;
      }
    }

    // V25: Sorcerer Metamagic effective action cost & sorcery point validation
    const sorcRes = (character.resources || []).find((r) => r.name.includes('术法点'));
    const mmKind = !scrollOverride && !isRitualCast ? activeMetamagic : null;
    const effectiveActionCost =
      mmKind === 'quicken' && spell.actionCost === 'action' ? 'bonus' : spell.actionCost;
    const mmCost =
      mmKind === 'quicken'
        ? 2
        : mmKind === 'twin'
          ? Math.max(1, spell.level)
          : mmKind
            ? 1
            : 0;
    if (mmKind && (!sorcRes || sorcRes.current < mmCost)) {
      pushToast(`🚫 术法点不足（需要 ${mmCost} 点术法点发动该超魔法）！`, 'error');
      return;
    }

    if (!isRitualCast) {
      const bonusRuleCheck = validateBonusActionSpellRule5e({
        bonusLeveledSpellCast: bonusSpellLockActive,
        actionLeveledSpellCast: actionSpellLockActive,
        spellLevel: spell.level,
        actionCost: effectiveActionCost,
      });
      if (!bonusRuleCheck.ok) {
        pushToast(`🚫 ${bonusRuleCheck.reason}`, 'error');
        return;
      }
    }

    const availLevels =
      scrollOverride || isRitualCast ? [spell.level as SpellLevel] : getAvailableCastLevels(spell);
    if (!scrollOverride && !isRitualCast && spell.level >= 1 && availLevels.length === 0) {
      pushToast(`🚫 ${spell.level} 环及以上法术位已耗尽，无法施放【${spell.name}】！`, 'error');
      return;
    }
    if (!isRitualCast && !canAffordMyAction(effectiveActionCost)) {
      pushToast('🚫 本回合动作资源不足，无法施法！', 'error');
      return;
    }

    const chosenLevel: number =
      scrollOverride || isRitualCast
        ? spell.level
        : spell.level === 0
          ? 0
          : availLevels.includes(spellCastLevels[spell.id] as SpellLevel)
            ? spellCastLevels[spell.id]
            : availLevels[0];

    const effectiveSpellAtkBonus = scrollOverride ? scrollOverride.attackBonus : spellAtkBonus;
    const effectiveSpellSaveDc = scrollOverride ? scrollOverride.saveDc : spellSaveDc;

    const meta5eRaw = resolveSpellMeta5e(spell, chosenLevel, character.level);
    const meta5e = {
      ...meta5eRaw,
      castRangeFt: mmKind === 'distant' ? meta5eRaw.castRangeFt * 2 : meta5eRaw.castRangeFt,
      spec:
        mmKind === 'twin' && meta5eRaw.spec.mode === 'single'
          ? { ...meta5eRaw.spec, mode: 'multi' as const, maxTargets: 2 }
          : meta5eRaw.spec,
    };
    const lockedCombatants = selectedTargetIds
      .map((id) => combat.combatants.find((c) => c.id === id))
      .filter((c): c is Combatant => Boolean(c));

    // V25: Check Total Cover & Charmed target restrictions for non-AoE spells
    if (meta5e.spec.mode !== 'aoe') {
      for (const t of lockedCombatants) {
        if (hasTotalCover5e(t.cover)) {
          pushToast(`🧱 目标【${t.name}】处于【全身掩护】后方，无法直接指定为法术目标！`, 'error');
          return;
        }
        if (
          activeConditions.includes('魅惑') &&
          myPcCombatant?.charmedBy?.combatantId === t.id &&
          spell.attackType !== 'heal' &&
          meta5e.spec.targetDisposition !== 'ally'
        ) {
          pushToast(`💘 你正被【${t.name}】魅惑，无法对其施放有害法术！`, 'error');
          return;
        }
      }
    }

    // V25: Costly material component check for Revivify (300gp diamond)
    if (spell.id === 'sp-revivify' && !scrollOverride) {
      const diamondItem = (character.inventory || []).find(
        (i) => i.quantity > 0 && /钻石|diamond/i.test(i.name)
      );
      if (!diamondItem && (character.currency?.gp ?? 0) < 300) {
        pushToast('💎 施放【回生术】需要消耗价值 300gp 的钻石（背包无钻石且金币不足 300gp）！', 'error');
        return;
      }
    }

    // Helper that actually consumes slot (or scroll) + action + applies spell effect on finalized targetIds
    const executeCast = async (finalTargetIds: string[], aoeGeom?: AoeTemplateGeometry) => {
      if (!isRitualCast && !tryConsumeMyAction(effectiveActionCost)) {
        return;
      }

      if (mmKind && sorcRes && mmCost > 0) {
        updateCharacter((prev) => ({
          ...prev,
          resources: prev.resources.map((r) =>
            r.id === sorcRes.id ? { ...r, current: Math.max(0, r.current - mmCost) } : r
          ),
        }));
        setActiveMetamagic(null);
      }

      if (spell.id === 'sp-revivify' && !scrollOverride) {
        const diamondItem = (character.inventory || []).find(
          (i) => i.quantity > 0 && /钻石|diamond/i.test(i.name)
        );
        if (diamondItem) {
          consumeInventoryItem(diamondItem.id);
        } else if ((character.currency?.gp ?? 0) >= 300) {
          updateCharacter((prev) => ({
            ...prev,
            currency: { ...prev.currency, gp: Math.max(0, prev.currency.gp - 300) },
          }));
        }
      }

      let spentRegularSlotLvl: number | undefined;
      let spentPactSlot = false;
      if (isRitualCast) {
        // Ritual casting spends +10 minutes out of combat, 0 spell slots!
        socket.emit('log:system-note', {
          title: `仪式施法 · ${spell.name}`,
          content: `🕯️【${character.name}】耗时 10 分钟以【仪式施法】施放了【${spell.name}】（不消耗法术位）！`,
        });
      } else if (scrollOverride) {
        if (!scrollOverride.isWandCharge) {
          consumeInventoryItem(scrollOverride.itemId);
        }
      } else if (spell.level >= 1) {
        const lvl = chosenLevel as SpellLevel;
        const regularSlot = character.spellSlots[lvl];
        const hasRegular = regularSlot && regularSlot.used < regularSlot.max;
        if (hasRegular) {
          spentRegularSlotLvl = lvl;
          updateCharacter((prev) => ({
            ...prev,
            spellSlots: {
              ...prev.spellSlots,
              [lvl]: { ...prev.spellSlots[lvl], used: prev.spellSlots[lvl].used + 1 },
            },
          }));
        } else {
          spentPactSlot = true;
          updateCharacter((prev) => ({
            ...prev,
            pactSlots: { ...prev.pactSlots, used: prev.pactSlots.used + 1 },
          }));
        }
      }

      // PHB p.202 Bidirectional Bonus Action Spellcasting Rule
      if (!isRitualCast && myPcCombatant) {
        if (effectiveActionCost === 'bonus') {
          socket.emit('combat:set-turn-flags', {
            combatantId: myPcCombatant.id,
            bonusLeveledSpellCast: true,
          });
        } else if (effectiveActionCost === 'action' && spell.level >= 1) {
          socket.emit('combat:set-turn-flags', {
            combatantId: myPcCombatant.id,
            actionLeveledSpellCast: true,
          });
        }
      }

      if (spell.concentration) {
        const prevConcSpell = character.concentrating ? character.concentrationSpell : '';
        updateCharacter((prev) => {
          const set = new Set<string>(prev.conditions || []);
          set.add('专注');
          return {
            ...prev,
            concentrating: true,
            concentrationSpell: spell.name,
            conditions: Array.from(set),
          };
        });
        if (prevConcSpell && prevConcSpell !== spell.name) {
          // Proactively clear any previous server-side concentration links (fields, force walls, buffs, summons)
          if (myPcCombatant) {
            socket.emit('combat:apply-target-effect', {
              targetCombatantId: myPcCombatant.id,
              kind: 'remove_condition',
              condition: '专注',
              effectName: `切换专注→${spell.name}`,
            });
          }
          socket.emit('log:system-note', {
            title: '专注切换',
            content: `${character.name} 开始专注【${spell.name}】，原专注法术【${prevConcSpell}】已自动终止！`,
          });
        }
        pushToast(`已自动开启【专注】：${spell.name}`, 'gold');
      }

      const targetId = finalTargetIds[0] || undefined;
      const targetCmb = targetId ? combat.combatants.find((c) => c.id === targetId) : undefined;
      const castTag = chosenLevel > spell.level ? ` (${chosenLevel}环升阶)` : '';
      const effectiveDmgExpr = meta5e.scaledDamageExpr || spell.damageExpr;

      // ---- A. MARK / BUFF SPELLS (Hex, Hunter's Mark, Guidance, Bless) — NEVER deal damage on cast! ----
      if (meta5e.isMarkBuff) {
        if (spell.id === 'sp-hex' || spell.id === 'sp-hunters-mark') {
          if (targetCmb) {
            setActiveCombatBuffs({
              markedTarget: {
                targetId: targetCmb.id,
                targetName: targetCmb.name,
                kind: spell.id === 'sp-hex' ? 'hex' : 'hunters_mark',
                extraDice: '1d6',
                damageType: spell.id === 'sp-hex' ? '暗蚀' : '印记附加',
              },
            });
            socket.emit('log:system-note', {
              title: `施放标记法术 · ${spell.name}`,
              content: `${character.name} 对【${targetCmb.name}】施加【${spell.name}】（专注）：之后每次命中该目标将自动附加 +1d6 ${
                spell.id === 'sp-hex' ? '暗蚀' : '额外'
              }伤害！`,
            });
            pushToast(`🔮 已对【${targetCmb.name}】挂上【${spell.name}】标记（命中自动 +1d6）！`, 'gold');
          } else {
            socket.emit('log:system-note', {
              title: `施放法术 · ${spell.name}`,
              content: `${character.name} 施放【${spell.name}】（专注）：每次命中标记目标额外造成 1d6 伤害。`,
            });
          }
          return;
        }
        if (spell.id === 'sp-guidance') {
          const allyName = targetCmb?.name || character.name;
          socket.emit('log:system-note', {
            title: '神导术 (Guidance)',
            content: `${character.name} 对【${allyName}】施放【神导术】（专注 1 分钟）：下一次属性/技能检定可额外加上 +1d4！`,
          });
          pushToast(`✨ 神导术已赋予【${allyName}】（下次检定 +1d4）`, 'gold');
          return;
        }
        if (spell.id === 'sp-bless' || spell.name.includes('祝福术')) {
          const blessIds =
            finalTargetIds.length > 0
              ? finalTargetIds
              : ([myPcCombatant?.id].filter(Boolean) as string[]);
          if (blessIds.length > 0) {
            socket.emit('combat:apply-concentration-links', {
              casterCombatantId: myPcCombatant?.id,
              spellName: `${spell.name}${castTag}`,
              links: blessIds.map((tid) => ({ targetCombatantId: tid, condition: '祝福' as ConditionTag })),
              applyConditionsNow: true,
            });
          }
          const names = blessIds
            .map((id) => combat.combatants.find((c) => c.id === id)?.name)
            .filter(Boolean);
          socket.emit('log:system-note', {
            title: `施放祝福术${castTag}`,
            content: `✨ ${character.name} 对【${names.join('、') || '盟友'}】施放【祝福术】（专注）：目标攻击检定与豁免检定自动叠加 +1d4！`,
          });
          pushToast(`✨ 祝福术生效！已为 ${names.length || 1} 名盟友自动挂载【祝福】(+1d4)！`, 'gold');
          return;
        }
        const names = finalTargetIds
          .map((id) => combat.combatants.find((c) => c.id === id)?.name)
          .filter(Boolean);
        socket.emit('log:system-note', {
          title: `施放增益法术 · ${spell.name}${castTag}`,
          content: `${character.name} 对${names.length > 0 ? `【${names.join('、')}】` : '盟友'}施放【${spell.name}${castTag}】：${spell.summary}`,
        });
        return;
      }

      // ---- B. MULTI-BEAM / MULTI-DART STRIKE QUEUE (Eldritch Blast Lv.5+, Scorching Ray, Magic Missile) ----
      const charFeats = getCharacterFeatsAndInvocations5e(character);
      const isEldritchBlast = spell.id === 'sp-eldritch-blast' || /魔能爆/.test(spell.name);
      const ebAgonizingDmg =
        isEldritchBlast && charFeats.agonizingBlast && spellMod !== 0
          ? `${effectiveDmgExpr || '1d10'}${formatSigned(spellMod)}`
          : effectiveDmgExpr || '1d10';
      const ebRangeFt = isEldritchBlast && charFeats.eldritchSpear ? 300 : meta5e.castRangeFt || 120;

      if (
        spell.id === 'sp-magic-missile' ||
        spell.id === 'sp-scorching-ray' ||
        (isEldritchBlast && meta5e.strikeCount > 1)
      ) {
        const isAutoHit = spell.id === 'sp-magic-missile';
        setActiveStrikeQueue({
          id: `sq-sp-${Date.now()}`,
          kind:
            spell.id === 'sp-magic-missile'
              ? 'magic_missile'
              : spell.id === 'sp-scorching-ray'
                ? 'scorching_ray'
                : 'eldritch_blast',
          label: `${spell.name}${castTag}${isEldritchBlast && charFeats.agonizingBlast ? '·苦痛' : ''}`,
          remaining: meta5e.strikeCount,
          total: meta5e.strikeCount,
          isAutoHit,
          attackBonus: effectiveSpellAtkBonus,
          damageExpr: isEldritchBlast ? ebAgonizingDmg : effectiveDmgExpr || '1d10',
          damageType: spell.damageType || '力场',
          range: { kind: 'ranged', normalFt: ebRangeFt },
          isMelee: false,
          isWeaponAttack: false,
        });
        socket.emit('log:system-note', {
          title: `施放多段法术 · ${spell.name}${castTag}`,
          content: `${character.name} 施放【${spell.name}${castTag}】，激活 ${meta5e.strikeCount} ${
            isAutoHit ? '发必中飞弹' : '道独立法术攻击'
          }${isEldritchBlast && charFeats.agonizingBlast ? `（苦痛魔爆每束 ${formatSigned(spellMod)} 伤）` : ''}${
            isEldritchBlast && charFeats.repellingBlast ? '（斥力魔爆命中击退 10 尺）' : ''
          }！`,
        });
        pushToast(`✨ 【${spell.name}】已激活 ${meta5e.strikeCount} 次发射队列，请在上方逐发结算！`, 'gold');
        return;
      }

      // ---- B2. V24 5e SLEEP SPELL (5d8 + 2d8/slot HP Pool, Ascending HP, Elf Immunity, Wake-on-Damage!) ----
      if (spell.id === 'sp-sleep' || spell.name.includes('睡眠术')) {
        socket.emit(
          'combat:cast-sleep',
          {
            casterName: character.name,
            castLevel: Math.max(1, chosenLevel),
            targetCombatantIds: finalTargetIds,
            aoeGeometry: aoeGeom,
            aoeExcludeCasterId: myPcCombatant?.id,
          },
          (res: { ok: boolean; poolTotal?: number; sleptNames?: string[] }) => {
            if (res?.ok) {
              pushToast(
                `💤 睡眠术生命池 ${res.poolTotal}：${
                  res.sleptNames?.length ? `催眠 ${res.sleptNames.join('、')}` : '无人入睡'
                }`,
                'gold'
              );
            }
          }
        );
        return;
      }

      // ---- C0. V21+V24 TELEPORTATION SPELLS (Misty Step 30ft & Dimension Door 500ft!) ----
      if (
        spell.id === 'sp-misty-step' ||
        spell.name.includes('迷踪步') ||
        spell.id === 'sp-dimension-door' ||
        spell.name.includes('次元门')
      ) {
        const isDimDoor = spell.id === 'sp-dimension-door' || spell.name.includes('次元门');
        const teleportMaxFt = isDimDoor ? 500 : 30;
        const myTok =
          (myPcCombatant && battleMap
            ? findTokenForCombatant(myPcCombatant, battleMap.tokens)
            : undefined) ||
          battleMap?.tokens.find((t) => t.kind === 'PC' && t.ownerClientId === clientId);
        if (!myTok) {
          if (scrollOverride) {
            updateCharacter((prev) => ({
              ...prev,
              inventory: (prev.inventory || []).map((i) =>
                i.id === scrollOverride.itemId ? { ...i, quantity: i.quantity + 1 } : i
              ),
            }));
          } else if (spentPactSlot) {
            updateCharacter((prev) => ({
              ...prev,
              pactSlots: { ...prev.pactSlots, used: Math.max(0, prev.pactSlots.used - 1) },
            }));
          } else if (spentRegularSlotLvl) {
            const lvl = spentRegularSlotLvl as SpellLevel;
            updateCharacter((prev) => ({
              ...prev,
              spellSlots: {
                ...prev.spellSlots,
                [lvl]: { ...prev.spellSlots[lvl], used: Math.max(0, prev.spellSlots[lvl].used - 1) },
              },
            }));
          }
          if (myPcCombatant && (spell.actionCost === 'bonus' || spell.actionCost === 'action')) {
            spendTurnEconomy(myPcCombatant.id, spell.actionCost, 1);
          }
          pushToast(`⚠️ 战棋地图上尚未放置你的角色棋子，请先放置棋子后再施放${spell.name}（消耗已退回）！`, 'warn');
          return;
        }
        setPendingTeleport({
          sourceSpellName: `${spell.name}${scrollOverride ? '（卷轴）' : ''}`,
          maxDistanceFt: teleportMaxFt,
          tokenId: myTok.id,
          combatantId: myPcCombatant?.id,
          refundSlotLevel: spentRegularSlotLvl,
          refundIsPact: spentPactSlot,
          refundScrollItemId: scrollOverride?.itemId,
          refundActionCost:
            spell.actionCost === 'bonus' || spell.actionCost === 'action'
              ? spell.actionCost
              : undefined,
        });
        setActiveTab('map');
        pushToast(`✨ ${spell.name}就绪！请在战棋地图 ${teleportMaxFt} 尺范围内左键点击任意空地瞬间传送！`, 'gold');
        return;
      }

      // ---- C0.5 V22 5e REVIVIFY (3rd-Level Necromancy, Touch 5ft -> Revives 3-fail Dead/0 HP Ally at 1 HP!) ----
      if (spell.id === 'sp-revivify' || spell.name.includes('回生术')) {
        if (!targetId) {
          pushToast('请先锁定 1 名 5 尺内阵亡或濒死的队友，再施放【回生术】！', 'warn');
          return;
        }
        socket.emit(
          'combat:revivify',
          {
            actorCombatantId: myPcCombatant?.id,
            actorName: character.name,
            targetCombatantId: targetId,
            viaScroll: Boolean(scrollOverride),
          },
          (res: { ok: boolean; error?: string }) => {
            if (!res?.ok) {
              if (scrollOverride) {
                updateCharacter((prev) => ({
                  ...prev,
                  inventory: (prev.inventory || []).map((i) =>
                    i.id === scrollOverride.itemId ? { ...i, quantity: i.quantity + 1 } : i
                  ),
                }));
              } else if (spentPactSlot) {
                updateCharacter((prev) => ({
                  ...prev,
                  pactSlots: { ...prev.pactSlots, used: Math.max(0, prev.pactSlots.used - 1) },
                }));
              } else if (spentRegularSlotLvl) {
                const lvl = spentRegularSlotLvl as SpellLevel;
                updateCharacter((prev) => ({
                  ...prev,
                  spellSlots: {
                    ...prev.spellSlots,
                    [lvl]: { ...prev.spellSlots[lvl], used: Math.max(0, prev.spellSlots[lvl].used - 1) },
                  },
                }));
              }
              if (myPcCombatant) spendTurnEconomy(myPcCombatant.id, 'action', 1);
              pushToast(`🚫 ${res?.error || '回生术施放失败（消耗已退回）'}`, 'error');
            } else {
              pushToast(`✨ 【回生术】生效！已成功复活【${targetCmb?.name || '队友'}】（1 HP）！`, 'gold');
            }
          }
        );
        return;
      }

      // ---- C. ICONIC NUMERIC BUFF SPELLS ----
      if (spell.id === 'sp-mage-armor' || spell.id === 'sp-armor-of-shadows') {
        if (!targetId || targetId === myPcCombatant?.id) {
          const wearingArmor = (character.inventory || []).some((i) => i.equipped && i.kind === 'armor');
          if (wearingArmor) {
            pushToast('⚠️ 你当前穿着护甲，【法师护甲】仅对未着甲生物生效！', 'warn');
          } else {
            const targetAc = 13 + calcAbilityMod(character.abilities.dex);
            const delta = Math.max(0, targetAc - character.ac);
            if (myPcCombatant && delta > 0) {
              socket.emit('combat:manage-buff', {
                action: 'add',
                combatantId: myPcCombatant.id,
                buff: {
                  name: '法师护甲 (8小时)',
                  polarity: 'buff',
                  acBonus: delta,
                  durationMode: 'permanent',
                  note: `未着甲基础 AC = 13 + 敏捷 (${targetAc})，长休或穿甲后结束`,
                },
              });
            } else if (delta > 0) {
              updateCharacter((prev) => ({ ...prev, ac: targetAc }));
            }
            pushToast(`🛡️ 法师护甲生效：基础 AC 提升至 ${targetAc}（持续 8 小时）！`, 'gold');
          }
        } else if (targetCmb) {
          socket.emit('combat:manage-buff', {
            action: 'add',
            combatantId: targetCmb.id,
            buff: {
              name: '法师护甲 (8小时)',
              polarity: 'buff',
              acBonus: 3,
              durationMode: 'permanent',
              note: '未着甲基础 AC = 13 + 敏捷调整值（+3 基础 AC 增益）',
            },
          });
          pushToast(`🛡️ 已为盟友【${targetCmb.name}】施加法师护甲 Buff（+3 AC，持续 8 小时）！`, 'gold');
        }
      } else if (spell.id === 'sp-shield') {
        updateCharacter((prev) => ({ ...prev, tempAcBonus: 5 }));
        if (myPcCombatant) {
          socket.emit('combat:set-turn-flags', {
            combatantId: myPcCombatant.id,
            tempAcBonus: 5,
          });
        }
        pushToast(`🛡️ 护盾术生效：AC 临时 +5（当前 ${character.ac + 5}，下回合开始自动还原）！`, 'gold');
      } else if (spell.id === 'sp-armor-of-agathys') {
        const tempGain = meta5e.tempHp || 5 * Math.max(1, chosenLevel);
        updateCharacter((prev) => ({
          ...prev,
          hp: { ...prev.hp, temp: Math.max(prev.hp.temp, tempGain) },
        }));
        if (myPcCombatant) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: myPcCombatant.id,
            kind: 'agathys',
            amount: tempGain,
            effectName: `艾嘉西斯之铠(${chosenLevel}环)`,
            sourceName: character.name,
          });
        }
        pushToast(`❄️ 艾嘉西斯之铠(${chosenLevel}环)生效：获得 ${tempGain} 点临时 HP 与近战 ${tempGain} 寒冷反伤！`, 'gold');
        return;
      } else if (spell.id === 'sp-invisibility' || spell.id === 'sp-greater-invisibility') {
        const invTargets = finalTargetIds.length > 0 ? finalTargetIds : ([myPcCombatant?.id].filter(Boolean) as string[]);
        if (invTargets.length > 0) {
          socket.emit('combat:apply-concentration-links', {
            casterCombatantId: myPcCombatant?.id,
            spellName: `${spell.name}${castTag}`,
            links: invTargets.map((tid) => ({ targetCombatantId: tid, condition: '隐形' as ConditionTag })),
            applyConditionsNow: true,
            invisibilityKind: spell.id === 'sp-greater-invisibility' ? 'greater' : 'normal',
          });
          pushToast(
            spell.id === 'sp-greater-invisibility'
              ? '👻 高等隐形术生效：攻击或施法也不会现形！'
              : '👻 隐形术生效：攻击或施法后将自动现形！',
            'gold'
          );
        }
        return;
      } else if (spell.id === 'sp-haste') {
        const hasteTarget = targetCmb || myPcCombatant;
        if (hasteTarget) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: hasteTarget.id,
            kind: 'haste',
            effectName: '加速术',
            sourceName: character.name,
          });
          socket.emit('combat:apply-concentration-links', {
            casterCombatantId: myPcCombatant?.id,
            spellName: '加速术',
            links: [{ targetCombatantId: hasteTarget.id, condition: '加速' }],
            applyConditionsNow: false,
          });
          pushToast(`⚡ 加速术生效：【${hasteTarget.name}】AC +2、敏豁优势、移速翻倍、每回合额外 +1 动作！`, 'gold');
        }
        return;
      } else if (spell.id === 'sp-shield-of-faith') {
        const sofTarget = targetCmb || myPcCombatant;
        if (sofTarget) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: sofTarget.id,
            kind: 'shield_of_faith',
            effectName: '信仰护盾',
            sourceName: character.name,
          });
          socket.emit('combat:apply-concentration-links', {
            casterCombatantId: myPcCombatant?.id,
            spellName: '信仰护盾',
            links: [{ targetCombatantId: sofTarget.id, condition: '信仰护盾' }],
            applyConditionsNow: false,
          });
          pushToast(`🛡️ 信仰护盾已施放于【${sofTarget.name}】（专注期间 AC +2）！`, 'gold');
        }
        return;
      } else if (spell.id === 'sp-dispel-magic') {
        const dispTarget = targetCmb || myPcCombatant;
        if (dispTarget) {
          socket.emit('combat:cast-dispel-magic', {
            casterCombatantId: myPcCombatant?.id,
            casterName: character.name,
            targetCombatantId: dispTarget.id,
            castLevel: chosenLevel,
            spellAbilityMod: spellMod,
          });
          pushToast(`✨ 已对【${dispTarget.name}】施放 ${chosenLevel} 环【解除魔法】！`, 'gold');
        }
        return;
      } else if (spell.id === 'sp-pass-without-trace') {
        if (myPcCombatant) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: myPcCombatant.id,
            casterCombatantId: myPcCombatant.id,
            kind: 'pass_without_trace',
            effectName: '行动无踪',
            sourceName: character.name,
          });
        }
        pushToast('🌫️ 行动无踪生效：30 尺内全体盟友隐匿检定 +10（专注 1 小时）！', 'gold');
        return;
      } else if (spell.id === 'sp-wall-of-force') {
        const wTarget = targetCmb || myPcCombatant;
        if (wTarget) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: wTarget.id,
            casterCombatantId: myPcCombatant?.id,
            kind: 'wall_of_force',
            effectName: '力墙术',
            sourceName: character.name,
          });
        }
        pushToast('🔷 力墙术已在地图上生成不可穿透的透明力场墙（专注中断自动消散）！', 'gold');
        return;
      } else if (spell.id === 'sp-forcecage') {
        const cTarget = targetCmb || myPcCombatant;
        if (cTarget) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: cTarget.id,
            casterCombatantId: myPcCombatant?.id,
            kind: 'forcecage',
            effectName: '力场监牢',
            sourceName: character.name,
          });
        }
        pushToast('💠 力场监牢已在目标四周筑起 20×20 尺力场囚笼（无需专注）！', 'gold');
        return;
      } else if (spell.id === 'sp-fly') {
        const flyTargets =
          finalTargetIds.length > 0
            ? finalTargetIds
            : ([myPcCombatant?.id].filter(Boolean) as string[]);
        for (const tid of flyTargets) {
          socket.emit('combat:apply-target-effect', {
            targetCombatantId: tid,
            kind: 'fly',
            effectName: `飞行术${castTag}`,
            sourceName: character.name,
          });
        }
        if (flyTargets.length > 0) {
          socket.emit('combat:apply-concentration-links', {
            casterCombatantId: myPcCombatant?.id,
            spellName: `飞行术${castTag}`,
            links: flyTargets.map((tid) => ({ targetCombatantId: tid, condition: '飞行术' as ConditionTag })),
            applyConditionsNow: false,
          });
        }
        pushToast('🦅 飞行术生效：目标获得 60 尺飞行速度并升空 10 尺（专注 10 分钟）！', 'gold');
        return;
      } else if (spell.id === 'sp-light') {
        const lightTarget = targetCmb || myPcCombatant;
        const lightTok =
          lightTarget && battleMap
            ? findTokenForCombatant(lightTarget, battleMap.tokens)
            : undefined;
        if (battleMap && lightTok) {
          socket.emit('map:update-lighting', {
            addSource: {
              name: `光亮术 · ${lightTarget?.name || character.name}`,
              x: lightTok.x,
              y: lightTok.y,
              brightRadiusFt: 20,
              dimRadiusFt: 20,
              color: '#fde68a',
              attachedTokenId: lightTok.id,
              durationMinutes: 60,
            },
          });
        } else {
          socket.emit('log:system-note', {
            title: '施放法术 · 光亮术',
            content: `💡【${character.name}】对【${lightTarget?.name || character.name}】施放【光亮术】，照亮 20 尺明亮 + 20 尺微光区域（持续 1 小时）。`,
          });
        }
        pushToast(`💡 光亮术已附着于【${lightTarget?.name || character.name}】（20/40 尺光照）！`, 'gold');
        return;
      } else if (spell.id === 'sp-conjure-animals') {
        const myTok =
          myPcCombatant && battleMap
            ? findTokenForCombatant(myPcCombatant, battleMap.tokens)
            : undefined;
        const gs = battleMap?.gridSize || 64;
        const baseX = myTok ? myTok.x : gs * 4;
        const baseY = myTok ? myTok.y : gs * 4;
        // PHB p.225 upcasting: 3rd = 2 wolves (CR1/2..1), 5th = 4, 7th = 6, 9th = 8
        const wolfCount = chosenLevel >= 9 ? 8 : chosenLevel >= 7 ? 6 : chosenLevel >= 5 ? 4 : 2;
        if (battleMap) {
          const offsets = [
            { dx: gs, dy: 0 },
            { dx: 0, dy: gs },
            { dx: -gs, dy: 0 },
            { dx: 0, dy: -gs },
            { dx: gs, dy: gs },
            { dx: -gs, dy: gs },
            { dx: gs, dy: -gs },
            { dx: -gs, dy: -gs },
          ].slice(0, wolfCount);
          const createdIds: string[] = [];
          await Promise.all(
            offsets.map(
              (off, idx) =>
                new Promise<void>((res) => {
                  socket.emit(
                    'token:add',
                    {
                      token: {
                        name: `${character.name}·召唤狼 #${idx + 1}`,
                        kind: 'Companion',
                        companionKind: 'summon',
                        ownerClientId: clientId,
                        x: Math.max(gs / 2, Math.round(baseX + off.dx)),
                        y: Math.max(gs / 2, Math.round(baseY + off.dy)),
                        sizeInCells: 1,
                        color: '#10b981',
                        isHidden: false,
                        label: `狼${idx + 1}`,
                      },
                    },
                    (ack: { ok?: boolean; tokenId?: string }) => {
                      if (ack?.ok && ack.tokenId) createdIds.push(ack.tokenId);
                      res();
                    }
                  );
                })
            )
          );
          if (myPcCombatant && createdIds.length > 0) {
            socket.emit('combat:apply-target-effect', {
              targetCombatantId: myPcCombatant.id,
              casterCombatantId: myPcCombatant.id,
              kind: 'summon_link',
              effectName: `动物召唤术${castTag}`,
              summonedTokenIds: createdIds,
            });
          }
        }
        socket.emit('log:system-note', {
          title: `施放法术 · 动物召唤术${castTag}`,
          content: `🐺【${character.name}】专注施放【动物召唤术${castTag}】，已在战棋地图旁召唤 ${wolfCount} 只受控从属棋子（专注中断自动消散）！`,
        });
        pushToast(`🐺 动物召唤术：已在地图旁生成 ${wolfCount} 只召唤从属棋子！`, 'gold');
        return;
      } else if (spell.id === 'sp-polymorph') {
        const polyTarget = targetCmb || myPcCombatant;
        if (polyTarget) {
          const isWillingAlly = polyTarget.type !== 'monster';
          if (isWillingAlly) {
            const beast =
              SRD_WILD_SHAPE_BEASTS.find((b) => b.id === 'ws-brown-bear') || SRD_WILD_SHAPE_BEASTS[0];
            socket.emit('combat:cast-polymorph', {
              casterCombatantId: myPcCombatant?.id,
              casterName: character.name,
              targetCombatantId: polyTarget.id,
              beastForm: {
                beastId: beast.id,
                name: `变形 · ${beast.name}`,
                cr: beast.cr,
                hp: beast.maxHp,
                maxHp: beast.maxHp,
                ac: beast.ac,
                speed: beast.speed,
                sizeInCells: beast.sizeInCells,
                abilities: beast.abilities,
                traits: beast.traits,
                actions: beast.actions,
              },
            });
            pushToast(`🦖 变形术生效：【${polyTarget.name}】已化身为【${beast.name}】！`, 'gold');
            return;
          }
          // Unwilling enemy falls through to Section F WIS save (server auto-polymorphs into Sheep on failed save!)
        }
      } else if (spell.id === 'sp-spiritual-weapon' && myPcCombatant) {
        // V25: Activate persistent Spiritual Weapon (10 rounds, subsequent turns cost Bonus Action only, 0 spell slots!)
        socket.emit('combat:apply-target-effect', {
          targetCombatantId: myPcCombatant.id,
          kind: 'spiritual_weapon',
          effectName: '灵体武器',
          sourceName: character.name,
          castLevel: chosenLevel,
          damageExpr: meta5e.scaledDamageExpr || '1d8',
        });
        if (
          battleMap &&
          !battleMap.tokens.some(
            (t) =>
              t.kind === 'Companion' &&
              t.companionKind === 'spiritual_weapon' &&
              t.ownerClientId === clientId
          )
        ) {
          const myTok = findTokenForCombatant(myPcCombatant, battleMap.tokens);
          const gs = battleMap.gridSize || 64;
          socket.emit('token:add', {
            token: {
              name: `${character.name}·灵体武器`,
              kind: 'Companion',
              companionKind: 'spiritual_weapon',
              ownerClientId: clientId,
              x: myTok ? myTok.x + gs : gs * 4,
              y: myTok ? myTok.y : gs * 4,
              sizeInCells: 1,
              color: '#38bdf8',
              isHidden: false,
              label: '⚔️',
            },
          });
        }
      }

      // V25: Persistent Map Hazard Zone creation for Spirit Guardians, Web, Grease, Silence, Darkness, Wall of Fire, Hunger of Hadar, Moonbeam!
      if (
        [
          'sp-spirit-guardians',
          'sp-web',
          'sp-grease',
          'sp-silence',
          'sp-darkness',
          'sp-wall-of-fire',
          'sp-hunger-of-hadar',
          'sp-moonbeam',
        ].includes(spell.id)
      ) {
        const hzKind =
          spell.id === 'sp-spirit-guardians'
            ? 'spirit_guardians'
            : spell.id === 'sp-web'
              ? 'web'
              : spell.id === 'sp-grease'
                ? 'grease'
                : spell.id === 'sp-silence'
                  ? 'silence'
                  : spell.id === 'sp-darkness'
                    ? 'darkness'
                    : spell.id === 'sp-wall-of-fire'
                      ? 'wall_of_fire'
                      : spell.id === 'sp-hunger-of-hadar'
                        ? 'hunger_of_hadar'
                        : 'custom';
        const fallbackAnchorTok =
          battleMap &&
          (hzKind === 'spirit_guardians'
            ? myPcCombatant && findTokenForCombatant(myPcCombatant, battleMap.tokens)
            : (targetCmb && findTokenForCombatant(targetCmb, battleMap.tokens)) ||
              (myPcCombatant && findTokenForCombatant(myPcCombatant, battleMap.tokens)));
        const effGeom =
          aoeGeom ||
          (fallbackAnchorTok
            ? {
                shape: (meta5e.spec.aoeShape === 'cube'
                  ? 'cube'
                  : meta5e.spec.aoeShape === 'line'
                    ? 'line'
                    : 'sphere') as 'sphere' | 'cube' | 'line',
                originX: fallbackAnchorTok.x,
                originY: fallbackAnchorTok.y,
                angleRad: 0,
                sizeFt: meta5e.spec.aoeSizeFt || 20,
                widthFt: meta5e.spec.aoeWidthFt,
              }
            : undefined);
        const hzColor =
          hzKind === 'spirit_guardians'
            ? '#facc15'
            : hzKind === 'web'
              ? '#e2e8f0'
              : hzKind === 'grease'
                ? '#d97706'
                : hzKind === 'silence'
                  ? '#818cf8'
                  : hzKind === 'darkness'
                    ? '#0f172a'
                    : hzKind === 'wall_of_fire'
                      ? '#ef4444'
                      : spell.id === 'sp-moonbeam'
                        ? '#e0f2fe'
                        : '#7e22ce';
        if (effGeom) {
          socket.emit('map:add-hazard-zone', {
            linkConcentration: Boolean(spell.concentration),
            zone: {
              name: `${spell.name}${castTag}`,
              kind: hzKind,
              shape: effGeom.shape === 'cone' ? 'sphere' : effGeom.shape,
              x: Math.round(effGeom.originX),
              y: Math.round(effGeom.originY),
              sizeFt: effGeom.sizeFt,
              widthFt: effGeom.widthFt,
              angleDeg: Math.round((effGeom.angleRad * 180) / Math.PI),
              attachedToCombatantId: hzKind === 'spirit_guardians' ? myPcCombatant?.id : undefined,
              casterCombatantId: myPcCombatant?.id,
              casterName: character.name,
              casterSide: 'party',
              color: hzColor,
              saveAbility: spell.saveAbility,
              saveDc: spell.saveAbility ? effectiveSpellSaveDc : undefined,
              damageExpr: hzKind === 'hunger_of_hadar' ? '2d6' : meta5e.scaledDamageExpr,
              damageType: hzKind === 'hunger_of_hadar' ? '寒冷' : spell.damageType,
              saveHalfOnSuccess:
                hzKind === 'hunger_of_hadar' ? false : spell.saveHalfOnSuccess,
              applyConditionOnFail: spell.applyConditionOnFail,
              difficultTerrain:
                hzKind === 'web' ||
                hzKind === 'grease' ||
                hzKind === 'spirit_guardians' ||
                hzKind === 'hunger_of_hadar',
              silences: hzKind === 'silence',
              blocksSight: hzKind === 'darkness' || hzKind === 'hunger_of_hadar',
            },
          });
        }
        // Per 5e PHB: Spirit Guardians, Web, Hunger of Hadar, Silence, Darkness, Moonbeam trigger on turn-start / entry (NOT an extra immediate cast save)!
        // Grease & Wall of Fire DO force an immediate save on cast, so those two fall through to Section F.
        if (
          hzKind === 'spirit_guardians' ||
          hzKind === 'web' ||
          hzKind === 'hunger_of_hadar' ||
          hzKind === 'silence' ||
          hzKind === 'darkness' ||
          spell.id === 'sp-moonbeam'
        ) {
          pushToast(`🌀 已在地图部署持续场地【${spell.name}${castTag}】！`, 'gold');
          return;
        }
      }

      // ---- D. SINGLE-BEAM SPELL ATTACK -> Two-Step Gated Hit -> Damage Flow! ----
      if (spell.attackType === 'spell') {
        const parsed = parseRangeStringFt(spell.range, 'ranged');
        // Twinned Spell on single-target spell attack with 2 targets -> launch 2-strike queue so BOTH targets are attacked!
        if (mmKind === 'twin' && finalTargetIds.length >= 2 && effectiveDmgExpr) {
          const shouldAddSpellMod =
            meta5e.addSpellModToDamage || (isEldritchBlast && charFeats.agonizingBlast);
          const finalDmgExpr =
            shouldAddSpellMod && spellMod !== 0
              ? `${effectiveDmgExpr}${formatSigned(spellMod)}`
              : effectiveDmgExpr;
          setActiveStrikeQueue({
            id: `sq-twin-${Date.now()}`,
            kind: 'spell_beam',
            label: `孪生 · ${spell.name}${castTag}`,
            total: 2,
            remaining: 2,
            isAutoHit: false,
            isWeaponAttack: false,
            isMelee: parsed.kind === 'melee',
            attackBonus: effectiveSpellAtkBonus,
            damageExpr: finalDmgExpr,
            damageType: spell.damageType || '魔法',
            range: parsed,
          });
          pushToast(`✨ 【孪生法术】已就绪：请依次对 2 名目标发动【${spell.name}】攻击！`, 'gold');
          return;
        }
        const rc = targetCmb
          ? evaluateActionRange5e({
              attacker: myPcCombatant,
              target: targetCmb,
              battleMap,
              combatants: combat.combatants,
              range: parsed,
              isAttackRoll: true,
            })
          : { status: 'no_tokens' as const };
        const spBb = computeBlessBaneRollModifier5e(activeConditions);
        const spBuff = evaluateCustomBuffModifiers5e(myPcCombatant?.customBuffs || character.customBuffs);
        const vowAdv = Boolean(targetCmb && activeCombatBuffs.vowOfEnmityTargetId === targetCmb.id);
        const spExhDis = (character.exhaustion || 0) >= 3;
        const spHasAdv =
          defaultAdvantage === 'advantage' || vowAdv || spBuff.attackAdvantage === 'advantage';
        const condEval = computeAttackAdvantage5e({
          attackerConditions: activeConditions,
          targetConditions: targetCmb?.conditions,
          attackerSensesText: character.featuresAndNotes,
          targetSensesText: targetCmb?.statBlock?.senses,
          isMelee: parsed.kind === 'melee',
          distanceFt: rc.distanceFt,
          rangeDisadvantageReason:
            [
              rc.status === 'disadvantage' ? rc.reason : '',
              spExhDis ? '力竭 3+ 级攻击劣势' : '',
              defaultAdvantage === 'disadvantage' ? '手动劣势' : '',
              spBuff.attackAdvantage === 'disadvantage' ? '减益攻击劣势' : '',
            ]
              .filter(Boolean)
              .join('；') || undefined,
          userOverride: spHasAdv ? 'advantage' : undefined,
        });

        const spBonusLabels = [spBb.label || '', ...spBuff.attackLabels, mmKind === 'empowered' ? '强效重掷低骰' : ''].filter(Boolean);
        const spEffectiveAdv = condEval.mode;
        const hitEntry = await rollDice({
          expression: `1d20${formatSigned(effectiveSpellAtkBonus)}${spBb.exprSuffix}${spBuff.attackExprSuffix}`,
          label: `施放【${spell.name}${castTag}${scrollOverride ? ' · 卷轴' : ''}】· 法术攻击${spBonusLabels.length ? ` (${spBonusLabels.join(' / ')})` : ''}`,
          advantage: spEffectiveAdv,
          senderOverride: character.name,
          meta: {
            isAttack: true,
            isSpellCast: true,
            attackerCombatantId: myPcCombatant?.id,
            targetCombatantId: targetId,
            attackAutoCrit: condEval.autoCritOnHit,
            repellingPushFt: isEldritchBlast && charFeats.repellingBlast ? 10 : undefined,
            rangeNote: rc.status === 'disadvantage' ? rc.reason : undefined,
            conditionAdvNote: condEval.summary || undefined,
          },
        });

        if (hitEntry?.roll && effectiveDmgExpr) {
          const hitOutcome: 'hit' | 'miss' | 'untargeted' = !targetId
            ? 'untargeted'
            : hitEntry.meta?.attackHit
              ? 'hit'
              : 'miss';
          const shouldAddSpellMod =
            meta5e.addSpellModToDamage || (isEldritchBlast && charFeats.agonizingBlast);
          const finalDmgExpr =
            shouldAddSpellMod && spellMod !== 0
              ? `${effectiveDmgExpr}${formatSigned(spellMod)}`
              : effectiveDmgExpr;
          const mark = activeCombatBuffs.markedTarget;
          const hexApplies =
            hitOutcome !== 'miss' && mark && mark.kind === 'hex' && targetId && mark.targetId === targetId;

          setPendingHitAttack({
            id: `ph-${Date.now()}`,
            actorKind: 'pc',
            actorId: myPcCombatant?.id,
            actorName: character.name,
            attackId: spell.id,
            attackName: `${spell.name}${castTag}`,
            targetId,
            targetName: targetCmb?.name,
            outcome: hitOutcome,
            rollTotal: hitEntry.roll.total,
            attackBonus: effectiveSpellAtkBonus,
            isCrit: Boolean(hitEntry.roll.isCritSuccess),
            isAutoCrit: hitOutcome === 'hit' && condEval.autoCritOnHit,
            damageExpr: finalDmgExpr,
            damageType: spell.damageType || '魔法',
            isWeaponAttack: false,
            isMelee: parsed.kind === 'melee',
            gwfEligible: mmKind === 'empowered',
            typedRiders:
              hexApplies && mark
                ? [
                    {
                      label: '脆弱诅咒',
                      diceExpr: mark.extraDice,
                      damageType: mark.damageType || '暗蚀',
                    },
                  ]
                : undefined,
          });
          if (hitOutcome === 'miss') {
            pushToast(`❌ 【${spell.name}】法术攻击未命中，伤害已锁定`, 'info');
          }
        }
        return;
      }

      // ---- E. HEAL SPELL (Single or AoE Mass Cure Wounds + Life Cleric Disciple of Life!) ----
      if (spell.attackType === 'heal' && effectiveDmgExpr) {
        const lifeDomainBonus =
          character.subclass === '生命领域' && chosenLevel >= 1 ? 2 + chosenLevel : 0;
        const lifeTag = lifeDomainBonus > 0 ? `（含生命门徒 +${lifeDomainBonus}）` : '';
        const isFixedHealSpell = spell.id === 'sp-heal';
        const fixedHealBase = isFixedHealSpell ? 70 + Math.max(0, chosenLevel - 6) * 10 : 0;
        const totalHealMod = spellMod + lifeDomainBonus;
        const healExpr = isFixedHealSpell
          ? String(fixedHealBase + lifeDomainBonus)
          : totalHealMod === 0
            ? effectiveDmgExpr
            : `${effectiveDmgExpr}${formatSigned(totalHealMod)}`;
        if (isFixedHealSpell) {
          const fixedHeal = fixedHealBase + lifeDomainBonus;
          if (targetId) {
            socket.emit('combat:apply-target-effect', {
              targetCombatantId: targetId,
              kind: 'heal',
              amount: fixedHeal,
              effectName: `${spell.name}${castTag}${lifeTag}`,
              sourceName: character.name,
            });
            // 5e PHB p.250 Heal also ends Blindness/Deafness/Disease!
            if (targetCmb?.conditions.includes('失明')) {
              socket.emit('combat:apply-target-effect', {
                targetCombatantId: targetId,
                kind: 'remove_condition',
                condition: '失明',
                effectName: '医疗术',
                sourceName: character.name,
              });
            }
          } else {
            updateCharacter((prev) => ({
              ...prev,
              hp: { ...prev.hp, current: Math.min(prev.hp.max, prev.hp.current + fixedHeal) },
            }));
            pushToast(`💚 医疗术${lifeTag}生效：自动恢复 ${fixedHeal} 点生命值！`, 'gold');
          }
        } else if (finalTargetIds.length > 1) {
          // Mass Cure Wounds: roll ONCE and apply to all covered targets (up to 6)!
          const healEntry = await rollDice({
            expression: healExpr,
            label: `施放【${spell.name}${castTag}】· 群体治疗量${lifeTag}`,
            advantage: 'normal',
            senderOverride: character.name,
            consumeInspiration: false,
          });
          const healAmt = healEntry?.roll?.total || 0;
          if (healAmt > 0) {
            for (const tid of finalTargetIds) {
              socket.emit('combat:apply-target-effect', {
                targetCombatantId: tid,
                kind: 'heal',
                amount: healAmt,
                effectName: `${spell.name}${castTag}${lifeTag}`,
                sourceName: character.name,
              });
            }
          }
        } else {
          const healEntry = await rollDice({
            expression: healExpr,
            label: `施放【${spell.name}${castTag}】· 治疗量${lifeTag}`,
            advantage: 'normal',
            senderOverride: character.name,
            consumeInspiration: false,
            meta: targetId ? { targetCombatantId: targetId, applyEffect: 'heal' } : undefined,
          });
          if (!targetId && healEntry?.roll) {
            const heal = healEntry.roll.total;
            const before = character.hp.current;
            const after = Math.min(character.hp.max, before + heal);
            updateCharacter((prev) => ({
              ...prev,
              hp: { ...prev.hp, current: after },
            }));
            pushToast(`💚 ${spell.name}${castTag}${lifeTag} 自动为你恢复 ${heal} HP（${before} → ${after}）`, 'gold');
          }
        }
        return;
      }

      // ---- F. SAVE SPELL -> Save-First & Multi-Target (AoE) Batch! ----
      if (spell.attackType === 'save' && spell.saveAbility) {
        const failCond: ConditionTag | undefined =
          (spell.applyConditionOnFail as ConditionTag | undefined) ||
          (spell.id === 'sp-faerie-fire' || spell.name.includes('妖火')
            ? '妖火'
            : spell.id === 'sp-bane' || spell.name.includes('灾祸')
              ? '灾祸'
              : undefined);
        if (finalTargetIds.length > 0 || aoeGeom) {
          const carefulProtectedIds =
            mmKind === 'careful'
              ? combat.combatants
                  .filter((c) => c.type === 'pc' || c.faction === 'ally')
                  .slice(0, Math.max(1, calcAbilityMod(character.abilities.cha)))
                  .map((c) => c.id)
              : undefined;
          socket.emit(
            'combat:initiate-save',
            {
              sourceName: character.name,
              effectName: `${spell.name}${castTag}${scrollOverride ? '（卷轴）' : ''}`,
              targetCombatantIds: finalTargetIds,
              saveAbility: spell.saveAbility,
              saveDc: effectiveSpellSaveDc,
              damageExpr: effectiveDmgExpr,
              damageType: spell.damageType,
              saveHalfOnSuccess: spell.saveHalfOnSuccess,
              applyConditionOnFail: failCond,
              aoeGeometry: aoeGeom,
              aoeExcludeCasterId:
                meta5e.spec.targetDisposition !== 'ally' ? myPcCombatant?.id : undefined,
              aoeDispositionFilter: meta5e.spec.targetDisposition,
              carefulProtectedIds,
            },
            (res: { ok: boolean; hiddenCaughtCount?: number }) => {
              if (res?.ok) {
                const totalCaught = finalTargetIds.length + (res.hiddenCaughtCount || 0);
                pushToast(
                  totalCaught > 0
                    ? `✨ 已对范围内目标发起【${spell.name}${castTag}】豁免（DC ${effectiveSpellSaveDc}）！`
                    : `✨ 已施放【${spell.name}${castTag}】！`,
                  'gold'
                );
              } else {
                socket.emit('log:system-note', {
                  title: `施放法术 · ${spell.name}${castTag}`,
                  content: `${character.name} 施放【${spell.name}${castTag}】（范围内无目标，豁免 DC ${effectiveSpellSaveDc}）：${spell.summary}`,
                });
              }
            }
          );
        } else {
          socket.emit('log:system-note', {
            title: `施放法术 · ${spell.name}${castTag}`,
            content: `${character.name} 施放【${spell.name}${castTag}】（范围内无目标，豁免 DC ${effectiveSpellSaveDc}）：${spell.summary}`,
          });
        }
        return;
      }

      socket.emit('log:system-note', {
        title: `施放法术 · ${spell.name}${castTag}`,
        content: `${character.name} 施放了 ${spell.level === 0 ? '戏法' : `${chosenLevel}环`}【${spell.name}】${spell.concentration ? '（专注）' : ''}：${spell.summary}`,
      });
    };

    // ---- PRE-CAST TARGET CAPABILITY & SPATIAL AOE VALIDATION ----
    // 1. Multi-beam / dart spells (Magic Missile, Scorching Ray, Eldritch Blast Lv.5+) activate a queue, so no pre-lock required!
    const isMultiStrikeSpell =
      spell.id === 'sp-magic-missile' ||
      spell.id === 'sp-scorching-ray' ||
      (spell.id === 'sp-eldritch-blast' && meta5e.strikeCount > 1);

    if (isMultiStrikeSpell) {
      await executeCast(selectedTargetIds);
      return;
    }

    // 2. True AoE Spell: launch BG3 interactive map template if forceMapAoe or (tokens on map & no targets manually locked)
    if (meta5e.spec.mode === 'aoe') {
      const hasMapTokens = Boolean(battleMap && battleMap.tokens.length > 0);
      if (hasMapTokens && (forceMapAoe || lockedCombatants.length === 0)) {
        setActiveTab('map');
        setAoePlacement({
          id: `aoe-sp-${Date.now()}`,
          label: `${spell.name} (${meta5e.spec.aoeSizeFt || 20}尺${
            meta5e.spec.aoeShape === 'cone'
              ? '锥状'
              : meta5e.spec.aoeShape === 'cube'
                ? '立方'
                : meta5e.spec.aoeShape === 'line'
                  ? `×${meta5e.spec.aoeWidthFt || 5}尺线形`
                  : meta5e.spec.aoeShape === 'aura'
                    ? '自身光环'
                    : '半径球体'
          })`,
          shape: meta5e.spec.aoeShape || 'sphere',
          sizeFt: meta5e.spec.aoeSizeFt || 20,
          widthFt: meta5e.spec.aoeWidthFt,
          castRangeFt: meta5e.castRangeFt,
          originMode: meta5e.spec.aoeOrigin || 'point',
          actorCombatantId: myPcCombatant?.id,
          actorName: character.name,
          excludeCaster: spell.attackType !== 'heal' && meta5e.spec.targetDisposition !== 'ally',
          dispositionFilter: meta5e.spec.targetDisposition,
          maxTargets: meta5e.spec.maxTargets,
          onConfirm: (capturedIds, aoeGeom) => {
            void executeCast(capturedIds, aoeGeom);
          },
        });
        pushToast(`🗺️ 请在战棋地图定位/旋转【${spell.name}】范围模板（左键确认 / Esc 取消）`, 'gold');
        return;
      }
    }

    // 3. Strict Manual Target Count, Faction Disposition & Spatial AoE Geometry Validation!
    const targetValidation = validateManualTargets5e({
      actionName: spell.name,
      attacker: myPcCombatant,
      targets: lockedCombatants,
      battleMap,
      spec: meta5e.spec,
      castRangeFt: meta5e.castRangeFt,
      allowDeadTargets: spell.attackType === 'heal',
    });
    if (!targetValidation.ok) {
      pushToast(`🚫 目标不合法：${targetValidation.reason}`, 'error');
      return;
    }

    // 3.5 PHB p.204 Sight Requirement Check ("a creature/target you can see"): blocks targeting Invisible targets unless pierced by Blindsight/Truesight or lit by Faerie Fire!
    if (meta5e.spec.mode !== 'aoe' && spellRequiresSight5e(spell) && lockedCombatants.length > 0) {
      const myTok =
        myPcCombatant && battleMap
          ? findTokenForCombatant(myPcCombatant, battleMap.tokens)
          : undefined;
      for (const tgt of lockedCombatants) {
        let distFt: number | undefined;
        if (myTok && battleMap) {
          const tTok = findTokenForCombatant(tgt, battleMap.tokens);
          if (tTok) distFt = calcTokenDistanceFt(myTok, tTok, battleMap.gridSize);
        }
        const sight = canCreatureSeeTarget5e({
          observerId: myPcCombatant?.id,
          observerConditions: activeConditions,
          observerSensesText: character.featuresAndNotes,
          targetId: tgt.id,
          targetConditions: tgt.conditions,
          distanceFt: distFt,
        });
        if (!sight.canSee) {
          pushToast(`🚫 【${spell.name}】须指定可见目标：【${tgt.name}】${sight.reason}！`, 'error');
          return;
        }
      }
    }

    // 4. Single-target range check (and require target for hostile reaction spells like Counterspell / Hellish Rebuke)
    if (
      (spell.id === 'sp-counterspell' || spell.id === 'sp-hellish-rebuke') &&
      lockedCombatants.length !== 1
    ) {
      pushToast(`🚫 【${spell.name}】须先锁定 1 名 60 尺内的敌对目标！`, 'error');
      return;
    }
    if (meta5e.spec.mode === 'single') {
      const rangeCheck = getSpellRangeCheck(spell);
      if (rangeCheck.status === 'out_of_range') {
        pushToast(`🚫 超出法术射程：${rangeCheck.reason}`, 'error');
        return;
      }
    }

    await executeCast(selectedTargetIds);
  };

  const handlePlContested = async (kind: 'grapple' | 'shove', shoveMode: 'prone' | 'push' = 'prone') => {
    if (incapState.incapacitated) {
      pushToast(`🚫 ${incapState.reason}，无法执行擒抱/推撞！`, 'error');
      return;
    }
    const actionLabel =
      kind === 'grapple' ? '擒抱' : shoveMode === 'push' ? '推撞击退' : '推撞倒地';
    if (selectedTargetIds.length !== 1 || !primaryTarget) {
      pushToast(`🚫 【${actionLabel}】须先锁定且仅锁定 1 名 5 尺内的敌对目标！`, 'error');
      return;
    }
    if (myPcCombatant) {
      const disp = validateTargetDisposition5e({
        actionName: actionLabel,
        actor: myPcCombatant,
        target: primaryTarget,
        disposition: 'enemy',
        allowDeadTarget: false,
      });
      if (!disp.ok) {
        pushToast(`🚫 ${disp.reason}`, 'error');
        return;
      }
      const sizeCheck = validateGrappleOrShoveSize5e({
        actionName: actionLabel,
        actor: myPcCombatant,
        target: primaryTarget,
        battleMap,
      });
      if (!sizeCheck.ok) {
        pushToast(`🚫 ${sizeCheck.reason}`, 'error');
        return;
      }
      const rangeRes = evaluateActionRange5e({
        attacker: myPcCombatant,
        target: primaryTarget,
        battleMap,
        combatants: combat.combatants,
        range: { kind: 'melee', normalFt: 5 },
        isAttackRoll: false,
      });
      if (rangeRes.status === 'out_of_range') {
        pushToast(`🚫 【${actionLabel}】须在 5 尺近战触及内：${rangeRes.reason}`, 'error');
        return;
      }
    }
    // V25: PHB p.195 Free Hand check before initiating Grapple
    if (kind === 'grapple') {
      const freeHand = checkFreeHandForGrapple5e(character);
      if (!freeHand.ok) {
        pushToast(`🚫 ${freeHand.reason}`, 'error');
        return;
      }
    }
    // PHB p.195: Grapple / Shove replaces ONE attack of the Attack action (supports Extra Attack!)
    if (!tryConsumeMyAction('action', { isWeaponAttack: true })) return;
    const label =
      kind === 'grapple'
        ? '擒抱对抗 (运动检定)'
        : shoveMode === 'push'
          ? '推撞击退 5尺 (运动对抗)'
          : '推撞倒地 (运动对抗)';
    const hasStrAdv = activeConditions.includes('狂暴') || defaultAdvantage === 'advantage';
    const hasStrDisadv =
      (character.exhaustion ?? 0) >= 1 ||
      activeConditions.includes('中毒') ||
      activeConditions.includes('恐慌') ||
      defaultAdvantage === 'disadvantage';
    const contestedAdv: AdvantageMode =
      hasStrAdv && !hasStrDisadv
        ? 'advantage'
        : hasStrDisadv && !hasStrAdv
          ? 'disadvantage'
          : 'normal';
    const entry = await rollDice({
      expression: `1d20${formatSigned(athBonus)}`,
      label,
      advantage: contestedAdv,
      senderOverride: character.name,
    });
    if (entry?.roll && primaryTarget) {
      socket.emit('combat:initiate-save', {
        sourceName: character.name,
        effectName: actionLabel,
        targetCombatantIds: [primaryTarget.id],
        saveAbility: 'str',
        saveDc: entry.roll.total,
        applyConditionOnFail:
          kind === 'grapple' ? '被擒抱' : shoveMode === 'prone' ? '倒地' : undefined,
        contestedKind: kind,
      });
    }
  };

  const handleOpportunityAttack = async (overrideTargetId?: string) => {
    const targetId = overrideTargetId || oaTargetCandidate?.id;
    const targetCmb = targetId ? combat.combatants.find((c) => c.id === targetId) : undefined;
    const check = evaluateOpportunityAttack5e({
      attacker: myPcCombatant,
      attackerConditions: activeConditions,
      attackerSensesText: character.featuresAndNotes,
      attackerHp: character.hp.current,
      attackerReachFt: myReachFt,
      target: targetCmb,
      battleMap,
      activeOaWindow: activeOaForMe,
    });
    if (!check.ok || !targetCmb) {
      pushToast(`🚫 无法发动借机攻击：${check.reason || '不满足借机条件'}`, 'error');
      return;
    }

    if (!tryConsumeMyAction('reaction')) return;

    // 5e Rule: Opportunity Attack MUST use a melee weapon or Unarmed Strike (NEVER a bow/spell!)
    const melee = character.attacks.find((a) => a.attackType === 'melee');
    let oaAttackName: string;
    let oaAttackId: string;
    let oaBonus: number;
    let oaDmgExpr: string;
    let oaDmgType: string;

    if (melee) {
      oaAttackName = melee.name;
      oaAttackId = melee.id;
      oaBonus = getAttackBonus(melee);
      oaDmgExpr = getAttackDamage(melee, false);
      oaDmgType = melee.damageType;
    } else if (character.className.includes('武僧')) {
      const ma = getMonkUnarmedDamageExpr(character.level, character.abilities.str, character.abilities.dex);
      oaAttackName = '徒手打击 (武艺)';
      oaAttackId = 'oa-unarmed-monk';
      oaBonus = ma.abilityMod + pb;
      oaDmgExpr = ma.damageExpr;
      oaDmgType = '钝击';
    } else {
      const strMod = calcAbilityMod(character.abilities.str);
      oaAttackName = '徒手打击';
      oaAttackId = 'oa-unarmed';
      oaBonus = strMod + pb;
      oaDmgExpr = `${Math.max(1, 1 + strMod)}`;
      oaDmgType = '钝击';
    }

    const condEval = computeAttackAdvantage5e({
      attackerConditions: activeConditions,
      targetConditions: targetCmb.conditions,
      attackerSensesText: character.featuresAndNotes,
      targetSensesText: targetCmb.statBlock?.senses,
      isMelee: true,
      distanceFt: check.distanceFt ?? check.reachFt,
      userOverride: defaultAdvantage !== 'normal' ? defaultAdvantage : undefined,
    });

    if (activeOaForMe) setOaWindow(null);

    const entry = await rollDice({
      expression: `1d20${formatSigned(oaBonus)}`,
      label: `借机攻击 · ${oaAttackName}命中检定`,
      advantage: condEval.mode,
      senderOverride: character.name,
      meta: {
        isAttack: true,
        attackId: oaAttackId,
        targetCombatantId: targetCmb.id,
        critThreshold: champCritThreshold,
        attackAutoCrit: condEval.autoCritOnHit,
        isOpportunityAttack: true,
        sentinelStopMove: getCharacterFeatsAndInvocations5e(character).sentinel,
      },
    });
    if (entry?.roll) {
      const outcome: 'hit' | 'miss' = entry.meta?.attackHit ? 'hit' : 'miss';
      const isCrit = Boolean(entry.roll.isCritSuccess);
      const oaProfile = melee ? resolveWeaponAttackProfile5e(character, melee) : null;

      // Auto-attach active Hex (Necrotic typedRider) & Hunter's Mark on OA hit!
      const mark = activeCombatBuffs.markedTarget;
      const markApplies = outcome !== 'miss' && mark && mark.targetId === targetCmb.id;
      const oaRiderLabels: string[] = [];
      const oaRiderDice: string[] = [];
      const oaTypedRiders: Array<{ label: string; diceExpr: string; damageType: string }> = [];
      if (markApplies && mark) {
        if (mark.kind === 'hex') {
          oaTypedRiders.push({
            label: '脆弱诅咒',
            diceExpr: mark.extraDice,
            damageType: mark.damageType || '暗蚀',
          });
        } else {
          oaRiderLabels.push('猎人印记');
          oaRiderDice.push(mark.extraDice);
        }
      }

      // 5e PHB p.96: Sneak Attack is once per TURN (including reaction OA during an enemy's turn!)
      const oaSneakEval =
        outcome !== 'miss' && melee
          ? evaluateSneakAttack5e({
              character,
              attack: melee,
              attackAdvMode: condEval.mode,
              alreadyUsedThisTurn: isMyPcTurn ? sneakAttackUsedThisTurn : false,
              attacker: myPcCombatant,
              target: targetCmb,
              battleMap,
              combatants: combat.combatants,
            })
          : { eligible: false, diceCount: 1, diceExpr: '1d6' };
      if (oaSneakEval.eligible) {
        oaRiderLabels.push('偷袭');
        oaRiderDice.push(oaSneakEval.diceExpr);
      }

      setPendingHitAttack({
        id: `ph-oa-${Date.now()}`,
        actorKind: 'pc',
        actorId: myPcCombatant?.id,
        actorName: character.name,
        attackId: oaAttackId,
        attackName: `借机攻击 · ${oaAttackName}`,
        targetId: targetCmb.id,
        targetName: targetCmb.name,
        outcome,
        rollTotal: entry.roll.total,
        attackBonus: oaBonus,
        isCrit,
        isAutoCrit: outcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: oaDmgExpr,
        damageType: oaDmgType,
        isWeaponAttack: true,
        isMelee: true,
        gwfEligible: oaProfile?.gwfEligible,
        riderLabel: oaRiderLabels.length > 0 ? oaRiderLabels.join('+') : undefined,
        riderExtraDice: oaRiderDice.length > 0 ? oaRiderDice.join('+') : undefined,
        typedRiders: oaTypedRiders.length > 0 ? oaTypedRiders : undefined,
      });
      if (outcome === 'miss') {
        pushToast(`❌ 借机攻击未穿透【${targetCmb.name}】AC`, 'info');
      } else if (isCrit || condEval.autoCritOnHit) {
        pushToast(`🔥 借机攻击重击命中【${targetCmb.name}】！请点击上方掷重击伤害！`, 'gold');
      }
    }
  };

  const handleDockDeathSave = async () => {
    if (character.deathSaves.failures >= 3) {
      pushToast('☠️ 角色已累计 3 次死亡豁免失败（阵亡），无法继续投掷死亡豁免', 'error');
      return;
    }
    if (character.deathSaves.stable) {
      pushToast('🩹 伤势已稳定，无需继续投掷死亡豁免（等待治疗或休整苏醒）', 'info');
      return;
    }
    if (combat.activeTurnIndex >= 0 && !isMyPcTurn) {
      pushToast('⏳ 死亡豁免仅能在你的回合开始时投掷！', 'warn');
      return;
    }
    if (combat.activeTurnIndex >= 0 && deathSaveRolledThisTurn) {
      pushToast('本回合已投掷过死亡豁免，请点击「结束回合」', 'warn');
      return;
    }
    setDeathSaveRolledThisTurn(true);
    const auraBonus = getPaladinAuraBonus5e(character);
    const bb = computeBlessBaneRollModifier5e(activeConditions);
    const cb = evaluateCustomBuffModifiers5e(myPcCombatant?.customBuffs ?? character.customBuffs);
    const exh = getExhaustionEffects5e(myPcCombatant?.exhaustion ?? character.exhaustion);
    const hasAdv = cb.saveAdvantage === 'advantage';
    const hasDis = exh.attackSaveDisadv || cb.saveAdvantage === 'disadvantage';
    const deathSaveAdv = hasAdv && !hasDis ? 'advantage' : hasDis && !hasAdv ? 'disadvantage' : 'normal';
    const expr = `1d20${auraBonus > 0 ? `+${auraBonus}` : ''}${bb.exprSuffix}${cb.saveExprSuffix}`;
    const labelParts = ['死亡豁免检定 (0 HP)'];
    if (auraBonus > 0) labelParts.push(`守护灵光+${auraBonus}`);
    if (bb.label) labelParts.push(bb.label);
    cb.saveLabels.forEach((l) => labelParts.push(l));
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
      socket.emit('combat:death-save-wake', {
        combatantId: myPcCombatant?.id,
        reason:
          nat === 20
            ? '死亡豁免掷出自然 20，奇迹恢复 1 HP 并苏醒'
            : '累计 3 次死亡豁免成功（房规）恢复 1 HP 并苏醒',
      });
      pushToast(
        nat === 20
          ? '🌟 NAT 20 奇迹生还！恢复 1 HP 并苏醒（可消耗半速起身并正常行动）！'
          : '✨ 累计 3 次成功（房规生效）！恢复 1 HP 并苏醒（可消耗半速起身）！',
        'gold'
      );
    } else if (!dsEval.noRollNeeded) {
      const nextDs = dsEval.deathSaves;
      updateCharacter((prev) => ({
        ...prev,
        deathSaves: nextDs,
      }));
      socket.emit('combat:record-death-save', {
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
        pushToast('🩹 累计 3 次成功，伤势已稳定（5e 标准规则保持 0 HP 昏迷，等待治疗或休整苏醒）！', 'gold');
      } else if (dsEval.outcome === 'success') {
        pushToast(`✅ 死亡豁免成功 (${total} ≥ 10 · ${nextDs.successes}/3)！`, 'gold');
      } else {
        pushToast(`❌ 死亡豁免失败 (${total} < 10 · ${nextDs.failures}/3)`, 'error');
      }
    }
  };

  // Reaction handling moved to global ReactionOverlayBanner.tsx (removed ~175 lines of dead code in V24)
  const handleUseClassResource = async (res: ClassResource) => {
    await triggerClassResource(res);
  };

  // Hide PL combat dock until brand-new PL finishes Character Builder Wizard
  if (role === 'PL' && !characterBuilt) return null;

  return (
    <div
      className={`animate-dock-slide-up shrink-0 border-t-2 bg-gradient-to-b from-obsidian-900 via-obsidian-950 to-black text-xs shadow-2xl transition-colors ${
        isMyPcTurn ? 'border-gold-400 shadow-gold' : 'border-obsidian-700'
      }`}
    >
      {/* Top Status & BG3 Action Economy Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-800 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2.5">
          {isMyPcTurn ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-gold-500/25 border border-gold-400/60 px-2 py-1 font-bold text-gold-300 animate-pulse">
              <Sparkles className="h-3.5 w-3.5" />
              轮到你的回合 · {character.name}
            </span>
          ) : (
            <span className="rounded-lg bg-obsidian-850 px-2 py-1 text-slate-300">
              当前行动：<strong className="text-gold-300">{activeCombatant?.name}</strong>
              {role === 'DM' && <span className="ml-1.5 text-[10px] text-slate-400">（点左侧怪物可随时展开数据卡）</span>}
            </span>
          )}

          {role === 'PL' && (
            <>
              <div className="flex items-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 font-mono">
                <Heart className="h-3.5 w-3.5 text-rose-400" />
                <span className="font-bold text-emerald-300">
                  {character.hp.current}/{character.hp.max}
                </span>
                {character.hp.temp > 0 && <span className="text-sky-300">(+{character.hp.temp})</span>}
                <Shield className="ml-1 h-3.5 w-3.5 text-sky-400" />
                <span className="text-sky-200">
                  {character.ac + (character.tempAcBonus || 0)}
                  {character.tempAcBonus ? (
                    <span className="ml-0.5 text-[10px] text-gold-300">(+{character.tempAcBonus})</span>
                  ) : null}
                </span>
              </div>

              <EconomyGemsBar
                eco={eco}
                onSpend={(kind, delta) => spendTurnEconomy(myPcCombatant?.id, kind, delta)}
              />

              {extraAttacksRemaining > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-gold-500/20 px-2 py-1 font-mono text-[11px] font-bold text-gold-300">
                  ⚔️ 额外攻击 +{extraAttacksRemaining}
                </span>
              )}

              {myPcCombatant?.disengaged && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                  🏃 已撤离 · 免借机
                </span>
              )}

              {bardicInspirationDie && (
                <button
                  type="button"
                  onClick={() => setBardicInspirationArmed(!bardicInspirationArmed)}
                  title="点击勾选/取消：下次攻击、属性检定或豁免自动叠加此诗人激励骰"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition ${
                    bardicInspirationArmed
                      ? 'border-gold-300 bg-gold-400 text-obsidian-950 shadow-gold'
                      : 'border-gold-500/50 bg-gold-500/15 text-gold-200 hover:bg-gold-500/25'
                  }`}
                >
                  🎵 诗人激励 +1d{bardicInspirationDie}
                  {bardicInspirationArmed ? ' ✓ 已备好' : ''}
                </button>
              )}

              {activeConditions.includes('倒地') && isMyPcTurn && !incapState.incapacitated && (
                <button
                  type="button"
                  disabled={eco.movementRemaining < Math.ceil(eco.maxMovement / 2)}
                  onClick={standUpFromProne}
                  title={`消耗一半移动速度（${Math.ceil(eco.maxMovement / 2)} 尺）从倒地状态起身`}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  🧍 起身 (-{Math.ceil(eco.maxMovement / 2)}尺)
                </button>
              )}

              {myPcCombatant?.hiddenStealth !== undefined && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-purple-400/60 bg-purple-950/60 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-200">
                  🥷 隐匿中 ({myPcCombatant.hiddenStealth})
                </span>
              )}

              {myPcCombatant?.readiedAction && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  ⏳ 已预备动作
                </span>
              )}

              {(character.exhaustion || 0) > 0 && (
                <RichTooltip content={getExhaustionEffects5e(character.exhaustion).summary}>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-orange-500/60 bg-orange-950/60 px-2 py-0.5 text-[10px] font-bold text-orange-200">
                    😵 力竭 {character.exhaustion} 级
                  </span>
                </RichTooltip>
              )}

              {myPcCombatant && (
                <select
                  value={myPcCombatant.cover || 'none'}
                  onChange={(e) =>
                    socket.emit('combat:set-cover', {
                      combatantId: myPcCombatant.id,
                      cover: e.target.value as CoverLevel,
                    })
                  }
                  title="5e 掩体状态（自动计入有效 AC 与敏捷豁免）"
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 focus:border-gold-400 focus:outline-none"
                >
                  <option value="none">无掩体</option>
                  <option value="half">🧱 半掩体 +2</option>
                  <option value="three_quarters">🏰 3/4掩体 +5</option>
                  <option value="total">🛡️ 全身掩体 (不可直瞄)</option>
                </select>
              )}

              {/* BG3 Multi-Target Selector & Live Distance Bar for PL */}
              <TargetSelectorBar actorCombatant={myPcCombatant} />

              {/* Compact Spell Slot Crystal Strip */}
              <div className="flex items-center gap-1">
                {SPELL_LEVELS.filter((l) => character.spellSlots[l].max > 0).map((lvl) => {
                  const slot = character.spellSlots[lvl];
                  const avail = Math.max(0, slot.max - slot.used);
                  return (
                    <span
                      key={lvl}
                      title={`${lvl}环法术位：剩余 ${avail}/${slot.max}`}
                      className="inline-flex items-center gap-0.5 rounded-md border border-sky-500/40 bg-sky-950/50 px-1.5 py-0.5 font-mono text-[10px] text-sky-200"
                    >
                      {lvl}环
                      <span className="ml-0.5 flex gap-0.5">
                        {Array.from({ length: slot.max }).map((_, i) => (
                          <span
                            key={i}
                            className={`h-2 w-2 rounded-sm ${i < avail ? 'bg-sky-400' : 'bg-slate-700'}`}
                          />
                        ))}
                      </span>
                    </span>
                  );
                })}
                {character.pactSlots.max > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-md border border-purple-500/40 bg-purple-950/50 px-1.5 py-0.5 font-mono text-[10px] text-purple-200">
                    契约({character.pactSlots.level}环)
                    <span className="ml-0.5 flex gap-0.5">
                      {Array.from({ length: character.pactSlots.max }).map((_, i) => (
                        <span
                          key={i}
                          className={`h-2 w-2 rounded-sm ${
                            i < character.pactSlots.max - character.pactSlots.used
                              ? 'bg-purple-400'
                              : 'bg-slate-700'
                          }`}
                        />
                      ))}
                    </span>
                  </span>
                )}
              </div>

              {activeConditions.map((tag) => (
                <span
                  key={tag}
                  title={CONDITION_RULES[tag]?.summary}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    tag === '专注'
                      ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50'
                      : 'bg-crimson-900/60 text-rose-200 border border-rose-500/40'
                  }`}
                >
                  {tag}
                </span>
              ))}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {role === 'PL' && (
            <div className="inline-flex rounded-lg border border-obsidian-700 bg-obsidian-950 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setPlTab('actions');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  plTab === 'actions' ? 'bg-gold-500/25 text-gold-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                ⚔️ 动作与攻击
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlTab('spells');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  plTab === 'spells' ? 'bg-purple-500/25 text-purple-200' : 'text-slate-400 hover:text-white'
                }`}
              >
                ✨ 法术 ({(character.knownSpells || []).length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlTab('items');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  plTab === 'items' ? 'bg-emerald-500/25 text-emerald-200' : 'text-slate-400 hover:text-white'
                }`}
              >
                🎒 道具 ({(character.inventory || []).filter((i) => i.kind === 'consumable').reduce((s, i) => s + i.quantity, 0)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlTab('resources');
                  setCollapsed(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  plTab === 'resources' ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400 hover:text-white'
                }`}
              >
                🔥 职业资源 ({character.resources.length})
              </button>
            </div>
          )}

          {(isMyPcTurn || role === 'DM') && (
            <button
              type="button"
              onClick={() =>
                socket.emit(role === 'DM' ? 'combat:next-turn' : 'combat:end-my-turn')
              }
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-3.5 py-1.5 font-extrabold text-obsidian-950 shadow-gold hover:brightness-110"
            >
              <SkipForward className="h-3.5 w-3.5" />
              {role === 'DM' ? '下一回合' : '结束回合'}
            </button>
          )}

          {role === 'PL' && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-1.5 text-slate-400 hover:text-white"
            >
              {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Two-Step Gated Hit & Save-First AoE Confirmation Strip */}
      <PendingActionStrip />
      {dmOaBanner}
      {dmReadyAndLegendaryBanner}

      {/* Live Server-Triggered Opportunity Attack Window Banner */}
      {role === 'PL' && activeOaForMe && canAffordMyAction('reaction') && !incapState.incapacitated && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/50 bg-purple-950/65 px-4 py-2">
          <div className="flex items-center gap-2 text-purple-100">
            <Swords className="h-4 w-4 text-gold-300 animate-bounce" />
            <span className="font-bold">
              ⚡ 借机攻击触发！【{activeOaForMe.moverName}】未撤离便离开你的近战触及（{myReachFt} 尺）！
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpportunityAttack(activeOaForMe.moverCombatantId)}
              className="rounded-lg bg-gradient-to-r from-purple-500 to-gold-500 px-3 py-1 font-extrabold text-obsidian-950 shadow hover:brightness-110"
            >
              ⚔️ 立即借机攻击 [耗 1 反应]
            </button>
            {getCharacterFeatsAndInvocations5e(character).warCaster && (() => {
              const wcSpells = (character.knownSpells || []).filter(
                (sp) =>
                  sp.actionCost === 'action' &&
                  sp.prepared !== false &&
                  (sp.attackType === 'spell' || sp.attackType === 'save') &&
                  sp.targetSpec?.mode !== 'aoe' &&
                  canAffordSpellSlot(sp)
              );
              if (wcSpells.length === 0) return null;
              const pickedWc = wcSpells.find((s) => s.id === warCasterSpellId) || wcSpells[0];
              return (
                <div className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-950/60 px-1.5 py-0.5">
                  <select
                    value={pickedWc.id}
                    onChange={(e) => setWarCasterSpellId(e.target.value)}
                    className="rounded bg-obsidian-950 px-1 py-0.5 text-[11px] text-sky-200 focus:outline-none"
                  >
                    {wcSpells.map((s) => (
                      <option key={s.id} value={s.id}>
                        ✨ {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!tryConsumeMyAction('reaction')) return;
                      useVttStore.getState().setSelectedTargetId(activeOaForMe.moverCombatantId);
                      setOaWindow(null);
                      setTimeout(() => {
                        void handleCastSpell({ ...pickedWc, actionCost: 'free' }, false);
                      }, 0);
                    }}
                    className="rounded bg-sky-400 px-2 py-0.5 text-[11px] font-extrabold text-obsidian-950 hover:bg-sky-300"
                  >
                    ⚡ 战地施法借机
                  </button>
                </div>
              );
            })()}
            <button
              type="button"
              onClick={() => setOaWindow(null)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1 text-slate-300 hover:text-white"
            >
              放弃
            </button>
          </div>
        </div>
      )}

      {/* Reaction windows are rendered globally by <ReactionOverlayBanner /> so they are never hidden when Dock is collapsed! */}

      {/* 5e Rule: Incapacitated (Paralyzed / Unconscious / Stunned while HP > 0) locks Actions, Bonus & Reactions! */}
      {role === 'PL' && !collapsed && character.hp.current > 0 && incapState.incapacitated && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-crimson-950/50 px-4 py-2.5">
          <div className="font-bold text-rose-200">
            🚫 {incapState.reason} — 解除该状态前无法执行动作、附赠动作或反应
          </div>
          <span className="text-[11px] text-slate-400">
            可在人物卡顶部状态栏点击该状态进行摆脱豁免
          </span>
        </div>
      )}

      {/* 5e Rule: 0 HP Unconscious -> Exclusive Death Save Dock (Locks weapons & spells until healed!) */}
      {role === 'PL' && !collapsed && character.hp.current <= 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-crimson-950/50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <Skull className="h-5 w-5 text-rose-400 animate-pulse" />
            <div>
              <div className="font-bold text-rose-200">
                💀 生命值归 0 · 陷入昏迷与濒死（无法攻击或施法）
              </div>
              <div className="text-[11px] text-slate-300">
                {character.deathSaves.stable
                  ? '伤势已稳定（5e 标准规则保持 0 HP 昏迷，等待队友治疗或休整恢复；DM 可在⚙️设置开启「3次成功回1HP」房规）'
                  : '己方回合开始投掷死亡豁免（≥10 成功，出 20 立即回 1 HP 苏醒并可半速起身，出 1 记 2 次失败）'}
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-obsidian-700 bg-obsidian-950 px-3 py-1.5 font-mono text-xs">
              <span className="text-emerald-300">
                成功：{character.deathSaves.successes}/3
              </span>
              <span className="text-rose-400">
                失败：{character.deathSaves.failures}/3
              </span>
              {character.deathSaves.stable && (
                <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                  已稳定
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={
              character.deathSaves.stable ||
              character.deathSaves.failures >= 3 ||
              (combat.activeTurnIndex >= 0 && (!isMyPcTurn || deathSaveRolledThisTurn))
            }
            onClick={handleDockDeathSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-crimson-500 px-4 py-2 font-extrabold text-white shadow hover:brightness-110 disabled:opacity-40"
          >
            <Dices className="h-4 w-4" />
            {combat.activeTurnIndex >= 0 && !isMyPcTurn
              ? '等待己方回合'
              : deathSaveRolledThisTurn
                ? '本回合已投掷'
                : '投掷死亡豁免 (1d20)'}
          </button>
        </div>
      )}

      {/* Waiting-Turn Reaction Quick Bar (PL outside their own turn during active combat!) */}
      {role === 'PL' && !collapsed && character.hp.current > 0 && !incapState.incapacitated && combat.activeTurnIndex >= 0 && !isMyPcTurn && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-obsidian-950/85 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-amber-500/40 bg-amber-950/35 px-2 py-1 text-[11px] font-bold text-amber-200">
              ⏳ 等待【{activeCombatant?.name}】行动中（非己方回合仅可使用反应）
            </span>

            {myPcCombatant?.readiedAction && (() => {
              const readyWeapons = character.attacks || [];
              const readySpells = (character.knownSpells || []).filter(
                (sp) =>
                  (sp.level === 0 || sp.id === myPcCombatant.readiedSpellId) &&
                  (sp.attackType === 'spell' || sp.attackType === 'save')
              );
              const options: Array<{ id: string; label: string; kind: 'atk' | 'spell'; atk?: CharacterAttack; spell?: CharacterSpell }> = [
                ...readySpells.map((s) => ({
                  id: `sp:${s.id}`,
                  label: `✨ ${s.name}${s.id === myPcCombatant.readiedSpellId ? ' (已预备法术)' : ''}`,
                  kind: 'spell' as const,
                  spell: s,
                })),
                ...readyWeapons.map((a) => ({ id: `atk:${a.id}`, label: `⚔️ ${a.name}`, kind: 'atk' as const, atk: a })),
              ];
              const chosen = options.find((o) => o.id === plReadyChoiceId) || options[0];
              return (
                <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-gold-400/70 bg-gold-500/15 px-1.5 py-0.5">
                  {myPcCombatant.readiedTrigger && (
                    <span className="text-[10px] font-semibold text-amber-200">
                      条件：{myPcCombatant.readiedTrigger}
                    </span>
                  )}
                  {options.length > 1 && (
                    <select
                      value={chosen?.id || ''}
                      onChange={(e) => setPlReadyChoiceId(e.target.value)}
                      className="rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-gold-400 focus:outline-none"
                    >
                      {options.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={!canAffordMyAction('reaction') || !chosen}
                    onClick={() => {
                      if (!chosen || !myPcCombatant) return;
                      socket.emit('combat:trigger-ready', { combatantId: myPcCombatant.id });
                      if (chosen.kind === 'atk' && chosen.atk) {
                        void handlePlAttackHit({ ...chosen.atk, actionCost: 'free' });
                      } else if (chosen.kind === 'spell' && chosen.spell) {
                        void handleCastSpell({ ...chosen.spell, actionCost: 'free' }, false);
                      }
                    }}
                    className="rounded-md bg-gold-500/35 px-2 py-0.5 text-[11px] font-extrabold text-gold-100 hover:bg-gold-500/55 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    ⚡ 触发预备{options.length <= 1 && chosen ? ` · ${chosen.label}` : ''} [反应]
                  </button>
                </div>
              );
            })()}

            <button
              type="button"
              disabled={!canAffordMyAction('reaction') || !oaEval.ok}
              title={!canAffordMyAction('reaction') ? '本轮反应已耗尽' : oaEval.ok ? `对【${oaTargetCandidate?.name}】发动近战借机攻击（触及 ${myReachFt} 尺）` : oaEval.reason}
              onClick={() => handleOpportunityAttack()}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${
                activeOaForMe
                  ? 'border-gold-400 bg-purple-600/40 text-gold-200 animate-pulse'
                  : 'border-purple-500/50 bg-purple-950/50 text-purple-100 hover:bg-purple-900/60'
              }`}
            >
              ⚔️ 借机攻击 [反应]{activeOaForMe ? ` · ${activeOaForMe.moverName}` : ''}
            </button>

            {(character.knownSpells || [])
              .filter((sp) => sp.actionCost === 'reaction')
              .map((sp) => {
                const availLevels = getAvailableCastLevels(sp);
                const chosenLevel = availLevels[0] ?? sp.level;
                const meta5e = resolveSpellMeta5e(sp, chosenLevel, character.level);
                const locked = selectedTargetIds
                  .map((id) => combat.combatants.find((c) => c.id === id))
                  .filter((c): c is Combatant => Boolean(c));
                const needsTarget = sp.id === 'sp-counterspell' || sp.id === 'sp-hellish-rebuke';
                const targetOk = needsTarget
                  ? locked.length === 1 &&
                    validateManualTargets5e({
                      actionName: sp.name,
                      attacker: myPcCombatant,
                      targets: locked,
                      battleMap,
                      spec: meta5e.spec,
                      castRangeFt: meta5e.castRangeFt,
                    }).ok &&
                    getSpellRangeCheck(sp).status !== 'out_of_range'
                  : true;
                const canCast =
                  canAffordMyAction('reaction') &&
                  canAffordSpellSlot(sp) &&
                  !activeConditions.includes('狂暴') &&
                  targetOk;
                const blockReason = !canAffordMyAction('reaction')
                  ? '本轮反应已用尽'
                  : !canAffordSpellSlot(sp)
                    ? '法术位不足'
                    : activeConditions.includes('狂暴')
                      ? '狂暴状态无法施法'
                      : !targetOk
                        ? `须锁定 1 名 ${meta5e.castRangeFt || 60} 尺内的敌对目标`
                        : sp.summary;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={!canCast}
                    onClick={() => handleCastSpell(sp, false)}
                    title={blockReason}
                    className="rounded-lg border border-purple-400/50 bg-purple-500/20 px-2.5 py-1 text-[11px] font-bold text-purple-100 hover:bg-purple-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    ✨ {sp.name} [反应]
                  </button>
                );
              })}

            {(character.featureActions || [])
              .filter((fa) => fa.actionCost === 'reaction')
              .map((fa) => {
                const check = canAffordFeatureAction(fa);
                return (
                  <button
                    key={fa.id}
                    type="button"
                    disabled={!check.ok}
                    onClick={() => triggerFeatureAction(fa)}
                    title={check.ok ? fa.summary : check.reason}
                    className="rounded-lg border border-gold-500/45 bg-gold-500/15 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    ⚡ {fa.name} [反应]
                  </button>
                );
              })}
          </div>
          <span className="text-[10px] text-slate-500">
            本轮反应剩余：{eco.reactions}/{eco.maxReactions} · 触及 {myReachFt} 尺
          </span>
        </div>
      )}

      {/* Expanded PL BG3 Hotbar (Own Turn or Out-of-Combat Exploration) */}
      {role === 'PL' && !collapsed && character.hp.current > 0 && !incapState.incapacitated && (combat.activeTurnIndex < 0 || isMyPcTurn) && (
        <div className="max-h-52 space-y-2 overflow-y-auto px-3 py-2.5">
          {plTab === 'actions' && (
            <>
              {character.wildShapeForm ? (
                <div className="space-y-2 rounded-xl border border-emerald-500/45 bg-emerald-950/25 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-fantasy text-xs font-bold text-emerald-200">
                        🐺 荒野形态：{character.wildShapeForm.name}（CR {character.wildShapeForm.cr}）
                      </span>
                      <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                        野兽 HP {character.wildShapeForm.hp}/{character.wildShapeForm.maxHp}
                      </span>
                      <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                        AC {character.wildShapeForm.ac}
                      </span>
                      <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        移速 {character.wildShapeForm.speed} 尺
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!canAffordMyAction('bonus')}
                      onClick={revertWildShape}
                      className="rounded-lg border border-amber-500/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      🌿 解除野兽形态 [附赠]
                    </button>
                  </div>
                  <div className="flex flex-wrap items-stretch gap-2">
                    {character.wildShapeForm.actions.map((act) => {
                      const canAct = canAffordMyAction(act.actionCost || 'action', {
                        isWeaponAttack: !act.multiattackCount,
                      });
                      return (
                        <div
                          key={act.id}
                          className="flex min-w-[205px] max-w-[260px] flex-col justify-between rounded-xl border border-emerald-500/35 bg-obsidian-900/95 p-2"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-bold text-emerald-100">{act.name}</span>
                              <span className="rounded border border-emerald-400/50 bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-200">
                                动作
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-[10px] text-slate-400">
                              {act.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={!canAct}
                            onClick={() => handleWildShapeAttack(act)}
                            className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-mono text-[11px] font-extrabold text-obsidian-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Swords className="h-3 w-3" />
                            {act.multiattackCount
                              ? `发动多重攻击 (×${act.multiattackCount})`
                              : `① 掷命中 (${formatSigned(act.attackBonus ?? 0)})`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
              <div className="flex flex-wrap items-stretch gap-2">
                {character.attacks.map((atk) => {
                  const profile = resolveWeaponAttackProfile5e(character, atk, {
                    powerAttack: powerAttackOn,
                  });
                  const hitBonus = getAttackBonus(atk);
                  const isCrit = Boolean(critAttackIds[atk.id]);
                  const dmg = getAttackDamage(atk, isCrit);
                  const cost = atk.actionCost || 'action';
                  const badge = actionCostBadge(cost);
                  const isWeapon = atk.attackType === 'melee' || atk.attackType === 'ranged';
                  const canHit = canAffordMyAction(cost, { isWeaponAttack: isWeapon });
                  const rangeCheck = getPlAttackRangeCheck(atk);
                  const outOfRange = rangeCheck.status === 'out_of_range';
                  const parsedRange = inferAttackRangeFt(atk);
                  const isPendingHitForThis =
                    pendingHitAttack?.actorKind === 'pc' &&
                    pendingHitAttack?.attackId === atk.id &&
                    pendingHitAttack?.outcome !== 'miss';

                  return (
                    <div
                      key={atk.id}
                      className={`flex min-w-[215px] max-w-[270px] flex-col justify-between rounded-xl border p-2 transition ${
                        isPendingHitForThis
                          ? 'border-emerald-400 bg-emerald-950/30 shadow-gold'
                          : outOfRange
                            ? 'border-obsidian-800 bg-obsidian-950/60 opacity-75'
                            : 'border-obsidian-700 bg-obsidian-900/90'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="truncate font-bold text-slate-100">{atk.name}</span>
                            {isWeapon && !profile.proficient && (
                              <span
                                title={isCharacterProficientWithWeapon5e(character, atk.name).reason}
                                className="shrink-0 rounded bg-crimson-900/70 px-1 py-0.5 text-[9px] font-bold text-rose-300"
                              >
                                未熟练
                              </span>
                            )}
                          </div>
                          <span className={`rounded border px-1 py-0.5 text-[9px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        {/* 5e Weapon Property & Grip/Finesse Badges */}
                        {isWeapon && (profile.properties.length > 0 || profile.fightingStyleNotes.length > 0) && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {profile.isVersatile ? (
                              <button
                                type="button"
                                onClick={() => toggleWeaponGrip(atk.sourceItemId || atk.id)}
                                title={
                                  profile.canSwitchToTwoHanded
                                    ? '点击切换单手/双手持握（多用武器）'
                                    : '副手已持盾或双持，当前锁定为单手持握'
                                }
                                className={`rounded border px-1 py-0.5 text-[9px] font-bold transition ${
                                  profile.gripMode === 'two-handed'
                                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                    : 'border-sky-500/40 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
                                }`}
                              >
                                {profile.gripMode === 'two-handed' ? '✊双手' : '✋单手'} ⇄
                              </button>
                            ) : profile.properties.includes('two-handed') ? (
                              <span className="rounded bg-amber-950/70 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                                ✊双手
                              </span>
                            ) : (
                              <span className="rounded bg-obsidian-950 px-1 py-0.5 text-[9px] text-slate-400">
                                ✋单手
                              </span>
                            )}
                            {profile.isFinesse && (
                              <button
                                type="button"
                                onClick={() => toggleFinesseAbility(atk.sourceItemId || atk.id)}
                                title="灵巧武器：点击切换使用敏捷(DEX)或力量(STR)"
                                className="rounded border border-purple-500/45 bg-purple-950/55 px-1 py-0.5 text-[9px] font-bold text-purple-200 hover:bg-purple-900/60"
                              >
                                灵巧:{profile.effectiveAbility === 'dex' ? '敏' : '力'} ⇄
                              </button>
                            )}
                            {profile.properties
                              .filter((p) => p !== 'versatile' && p !== 'two-handed' && p !== 'finesse')
                              .slice(0, 3)
                              .map((prop) => (
                                <span
                                  key={prop}
                                  className="rounded bg-obsidian-950 px-1 py-0.5 text-[9px] text-slate-400"
                                >
                                  {WEAPON_PROPERTY_LABELS[prop]}
                                </span>
                              ))}
                            {profile.powerAttackFeat && (
                              <button
                                type="button"
                                onClick={() => setPowerAttackOn((v) => !v)}
                                title={
                                  profile.powerAttackFeat === 'gwm'
                                    ? '巨武器大师 (GWM)：点击切换 -5 命中换 +10 伤害'
                                    : '神射手 (Sharpshooter)：点击切换 -5 命中换 +10 伤害（自动无视半/四分之三掩体与长射程劣势）'
                                }
                                className={`rounded border px-1 py-0.5 text-[9px] font-extrabold transition ${
                                  powerAttackOn
                                    ? 'border-rose-400 bg-crimson-700/80 text-white shadow'
                                    : 'border-rose-500/40 bg-obsidian-950 text-rose-300 hover:bg-crimson-950/60'
                                }`}
                              >
                                💥 {profile.powerAttackFeat === 'gwm' ? 'GWM' : '神射'} -5/+10
                                {powerAttackOn ? ' ✓' : ''}
                              </button>
                            )}
                            {profile.fightingStyleNotes.map((note) => (
                              <span
                                key={note}
                                className="rounded bg-emerald-950/70 px-1 py-0.5 text-[9px] font-bold text-emerald-300"
                              >
                                {note}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {parsedRange.kind === 'melee'
                              ? `近战 ${parsedRange.normalFt}尺`
                              : parsedRange.longFt
                                ? `远程 ${parsedRange.normalFt}/${parsedRange.longFt}尺`
                                : `射程 ${parsedRange.normalFt}尺`}
                          </span>
                          <span className="font-mono text-rose-300/90">
                            {dmg} {atk.damageType}
                          </span>
                        </div>
                        {profile.heavySmallDisadvantage && (
                          <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                            ⚠️ {profile.heavySmallReason}
                          </div>
                        )}
                        {rangeCheck.status === 'out_of_range' && (
                          <div className="mt-0.5 text-[10px] font-semibold text-rose-400">
                            🚫 {rangeCheck.reason}
                          </div>
                        )}
                        {rangeCheck.status === 'disadvantage' && (
                          <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                            ⚠️ {rangeCheck.reason}
                          </div>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canHit || outOfRange}
                          title={
                            outOfRange
                              ? rangeCheck.reason
                              : !canHit
                                ? `本回合${badge.label}资源已用尽`
                                : '第一步：先投命中骰并比对目标 AC，命中后解锁伤害'
                          }
                          onClick={() => handlePlAttackHit(atk)}
                          className="flex-1 rounded-lg border border-sky-500/50 bg-sky-500/15 px-2 py-1 font-mono font-bold text-sky-200 hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          {outOfRange
                            ? '超出射程'
                            : !canHit
                              ? `${badge.label}不足`
                              : `① 掷命中 ${formatSigned(hitBonus)}`}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* V28: Crossbow Expert Hand Crossbow Bonus Attack (PHB p.165) */}
                {(() => {
                  const cbeAtk = getCrossbowExpertBonusAttack5e(character);
                  if (!cbeAtk) return null;
                  const unlocked = usedAttackThisTurn || combat.activeTurnIndex < 0;
                  const canBonus = canAffordMyAction('bonus');
                  return (
                    <div className="flex min-w-[205px] flex-col justify-between rounded-xl border border-sky-400/60 bg-sky-950/25 p-2">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-sky-200">🏹 {cbeAtk.name}</span>
                          <span className="rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                            附赠
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400">
                          弩手专家 · 1d6+敏捷 穿刺（无近战射击劣势）
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!unlocked || !canBonus}
                        onClick={() => handlePlAttackHit(cbeAtk)}
                        className="mt-2 rounded-lg bg-sky-500/25 py-1 text-[11px] font-bold text-sky-100 hover:bg-sky-500/40 disabled:opacity-40"
                      >
                        {!unlocked ? '需先发动攻击动作' : !canBonus ? '附赠不足' : `① 手弩追击 ${formatSigned(getAttackBonus(cbeAtk))}`}
                      </button>
                    </div>
                  );
                })()}
                {/* V25: Polearm Master (PAM) Butt-End Bonus Attack & Spiritual Weapon Ongoing Bonus Attack */}
                {(() => {
                  const pamAtk = getPamBonusAttack5e(character);
                  if (!pamAtk) return null;
                  const unlocked = usedAttackThisTurn || combat.activeTurnIndex < 0;
                  const canBonus = canAffordMyAction('bonus');
                  return (
                    <div className="flex min-w-[205px] flex-col justify-between rounded-xl border border-amber-400/60 bg-amber-950/25 p-2">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-amber-200">🔱 {pamAtk.name}</span>
                          <span className="rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                            附赠
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400">
                          长柄武器大师 · 1d4+力量 钝击
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!unlocked || !canBonus}
                        onClick={() => handlePlAttackHit(pamAtk)}
                        className="mt-2 rounded-lg bg-amber-500/25 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/40 disabled:opacity-40"
                      >
                        {!unlocked ? '需先发动攻击动作' : !canBonus ? '附赠不足' : `① 杖尾掷命中 ${formatSigned(getAttackBonus(pamAtk))}`}
                      </button>
                    </div>
                  );
                })()}
                {myPcCombatant?.spiritualWeaponActive && (() => {
                  const sw = myPcCombatant.spiritualWeaponActive;
                  const canBonus = canAffordMyAction('bonus');
                  return (
                    <div className="flex min-w-[215px] flex-col justify-between rounded-xl border border-purple-400/70 bg-purple-950/35 p-2">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-purple-200">
                            ✨ 灵体武器续攻（剩余 {sw.remainingRounds} 轮）
                          </span>
                          <span className="rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                            附赠·免费
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-purple-200/80">
                          60 尺 · {sw.damageExpr}{spellMod !== 0 ? formatSigned(spellMod) : ''} 力场（不再耗法术位）
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canBonus}
                        onClick={() =>
                          handlePlAttackHit({
                            id: 'sw-ongoing',
                            name: `灵体武器 (${sw.castLevel}环)`,
                            attackType: 'spell',
                            actionCost: 'bonus',
                            ability: 'spell',
                            proficient: true,
                            extraAtkBonus: 0,
                            damageExpr: sw.damageExpr,
                            addAbilityToDamage: true,
                            damageType: '力场',
                            rangeFt: 60,
                          })
                        }
                        className="mt-2 rounded-lg bg-purple-500/35 py-1 text-[11px] font-bold text-purple-100 hover:bg-purple-500/55 disabled:opacity-40"
                      >
                        {canBonus ? `✨ 挥击灵体武器 (${formatSigned(spellAtkBonus)})` : '附赠不足'}
                      </button>
                    </div>
                  );
                })()}
                {getCharacterFeatsAndInvocations5e(character).shieldMaster &&
                  (character.inventory || []).some((i) => i.equipped && i.kind === 'shield') && (
                    <div className="flex min-w-[195px] flex-col justify-between rounded-xl border border-sky-400/60 bg-sky-950/25 p-2">
                      <div className="font-bold text-sky-200">🛡️ 盾牌大师 · 盾击推撞</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        攻击动作后可用附赠动作推倒或推开 5 尺敌人
                      </div>
                      <button
                        type="button"
                        disabled={(!usedAttackThisTurn && combat.activeTurnIndex >= 0) || !canAffordMyAction('bonus')}
                        onClick={async () => {
                          if (!tryConsumeMyAction('bonus')) return;
                          const entry = await rollDice({
                            expression: `1d20${formatSigned(athBonus)}`,
                            label: '盾牌大师 · 附赠盾击推撞 (运动对抗)',
                            senderOverride: character.name,
                          });
                          if (entry?.roll && primaryTarget) {
                            socket.emit('combat:initiate-save', {
                              sourceName: character.name,
                              effectName: '盾牌大师盾击推撞',
                              targetCombatantIds: [primaryTarget.id],
                              saveAbility: 'str',
                              saveDc: entry.roll.total,
                              applyConditionOnFail: '倒地',
                              contestedKind: 'shove',
                            });
                          }
                        }}
                        className="mt-2 rounded-lg bg-sky-500/25 py-1 text-[11px] font-bold text-sky-100 hover:bg-sky-500/40 disabled:opacity-40"
                      >
                        🛡️ 附赠盾击推倒
                      </button>
                    </div>
                  )}

                {/* 5e Two-Weapon Fighting Automatic Off-Hand Bonus Attack Card */}
                {offhandTwfAttack && (() => {
                  const offProfile = resolveWeaponAttackProfile5e(character, offhandTwfAttack);
                  const offHit = getAttackBonus(offhandTwfAttack);
                  const offDmg = getAttackDamage(offhandTwfAttack, false);
                  const offRange = getPlAttackRangeCheck(offhandTwfAttack);
                  const offOut = offRange.status === 'out_of_range';
                  const offCanBonus = canAffordMyAction('bonus');
                  const unlocked = usedLightMainhandAttackThisTurn || combat.activeTurnIndex < 0;
                  return (
                    <div
                      key={offhandTwfAttack.id}
                      className={`flex min-w-[215px] max-w-[270px] flex-col justify-between rounded-xl border p-2 transition ${
                        unlocked && offCanBonus
                          ? 'border-amber-400/70 bg-amber-950/25'
                          : 'border-obsidian-800 bg-obsidian-950/60 opacity-75'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-amber-200">
                            🗡️ {offhandTwfAttack.name}
                          </span>
                          <span className="rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                            附赠
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {offProfile.fightingStyleNotes.map((n) => (
                            <span
                              key={n}
                              className="rounded bg-obsidian-950 px-1 py-0.5 text-[9px] text-amber-300"
                            >
                              {n}
                            </span>
                          ))}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span>近战 5尺 · 双持副手</span>
                          <span className="font-mono text-rose-300">
                            {offDmg} {offhandTwfAttack.damageType}
                          </span>
                        </div>
                        {!unlocked && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            需先用轻型主手武器攻击后解锁
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!unlocked || !offCanBonus || offOut}
                        onClick={() => handlePlAttackHit(offhandTwfAttack)}
                        className="mt-2 rounded-lg border border-amber-400/60 bg-amber-500/20 px-2 py-1 font-mono font-bold text-amber-100 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        {!unlocked
                          ? '等待主手轻型攻击'
                          : offOut
                            ? '超出触及'
                            : !offCanBonus
                              ? '附赠不足'
                              : `① 副手命中 ${formatSigned(offHit)}`}
                      </button>
                    </div>
                  );
                })()}
              </div>
              )}

              {/* Class & Subclass Special Combat Maneuvers / Feature Actions (Battle Master, Rogue Cunning Action, Monk Ki, Divine Smite, etc.) */}
              {(character.featureActions || []).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-gold-500/35 bg-gold-500/10 px-2.5 py-2">
                  <span className="mr-1 inline-flex items-center gap-1 text-[10px] font-bold text-gold-300">
                    <Zap className="h-3 w-3" />
                    职业战技 / 特技：
                  </span>
                  {(character.featureActions || []).map((fa) => {
                    const badge = actionCostBadge(fa.actionCost);
                    const check = canAffordFeatureAction(fa);
                    const isHitRider =
                      fa.triggerMode === 'on_hit' ||
                      [
                        'bm-trip-attack',
                        'bm-disarming-attack',
                        'bm-menacing-attack',
                        'bm-pushing-attack',
                        'pal-divine-smite',
                        'monk-stunning-strike',
                        'rng-colossus-slayer',
                        'rog-sneak-attack',
                      ].includes(fa.id);
                    const isMissRider =
                      fa.triggerMode === 'on_miss' || fa.id === 'bm-precision-attack';
                    const costHint = fa.resourceNameMatch
                      ? `耗${fa.resourceCost ?? 1}${fa.resourceNameMatch}`
                      : fa.spellSlotLevel
                        ? `耗${fa.spellSlotLevel}环位`
                        : '';
                    return (
                      <button
                        key={fa.id}
                        type="button"
                        disabled={!check.ok || isHitRider || isMissRider}
                        title={
                          isHitRider
                            ? `5e 触发时机：请先发动攻击命中，再在上方绿色命中确认条附加 — ${fa.summary}`
                            : isMissRider
                              ? `5e 触发时机：攻击未命中时在上方确认条触发补救 — ${fa.summary}`
                              : check.ok
                                ? fa.summary
                                : `${check.reason} — ${fa.summary}`
                        }
                        onClick={() => triggerFeatureAction(fa)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/45 bg-obsidian-950/90 px-2.5 py-1 text-[11px] font-bold text-gold-200 transition hover:border-gold-300 hover:bg-obsidian-900 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span>{fa.name}</span>
                        {isHitRider ? (
                          <span className="rounded border border-emerald-500/40 bg-emerald-950/60 px-1 text-[9px] text-emerald-300">
                            命中后触发
                          </span>
                        ) : isMissRider ? (
                          <span className="rounded border border-amber-500/40 bg-amber-950/60 px-1 text-[9px] text-amber-300">
                            失手后触发
                          </span>
                        ) : (
                          <span className={`rounded border px-1 text-[9px] ${badge.cls}`}>
                            {badge.label}
                          </span>
                        )}
                        {costHint && (
                          <span className="text-[9px] font-normal text-amber-300">{costHint}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Complete 5e Standard Combat Actions for PL (strictly locked when resource is 0!) */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-obsidian-800 bg-obsidian-900/60 px-2.5 py-2">
                <span className="mr-1 text-[10px] font-bold text-slate-400">标准战斗动作：</span>
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => {
                    if (!tryConsumeMyAction('action')) return;
                    const exhHalf = (character.exhaustion || 0) >= 2 ? 0.5 : 1;
                    const slowHalf = myPcCombatant?.slowedActive ? 0.5 : 1;
                    const dashBonus = Math.max(5, Math.floor(eco.maxMovement * exhHalf * slowHalf));
                    spendTurnEconomy(myPcCombatant?.id, 'movement', dashBonus, { isDash: true });
                    socket.emit('log:system-note', {
                      title: '疾走 (Dash)',
                      content: `${character.name} 消耗 1 动作疾走，额外获得 +${dashBonus} 尺移动力！`,
                    });
                  }}
                  className="rounded-lg border border-emerald-500/35 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  疾走 (+{eco.maxMovement}尺)
                </button>
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => {
                    if (!tryConsumeMyAction('action')) return;
                    if (myPcCombatant) {
                      socket.emit('combat:set-turn-flags', {
                        combatantId: myPcCombatant.id,
                        disengaged: true,
                      });
                    }
                    socket.emit('log:system-note', {
                      title: '撤离 (Disengage)',
                      content: `${character.name} 消耗 1 动作撤离，本回合移动不会触发借机攻击。`,
                    });
                    pushToast('🏃 已进入撤离状态，本回合移动免受借机攻击', 'gold');
                  }}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  撤离
                </button>
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => {
                    if (!tryConsumeMyAction('action')) return;
                    updateCharacter((prev) => ({
                      ...prev,
                      conditions: Array.from(new Set([...(prev.conditions || []), '回避'])),
                    }));
                    socket.emit('log:system-note', {
                      title: '回避 (Dodge)',
                      content: `${character.name} 消耗 1 动作进入【回避】状态：下回合前对你攻击自动劣势，敏捷豁免自动优势！`,
                    });
                  }}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  回避
                </button>
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => {
                    if (!myPcCombatant) {
                      if (!tryConsumeMyAction('action')) return;
                      socket.emit('log:system-note', {
                        title: '协助 (Help)',
                        content: `${character.name} 消耗 1 动作协助盟友，赋予下一次检定优势。`,
                      });
                      return;
                    }
                    socket.emit(
                      'combat:help-action',
                      {
                        actorCombatantId: myPcCombatant.id,
                        targetCombatantId: primaryTarget?.id,
                      },
                      (res: { ok: boolean; error?: string }) => {
                        if (!res?.ok) {
                          pushToast(`🚫 ${res?.error || '协助失败'}`, 'error');
                          return;
                        }
                        tryConsumeMyAction('action');
                        pushToast(
                          primaryTarget
                            ? `🤝 已干扰【${primaryTarget.name}】，下一名盟友攻击自动优势！`
                            : '🤝 已执行协助动作',
                          'gold'
                        );
                      }
                    );
                  }}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  协助{primaryTarget ? ` (${primaryTarget.name})` : ''}
                </button>
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => {
                    if (!tryConsumeMyAction('action')) return;
                    const hasStealthAdv = hasCloakOfElvenkind || defaultAdvantage === 'advantage';
                    const hasStealthDisadv =
                      eqDerivedStats.stealthDisadvantage ||
                      (character.exhaustion ?? 0) >= 1 ||
                      activeConditions.includes('中毒') ||
                      activeConditions.includes('恐慌') ||
                      defaultAdvantage === 'disadvantage';
                    const stealthAdv: AdvantageMode =
                      hasStealthAdv && !hasStealthDisadv
                        ? 'advantage'
                        : hasStealthDisadv && !hasStealthAdv
                          ? 'disadvantage'
                          : 'normal';
                    if (myPcCombatant) {
                      const reliableMin =
                        hasReliableTalent5e(character) && (character.skills.stealth ?? 0) >= 1
                          ? 10
                          : undefined;
                      socket.emit('combat:hide-action', {
                        combatantId: myPcCombatant.id,
                        stealthBonus,
                        advantage: stealthAdv,
                        reliableMinRoll: reliableMin,
                      });
                    } else {
                      rollDice({
                        expression: `1d20${formatSigned(stealthBonus)}`,
                        label: '躲藏 (隐匿检定)',
                        advantage: stealthAdv,
                        senderOverride: character.name,
                      });
                    }
                  }}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  躲藏 (隐匿{formatSigned(stealthBonus)}
                  {eqDerivedStats.stealthDisadvantage && !hasCloakOfElvenkind ? '·劣势' : ''}
                  {hasCloakOfElvenkind && !eqDerivedStats.stealthDisadvantage ? '·优势' : ''})
                </button>
                <button
                  ref={moreActionsBtnRef}
                  type="button"
                  onClick={() => setMoreActionsOpen((v) => !v)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                    moreActionsOpen
                      ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                      : 'border-obsidian-700 bg-obsidian-850 text-amber-200 hover:border-gold-500/40'
                  }`}
                >
                  更多动作 ▾
                </button>
                <FloatingPortalMenu
                  open={moreActionsOpen}
                  anchorEl={moreActionsBtnRef.current}
                  onClose={() => setMoreActionsOpen(false)}
                  width={185}
                  align="left"
                >
                  <button
                    type="button"
                    disabled={!canAffordMyAction('action')}
                    onClick={() => {
                      setMoreActionsOpen(false);
                      handlePlContested('grapple');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-obsidian-800 disabled:opacity-40"
                  >
                    <span>🤼 擒抱</span>
                    <span className="font-mono text-[10px] text-slate-400">运动{formatSigned(athBonus)}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canAffordMyAction('action')}
                    onClick={() => {
                      setMoreActionsOpen(false);
                      handlePlContested('shove', 'prone');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-obsidian-800 disabled:opacity-40"
                  >
                    <span>💥 推撞倒地</span>
                    <span className="font-mono text-[10px] text-slate-400">运动{formatSigned(athBonus)}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canAffordMyAction('action')}
                    onClick={() => {
                      setMoreActionsOpen(false);
                      handlePlContested('shove', 'push');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-obsidian-800 disabled:opacity-40"
                  >
                    <span>💨 推撞击退 5 尺</span>
                    <span className="font-mono text-[10px] text-slate-400">运动{formatSigned(athBonus)}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canAffordMyAction('action')}
                    onClick={() => {
                      setMoreActionsOpen(false);
                      if (!tryConsumeMyAction('action')) return;
                      const percBonus = getCharacterSkillBonus5e(character, 'perception').bonus;
                      const invBonus = getCharacterSkillBonus5e(character, 'investigation').bonus;
                      const useInv = invBonus > percBonus;
                      if (myPcCombatant) {
                        socket.emit('combat:search-action', {
                          combatantId: myPcCombatant.id,
                          skill: useInv ? 'investigation' : 'perception',
                          bonus: useInv ? invBonus : percBonus,
                        });
                      } else {
                        rollDice({
                          expression: `1d20${formatSigned(useInv ? invBonus : percBonus)}`,
                          label: `搜索 (${useInv ? '调查' : '察觉'})`,
                          senderOverride: character.name,
                        });
                      }
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sky-200 hover:bg-obsidian-800 disabled:opacity-40"
                  >
                    <span>🔍 搜索 (破隐)</span>
                    <span className="text-[10px] text-slate-400">动作</span>
                  </button>
                  {!character.className.includes('武僧') && (
                    <button
                      type="button"
                      disabled={!canAffordMyAction('action', { isWeaponAttack: true })}
                      onClick={() => {
                        setMoreActionsOpen(false);
                        const strMod = calcAbilityMod(character.abilities.str);
                        void handlePlAttackHit({
                          id: 'std-unarmed',
                          name: '徒手打击',
                          attackType: 'melee',
                          actionCost: 'action',
                          ability: 'str',
                          proficient: true,
                          extraAtkBonus: 0,
                          damageExpr: `${Math.max(1, 1 + strMod)}`,
                          addAbilityToDamage: false,
                          damageType: '钝击',
                          rangeFt: 5,
                        });
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-obsidian-800 disabled:opacity-40"
                    >
                      <span>👊 徒手打击</span>
                      <span className="text-[10px] text-slate-400">5尺</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canAffordMyAction('action')}
                    onClick={() => {
                      setMoreActionsOpen(false);
                      if (!tryConsumeMyAction('action')) return;
                      socket.emit('log:system-note', {
                        title: '使用物体 (Use an Object)',
                        content: `📦【${character.name}】消耗 1 标准动作执行了【使用物体】（交互机关、开门、点燃火把或操作道具）。`,
                      });
                      pushToast('📦 已消耗 1 动作执行「使用物体」', 'info');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-obsidian-800 disabled:opacity-40"
                  >
                    <span>📦 使用物体</span>
                    <span className="text-[10px] text-slate-400">动作</span>
                  </button>
                </FloatingPortalMenu>
                {myPcCombatant &&
                  combat.combatants.some((x) => x.grappledBy?.combatantId === myPcCombatant.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        socket.emit('combat:release-grapple', {
                          grapplerCombatantId: myPcCombatant.id,
                        });
                        pushToast('✋ 已松开擒抱（免费）', 'info');
                      }}
                      className="rounded-lg border border-amber-400/60 bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35"
                    >
                      ✋ 松开擒抱 [免费]
                    </button>
                  )}
                <button
                  type="button"
                  disabled={!canAffordMyAction('action')}
                  onClick={() => setReadyDraftOpen((v) => !v)}
                  className={`rounded-lg border px-2 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-35 ${
                    readyDraftOpen
                      ? 'border-gold-400 bg-gold-500/25 text-gold-200'
                      : 'border-obsidian-700 bg-obsidian-850 text-slate-200 hover:border-gold-500/40'
                  }`}
                >
                  ⏳ 预备 ▾
                </button>
                {readyDraftOpen && (
                  <div className="flex w-full flex-wrap items-center gap-1.5 rounded-xl border border-gold-500/40 bg-obsidian-950/90 p-2 text-[11px]">
                    <input
                      value={readyTriggerNote}
                      onChange={(e) => setReadyTriggerNote(e.target.value)}
                      placeholder="触发条件（如：敌人一进门就出招）"
                      className="min-w-[180px] flex-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-slate-100 focus:border-gold-400 focus:outline-none"
                    />
                    <select
                      value={readyLeveledSpellId}
                      onChange={(e) => setReadyLeveledSpellId(e.target.value)}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1 text-purple-200 focus:outline-none"
                    >
                      <option value="">预备武器/戏法（不耗法术位）</option>
                      {(character.knownSpells || [])
                        .filter((sp) => sp.level >= 1 && sp.actionCost === 'action' && canAffordSpellSlot(sp))
                        .map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            ✨ 预备 {sp.level}环 {sp.name}（立刻耗位+专注）
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (!tryConsumeMyAction('action')) return;
                        const rSp = readyLeveledSpellId
                          ? (character.knownSpells || []).find((s) => s.id === readyLeveledSpellId)
                          : undefined;
                        let rLvl: SpellLevel | undefined;
                        if (rSp && rSp.level >= 1) {
                          const lvls = getAvailableCastLevels(rSp);
                          rLvl = lvls[0];
                          if (rLvl) {
                            const reg = character.spellSlots[rLvl];
                            updateCharacter((prev) => ({
                              ...prev,
                              concentrating: true,
                              concentrationSpell: `预备·${rSp.name}`,
                              conditions: Array.from(new Set([...(prev.conditions || []), '专注'])),
                              spellSlots:
                                reg && reg.used < reg.max
                                  ? {
                                      ...prev.spellSlots,
                                      [rLvl!]: { ...prev.spellSlots[rLvl!], used: prev.spellSlots[rLvl!].used + 1 },
                                    }
                                  : prev.spellSlots,
                              pactSlots:
                                reg && reg.used < reg.max
                                  ? prev.pactSlots
                                  : { ...prev.pactSlots, used: prev.pactSlots.used + 1 },
                            }));
                          }
                        }
                        if (myPcCombatant) {
                          socket.emit('combat:ready-action', {
                            combatantId: myPcCombatant.id,
                            triggerNote: readyTriggerNote,
                            readiedSpellId: rSp?.id,
                            readiedSpellName: rSp?.name,
                            readiedSpellLevel: rLvl,
                          });
                        }
                        setReadyDraftOpen(false);
                        setReadyTriggerNote('');
                        setReadyLeveledSpellId('');
                        pushToast('⏳ 已进入预备动作状态（他人回合可消耗反应触发）', 'gold');
                      }}
                      className="rounded-lg bg-gold-400 px-2.5 py-1 font-extrabold text-obsidian-950 hover:bg-gold-300"
                    >
                      确认预备
                    </button>
                  </div>
                )}
                {(activeConditions.includes('被擒抱') || activeConditions.includes('束缚')) &&
                  myPcCombatant && (
                    <button
                      type="button"
                      disabled={!canAffordMyAction('action')}
                      onClick={() => {
                        if (!tryConsumeMyAction('action')) return;
                        const acrBonus = getCharacterSkillBonus5e(character, 'acrobatics').bonus;
                        const useAth = athBonus >= acrBonus;
                        const skillKey = useAth ? 'athletics' : 'acrobatics';
                        const reliableMin =
                          hasReliableTalent5e(character) && (character.skills[skillKey] ?? 0) >= 1
                            ? 10
                            : undefined;
                        socket.emit(
                          'combat:escape-grapple',
                          {
                            combatantId: myPcCombatant.id,
                            skill: skillKey,
                            bonus: useAth ? athBonus : acrBonus,
                            reliableMinRoll: reliableMin,
                          },
                          (res: { ok: boolean; escaped?: boolean; total?: number; dc?: number }) => {
                            if (res?.ok) {
                              pushToast(
                                res.escaped
                                  ? '🔓 成功挣脱擒抱/束缚，恢复自由移动！'
                                  : `❌ 挣脱失败（${res.total} < DC ${res.dc}）`,
                                res.escaped ? 'gold' : 'info'
                              );
                            }
                          }
                        );
                      }}
                      className="rounded-lg border border-amber-400 bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      🔓 挣脱擒抱 (DC {myPcCombatant.grappledBy?.escapeDc ?? 13})
                    </button>
                  )}
                <button
                  type="button"
                  disabled={!canAffordMyAction('reaction') || !oaEval.ok}
                  title={!canAffordMyAction('reaction') ? '本轮反应已用尽' : oaEval.ok ? `对【${oaTargetCandidate?.name}】发动借机攻击（近战触及 ${myReachFt} 尺）` : oaEval.reason}
                  onClick={() => handleOpportunityAttack()}
                  className="rounded-lg border border-purple-500/40 bg-purple-950/40 px-2 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-900/50 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  借机攻击 [反应]
                </button>
              </div>

              {/* V22: 5e Ally Rescue Bar (0 HP Dying / Stabilized / 3-Fail Dead Allies within 5ft Touch!) */}
              {(() => {
                const fallenAllies = combat.combatants.filter(
                  (c) => c.type === 'pc' && c.id !== myPcCombatant?.id && (c.hp ?? 1) <= 0
                );
                if (fallenAllies.length === 0) return null;
                const myTok =
                  myPcCombatant && battleMap
                    ? findTokenForCombatant(myPcCombatant, battleMap.tokens)
                    : undefined;
                const healersKit = (character.inventory || []).find(
                  (i) => i.quantity > 0 && i.consumableEffect?.effectType === 'stabilize'
                );
                const healPotion = (character.inventory || []).find(
                  (i) =>
                    i.quantity > 0 &&
                    i.consumableEffect?.effectType === 'heal' &&
                    i.consumableEffect?.isPotion
                );
                const revivifySpell = (character.knownSpells || []).find(
                  (s) => s.id === 'sp-revivify' || s.name.includes('回生术')
                );
                const canCastRevivifySlot = Boolean(
                  revivifySpell && canAffordSpellSlot(revivifySpell)
                );
                const revivifyScroll = (character.inventory || []).find(
                  (i) =>
                    i.quantity > 0 &&
                    (i.spellScroll?.spellId === 'sp-revivify' ||
                      i.spellScroll?.spellName?.includes('回生术'))
                );
                const canUseRevivifyScroll = Boolean(
                  revivifyScroll?.spellScroll &&
                    evaluateSpellScrollUsability5e(
                      character,
                      revivifyScroll.spellScroll,
                      Boolean(houseRules.anyClassCanUseScrolls)
                    ).canUse
                );

                return (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/45 bg-crimson-950/35 px-3 py-2 text-[11px]">
                    <span className="font-bold text-rose-200">🚑 倒地队友救援（5尺触及）：</span>
                    {fallenAllies.map((ally) => {
                      const allyTok = battleMap
                        ? findTokenForCombatant(ally, battleMap.tokens)
                        : undefined;
                      const distFt =
                        myTok && allyTok && battleMap
                          ? calcTokenDistanceFt(myTok, allyTok, battleMap.gridSize)
                          : null;
                      const inTouch = distFt === null || distFt <= 5;
                      const isDead = (ally.deathSaves?.failures ?? 0) >= 3;
                      const isStable = Boolean(ally.deathSaves?.stable) && !isDead;
                      const actOk = canAffordMyAction('action');

                      return (
                        <div
                          key={ally.id}
                          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-950/90 px-2 py-1"
                        >
                          <span className="font-bold text-slate-100">
                            {isDead ? '☠️' : isStable ? '🩹' : '💀'} {ally.name}
                          </span>
                          <span
                            className={`rounded px-1 py-0.5 font-mono text-[10px] ${
                              isDead
                                ? 'bg-crimson-900/70 text-rose-200'
                                : isStable
                                  ? 'bg-emerald-950 text-emerald-300'
                                  : 'bg-amber-950 text-amber-200'
                            }`}
                          >
                            {isDead
                              ? '已阵亡(3败)'
                              : isStable
                                ? '已稳定(0HP)'
                                : `濒死(✓${ally.deathSaves?.successes ?? 0}/✗${ally.deathSaves?.failures ?? 0})`}
                          </span>
                          {distFt !== null && (
                            <span
                              className={`font-mono text-[10px] ${
                                inTouch ? 'text-emerald-300' : 'text-rose-400'
                              }`}
                            >
                              {distFt}尺{!inTouch ? '(需移至5尺内)' : ''}
                            </span>
                          )}

                          {!isDead && !isStable && (
                            <button
                              type="button"
                              disabled={!actOk || !inTouch}
                              onClick={() => {
                                const medBonus = getCharacterSkillBonus5e(character, 'medicine').bonus;
                                socket.emit(
                                  'combat:stabilize',
                                  {
                                    actorCombatantId: myPcCombatant?.id,
                                    actorName: character.name,
                                    targetCombatantId: ally.id,
                                    medicineBonus: medBonus,
                                    autoSuccess: false,
                                  },
                                  (res: { ok: boolean; stabilized?: boolean; total?: number; error?: string }) => {
                                    if (!res?.ok) {
                                      pushToast(`🚫 ${res?.error || '急救失败'}`, 'error');
                                      return;
                                    }
                                    tryConsumeMyAction('action');
                                    pushToast(
                                      res.stabilized
                                        ? `🩹 医药检定 ${res.total} ≥ 10，成功稳定【${ally.name}】伤势！`
                                        : `❌ 医药检定 ${res.total} < 10，未能止血`,
                                      res.stabilized ? 'gold' : 'warn'
                                    );
                                  }
                                );
                              }}
                              className="rounded-md border border-emerald-400/60 bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-200 hover:bg-emerald-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              🩹 医药稳伤 (DC10)
                            </button>
                          )}

                          {!isDead && !isStable && healersKit && (
                            <button
                              type="button"
                              disabled={!actOk || !inTouch}
                              onClick={() => {
                                socket.emit(
                                  'combat:use-item',
                                  {
                                    actorCombatantId: myPcCombatant?.id,
                                    actorName: character.name,
                                    targetCombatantId: ally.id,
                                    itemName: healersKit.name,
                                    effectType: 'stabilize',
                                    rangeFt: 5,
                                  },
                                  (res: { ok: boolean; error?: string }) => {
                                    if (!res?.ok) {
                                      pushToast(`🚫 ${res?.error || '使用治疗包失败'}`, 'error');
                                      return;
                                    }
                                    tryConsumeMyAction('action');
                                    consumeInventoryItem(healersKit.id);
                                    pushToast(`🧰 已用治疗包直接稳定【${ally.name}】伤势！`, 'gold');
                                  }
                                );
                              }}
                              className="rounded-md border border-teal-400/60 bg-teal-500/20 px-2 py-0.5 font-bold text-teal-200 hover:bg-teal-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              🧰 治疗包稳伤 (×{healersKit.quantity})
                            </button>
                          )}

                          {!isDead && healPotion && (
                            <button
                              type="button"
                              disabled={!actOk || !inTouch}
                              onClick={() => {
                                socket.emit(
                                  'combat:use-item',
                                  {
                                    actorCombatantId: myPcCombatant?.id,
                                    actorName: character.name,
                                    targetCombatantId: ally.id,
                                    itemName: healPotion.name,
                                    effectType: 'heal',
                                    diceExpr: healPotion.consumableEffect?.diceExpr || '2d4+2',
                                    rangeFt: 5,
                                  },
                                  (res: { ok: boolean; amount?: number; error?: string }) => {
                                    if (!res?.ok) {
                                      pushToast(`🚫 ${res?.error || '喂药失败'}`, 'error');
                                      return;
                                    }
                                    tryConsumeMyAction('action');
                                    consumeInventoryItem(healPotion.id);
                                    pushToast(
                                      `🧪 已喂服【${healPotion.name}】，【${ally.name}】恢复 ${res.amount || ''} HP 苏醒！`,
                                      'gold'
                                    );
                                  }
                                );
                              }}
                              className="rounded-md border border-sky-400/60 bg-sky-500/20 px-2 py-0.5 font-bold text-sky-200 hover:bg-sky-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              🧪 喂{healPotion.name} (×{healPotion.quantity})
                            </button>
                          )}

                          {!isDead && houseRules.bg3HelpUpEnabled && (
                            <button
                              type="button"
                              disabled={!actOk || !inTouch}
                              onClick={() => {
                                socket.emit(
                                  'combat:help-up',
                                  {
                                    actorCombatantId: myPcCombatant?.id,
                                    actorName: character.name,
                                    targetCombatantId: ally.id,
                                  },
                                  (res: { ok: boolean; error?: string }) => {
                                    if (!res?.ok) {
                                      pushToast(`🚫 ${res?.error || '扶起失败'}`, 'error');
                                      return;
                                    }
                                    tryConsumeMyAction('action');
                                    pushToast(`🤝 已扶起【${ally.name}】（1 HP 苏醒，仍处于倒地）！`, 'gold');
                                  }
                                );
                              }}
                              className="rounded-md border border-gold-400/70 bg-gold-500/25 px-2 py-0.5 font-extrabold text-gold-200 hover:bg-gold-500/40 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              🤝 拉起 (1HP · 房规)
                            </button>
                          )}

                          {isDead && (
                            <>
                              {canCastRevivifySlot && revivifySpell ? (
                                <button
                                  type="button"
                                  disabled={!actOk || !inTouch}
                                  onClick={() => {
                                    useVttStore.getState().toggleSelectedTarget(ally.id, false);
                                    const avail = getAvailableCastLevels(revivifySpell);
                                    const castLvl = avail[0];
                                    if (!castLvl) return;
                                    socket.emit(
                                      'combat:revivify',
                                      {
                                        actorCombatantId: myPcCombatant?.id,
                                        actorName: character.name,
                                        targetCombatantId: ally.id,
                                      },
                                      (res: { ok: boolean; error?: string }) => {
                                        if (!res?.ok) {
                                          pushToast(`🚫 ${res?.error || '回生术失败'}`, 'error');
                                          return;
                                        }
                                        tryConsumeMyAction('action');
                                        const regularSlot = character.spellSlots[castLvl];
                                        if (regularSlot && regularSlot.used < regularSlot.max) {
                                          updateCharacter((prev) => ({
                                            ...prev,
                                            spellSlots: {
                                              ...prev.spellSlots,
                                              [castLvl]: {
                                                ...prev.spellSlots[castLvl],
                                                used: prev.spellSlots[castLvl].used + 1,
                                              },
                                            },
                                          }));
                                        } else {
                                          updateCharacter((prev) => ({
                                            ...prev,
                                            pactSlots: {
                                              ...prev.pactSlots,
                                              used: prev.pactSlots.used + 1,
                                            },
                                          }));
                                        }
                                        pushToast(`✨ 【回生术】复活了【${ally.name}】(1 HP)！`, 'gold');
                                      }
                                    );
                                  }}
                                  className="rounded-md bg-gradient-to-r from-gold-500 to-amber-400 px-2.5 py-0.5 font-extrabold text-obsidian-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                                >
                                  ✨ 回生术复活 (3环)
                                </button>
                              ) : canUseRevivifyScroll && revivifyScroll ? (
                                <button
                                  type="button"
                                  disabled={!actOk || !inTouch}
                                  onClick={() => {
                                    socket.emit(
                                      'combat:revivify',
                                      {
                                        actorCombatantId: myPcCombatant?.id,
                                        actorName: character.name,
                                        targetCombatantId: ally.id,
                                        viaScroll: true,
                                      },
                                      (res: { ok: boolean; error?: string }) => {
                                        if (!res?.ok) {
                                          pushToast(`🚫 ${res?.error || '回生术卷轴失败'}`, 'error');
                                          return;
                                        }
                                        tryConsumeMyAction('action');
                                        consumeInventoryItem(revivifyScroll.id);
                                        pushToast(`📜 【回生术卷轴】复活了【${ally.name}】(1 HP)！`, 'gold');
                                      }
                                    );
                                  }}
                                  className="rounded-md bg-gradient-to-r from-purple-400 to-gold-400 px-2.5 py-0.5 font-extrabold text-obsidian-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                                >
                                  📜 回生术卷轴复活
                                </button>
                              ) : (
                                <span className="text-[10px] text-rose-300/90">
                                  须 3 环【回生术】或【回生术卷轴】复活
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </>
          )}

          {plTab === 'spells' && (
            <div className="space-y-2">
              {evaluateArmorProficiencyPenalty5e(character).blocksSpellcasting && (
                <div className="rounded-lg border border-rose-500/50 bg-crimson-950/40 px-2.5 py-1 text-[11px] font-bold text-rose-200">
                  🚫 {evaluateArmorProficiencyPenalty5e(character).reason}
                </div>
              )}
              {(bonusSpellLockActive || actionSpellLockActive) && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-[11px] text-amber-200">
                  ⚠️{' '}
                  {bonusSpellLockActive
                    ? '本回合已使用附赠动作施法，标准动作目前仅可施放【戏法】！'
                    : '本回合已用标准动作施放环阶法术，同回合不可再使用附赠动作施法！'}
                </div>
              )}
              {/* V25: Sorcerer Metamagic Compact Selector (filtered by actually learned Metamagics!) */}
              {character.className.includes('术士') && character.level >= 3 && (() => {
                const sorcRes = (character.resources || []).find((r) => r.name.includes('术法点'));
                if (!sorcRes) return null;
                const allMm: Array<{ id: 'quicken' | 'twin' | 'distant' | 'empowered' | 'careful' | 'subtle'; match: RegExp; label: string; cost: string }> = [
                  { id: 'quicken', match: /mm-quickened|瞬发/i, label: '瞬发(动→附)', cost: '2点' },
                  { id: 'twin', match: /mm-twinned|孪生/i, label: '孪生(+1目标)', cost: '环阶点' },
                  { id: 'distant', match: /mm-distant|远距/i, label: '远距(射程×2)', cost: '1点' },
                  { id: 'empowered', match: /mm-empowered|强效/i, label: '强效(伤骰优)', cost: '1点' },
                  { id: 'careful', match: /mm-careful|谨慎/i, label: '谨慎(护队友)', cost: '1点' },
                  { id: 'subtle', match: /mm-subtle|精妙/i, label: '精妙(免反/沉默)', cost: '1点' },
                ];
                const learnedHay = `${character.featuresAndNotes || ''} ${(character.featureActions || []).map((f) => `${f.id} ${f.name}`).join(' ')}`;
                const learnedMm = allMm.filter((m) => m.match.test(learnedHay));
                const mmList = learnedMm.length > 0 && !useVttStore.getState().canPlFreeEdit() ? learnedMm : allMm;
                const curMm = mmList.find((m) => m.id === activeMetamagic);
                return (
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      ref={metamagicBtnRef}
                      type="button"
                      onClick={() => setMetamagicMenuOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-bold transition ${
                        curMm
                          ? 'border-gold-400 bg-gold-500/20 text-gold-200'
                          : 'border-purple-500/45 bg-purple-950/35 text-purple-200 hover:border-purple-400'
                      }`}
                    >
                      ✨ 超魔法 ({sorcRes.current}/{sorcRes.max}点)
                      {curMm ? ` · ${curMm.label}` : ''} ▾
                    </button>
                    {curMm && (
                      <button
                        type="button"
                        onClick={() => setActiveMetamagic(null)}
                        className="text-[10px] text-slate-400 hover:text-rose-300"
                      >
                        取消
                      </button>
                    )}
                    <FloatingPortalMenu
                      open={metamagicMenuOpen}
                      anchorEl={metamagicBtnRef.current}
                      onClose={() => setMetamagicMenuOpen(false)}
                      width={215}
                      align="left"
                    >
                      {mmList.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setActiveMetamagic((prev) => (prev === m.id ? null : m.id));
                            setMetamagicMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                            activeMetamagic === m.id
                              ? 'bg-gold-500/20 font-bold text-gold-200'
                              : 'text-purple-200 hover:bg-obsidian-800'
                          }`}
                        >
                          <span>{m.label}</span>
                          <span className="font-mono text-[10px] text-slate-400">{m.cost}</span>
                        </button>
                      ))}
                    </FloatingPortalMenu>
                  </div>
                );
              })()}
              <div className="flex flex-wrap gap-2">
                {(character.knownSpells || []).length === 0 ? (
                  <div className="flex items-center gap-3 py-2 text-slate-400">
                    <BookOpen className="h-4 w-4 text-purple-400" />
                    <span>当前尚未学习法术。在「引导车卡向导」、「升级助手」或人物卡法术区添加后即可在此一键施放并自动扣除动作与法术位！</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('character')}
                      className="rounded-lg bg-purple-500/25 px-2.5 py-1 font-semibold text-purple-200 hover:bg-purple-500/40"
                    >
                      前往人物卡
                    </button>
                  </div>
                ) : (
                  (character.knownSpells || [])
                    .filter((sp) => {
                      if (!getPreparedSpellRule5e(character).isPreparedCaster || sp.level === 0 || sp.prepared !== false) {
                        return true;
                      }
                      // Wizard / Book Ritual Caster can cast unprepared ritual spells out of combat!
                      return Boolean(sp.ritual && isClassRitualCaster5e(character).canCastUnprepared && combat.activeTurnIndex < 0);
                    })
                    .map((sp) => {
                    const badge = actionCostBadge(sp.actionCost);
                    const availLevels = getAvailableCastLevels(sp);
                    const chosenLevel =
                      sp.level === 0
                        ? 0
                        : availLevels.includes(spellCastLevels[sp.id] as SpellLevel)
                          ? spellCastLevels[sp.id]
                          : availLevels[0] ?? sp.level;
                    const meta5e = resolveSpellMeta5e(sp, chosenLevel, character.level);
                    const isAoeSpell = meta5e.spec.mode === 'aoe';
                    const isMultiStrikeSpell =
                      sp.id === 'sp-magic-missile' ||
                      sp.id === 'sp-scorching-ray' ||
                      (sp.id === 'sp-eldritch-blast' && meta5e.strikeCount > 1);
                    const lockedCombatants = selectedTargetIds
                      .map((id) => combat.combatants.find((c) => c.id === id))
                      .filter((c): c is Combatant => Boolean(c));
                    const targetCheck =
                      isMultiStrikeSpell || meta5e.spec.mode === 'self'
                        ? { ok: true }
                        : validateManualTargets5e({
                            actionName: sp.name,
                            attacker: myPcCombatant,
                            targets: lockedCombatants,
                            battleMap,
                            spec: meta5e.spec,
                            castRangeFt: meta5e.castRangeFt,
                            allowDeadTargets: sp.attackType === 'heal',
                          });
                    const rangeCheck =
                      meta5e.spec.mode === 'single' && !isMultiStrikeSpell
                        ? getSpellRangeCheck(sp)
                        : { status: 'no_tokens' as const };
                    const outOfRange = rangeCheck.status === 'out_of_range';
                    const invalidTargets = !targetCheck.ok;
                    const blockedBonusRule = isBlockedByBonusSpellRule(sp);
                    const blockedRage = activeConditions.includes('狂暴');
                    const canCast =
                      !blockedRage &&
                      !blockedBonusRule &&
                      !outOfRange &&
                      !invalidTargets &&
                      canAffordMyAction(sp.actionCost) &&
                      canAffordSpellSlot(sp);
                    const canAimMapAoe =
                      isAoeSpell &&
                      !blockedRage &&
                      !blockedBonusRule &&
                      canAffordMyAction(sp.actionCost) &&
                      canAffordSpellSlot(sp) &&
                      Boolean(battleMap && battleMap.tokens.length > 0);

                    const modeChip =
                      meta5e.spec.mode === 'aoe'
                        ? `AoE ${meta5e.spec.aoeSizeFt}尺${
                            meta5e.spec.aoeShape === 'cone'
                              ? '锥'
                              : meta5e.spec.aoeShape === 'cube'
                                ? '立方'
                                : meta5e.spec.aoeShape === 'aura'
                                  ? '光环'
                                  : '球'
                          }`
                        : meta5e.spec.mode === 'multi'
                          ? `至多${meta5e.spec.maxTargets}目标`
                          : isMultiStrikeSpell
                            ? `${meta5e.strikeCount}发队列`
                            : meta5e.spec.mode === 'self'
                              ? '自身'
                              : '单体';

                    return (
                      <div
                        key={sp.id}
                        className={`flex min-w-[215px] max-w-[275px] flex-col justify-between rounded-xl border p-2.5 transition ${
                          canCast || canAimMapAoe
                            ? 'border-purple-500/40 bg-purple-950/25 hover:border-purple-300'
                            : 'border-obsidian-800 bg-obsidian-950/60 opacity-65'
                        }`}
                      >
                        <div>
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="font-bold text-purple-100">
                              {sp.name}
                              <span className="ml-1 rounded bg-obsidian-950 px-1 text-[9px] text-purple-300">
                                {sp.level === 0 ? '戏法' : `${sp.level}环`}
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="rounded bg-obsidian-950/90 px-1 py-0.5 text-[9px] font-semibold text-amber-300">
                                {modeChip}
                              </span>
                              {sp.concentration && <Flame className="h-3 w-3 text-amber-400" />}
                              <span className={`rounded border px-1 py-0.5 text-[9px] font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </span>
                          </div>
                          <RichTooltip
                            title={sp.name}
                            meta={[
                              sp.level === 0 ? '戏法' : `${sp.level} 环`,
                              badge.label,
                              sp.range,
                              sp.concentration ? '专注' : '',
                              meta5e.scaledDamageExpr && !meta5e.isMarkBuff
                                ? `${meta5e.scaledDamageExpr}${
                                    meta5e.addSpellModToDamage && spellMod !== 0
                                      ? formatSigned(spellMod)
                                      : ''
                                  } ${sp.damageType || ''}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                            content={sp.summary}
                          >
                            <div className="mt-1 line-clamp-1 cursor-help text-[10px] text-slate-400">
                              {sp.range ? `${sp.range} · ` : ''}
                              {meta5e.scaledDamageExpr && !meta5e.isMarkBuff
                                ? `${meta5e.scaledDamageExpr}${
                                    meta5e.addSpellModToDamage && spellMod !== 0
                                      ? formatSigned(spellMod)
                                      : ''
                                  } ${sp.damageType || ''} · `
                                : ''}
                              {meta5e.upcastNote || sp.summary}
                            </div>
                          </RichTooltip>
                          {invalidTargets && (
                            <div className="mt-0.5 text-[10px] font-semibold text-rose-400">
                              🚫 {targetCheck.reason}
                            </div>
                          )}
                          {!invalidTargets && outOfRange && (
                            <div className="mt-0.5 text-[10px] font-semibold text-rose-400">
                              🚫 {rangeCheck.reason}
                            </div>
                          )}
                          {!invalidTargets && rangeCheck.status === 'disadvantage' && (
                            <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                              ⚠️ {rangeCheck.reason}
                            </div>
                          )}
                        </div>

                        <div className="mt-2 flex items-center gap-1.5">
                          {sp.level >= 1 && availLevels.length > 1 && (
                            <select
                              value={chosenLevel}
                              onChange={(e) =>
                                setSpellCastLevels((p) => ({
                                  ...p,
                                  [sp.id]: Number(e.target.value) as SpellLevel,
                                }))
                              }
                              title="选择升环施法使用的法术位环阶"
                              className="rounded-lg border border-purple-500/40 bg-obsidian-950 px-1.5 py-1 font-mono text-[10px] font-bold text-purple-200"
                            >
                              {availLevels.map((lvl) => (
                                <option key={lvl} value={lvl} className="bg-obsidian-950">
                                  {lvl}环位
                                </option>
                              ))}
                            </select>
                          )}
                          {sp.ritual && combat.activeTurnIndex < 0 && (
                            <button
                              type="button"
                              onClick={() => handleCastSpell(sp, false, undefined, true)}
                              title="仪式施法：耗时 +10 分钟，不消耗法术位"
                              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                            >
                              🕯️ 仪式
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!canCast}
                            onClick={() => handleCastSpell(sp, false)}
                            title={
                              blockedRage
                                ? '狂暴状态无法施法'
                                : blockedBonusRule
                                  ? '本回合已使用附赠施法，标准动作仅可施放戏法'
                                  : invalidTargets
                                    ? targetCheck.reason
                                    : outOfRange
                                      ? rangeCheck.reason
                                      : !canCast
                                        ? '动作资源或法术位不足'
                                        : sp.summary
                            }
                            className="flex-1 rounded-lg border border-purple-400/50 bg-purple-500/20 px-2 py-1 text-[11px] font-bold text-purple-100 hover:bg-purple-500/35 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {blockedRage
                              ? '狂暴禁法'
                              : blockedBonusRule
                                ? '仅限戏法'
                                : invalidTargets
                                  ? '目标/范围不符'
                                  : outOfRange
                                    ? '超出射程'
                                    : !canCast
                                      ? '资源不足'
                                      : isMultiStrikeSpell
                                        ? `开启 ${meta5e.strikeCount} 发队列`
                                        : sp.attackType === 'spell'
                                          ? '① 掷法术命中'
                                          : sp.attackType === 'save'
                                            ? `① 发起豁免 (DC ${spellSaveDc})`
                                            : '施放法术'}
                          </button>
                          {canAimMapAoe && (
                            <button
                              type="button"
                              onClick={() => handleCastSpell(sp, true)}
                              title="在战棋地图上直接拖动/旋转可视化 AoE 范围圈并框选目标"
                              className="rounded-lg border border-amber-400/60 bg-amber-500/20 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/35"
                            >
                              🗺️ 放圈
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {plTab === 'items' && (() => {
            const consumables = (character.inventory || []).filter(
              (i) => (i.kind === 'consumable' || Boolean(i.charges?.spellId)) && i.quantity > 0
            );
            const selfPotionCost: ActionCostType = houseRules.potionBonusAction ? 'bonus' : 'action';
            const dyingAlly = combat.combatants.find(
              (c) => c.type === 'pc' && (c.hp ?? 1) <= 0 && c.id !== myPcCombatant?.id
            );

            const executeUseChargedWand = async (item: InventoryItem) => {
              if (!item.charges?.spellId) return;
              if (item.charges.current <= 0) {
                pushToast(`🚫 【${item.name}】充能已耗尽（黎明时自动恢复）！`, 'error');
                return;
              }
              const preset = SRD_SPELLS.find((s) => s.id === item.charges!.spellId);
              if (!preset) {
                pushToast(`⚠️ 未找到法术【${item.charges.spellName || item.charges.spellId}】`, 'warn');
                return;
              }
              const { classes: _ignored, ...spellBase } = preset;
              const castLvl = item.charges.castLevel || spellBase.level;
              const spellObj: CharacterSpell = { ...spellBase, level: castLvl as SpellLevel };
              if (!canAffordMyAction(spellObj.actionCost)) {
                pushToast('🚫 本回合动作资源不足，无法挥动魔杖/法杖！', 'error');
                return;
              }
              const nextCurrent = Math.max(0, item.charges.current - 1);
              updateCharacter((prev) => ({
                ...prev,
                inventory: (prev.inventory || []).map((inv) =>
                  inv.id === item.id && inv.charges
                    ? { ...inv, charges: { ...inv.charges, current: nextCurrent } }
                    : inv
                ),
              }));
              await handleCastSpell(spellObj, false, {
                itemId: item.id,
                saveDc: Math.max(15, spellSaveDc),
                attackBonus: Math.max(7, spellAtkBonus),
                isWandCharge: true,
              });
              // DMG p.141: When last charge is expended, roll 1d20 — on a 1, the wand/staff crumbles to ashes!
              if (nextCurrent === 0) {
                const crumble = await rollDice({
                  expression: '1d20',
                  label: `${item.name} · 耗尽最后充能碎裂检定 (出1化灰)`,
                  senderOverride: character.name,
                });
                if (crumble?.roll?.total === 1) {
                  consumeInventoryItem(item.id);
                  socket.emit('log:system-note', {
                    title: '魔法物品损毁',
                    content: `💥【${character.name}】的【${item.name}】耗尽最后 1 点充能且碎裂检定掷出 1，瞬间化为一捧奥术飞灰！`,
                  });
                  pushToast(`💥【${item.name}】碎裂检定掷出 1，已化灰销毁！`, 'error');
                }
              }
            };

            const executeUseSpellScroll = async (item: InventoryItem) => {
              if (!item.spellScroll) return;
              const scroll = item.spellScroll;
              const evalRes = evaluateSpellScrollUsability5e(
                character,
                scroll,
                Boolean(houseRules.anyClassCanUseScrolls)
              );
              if (!evalRes.canUse) {
                pushToast(`🚫 ${evalRes.reason || '无法阅读该魔法卷轴'}`, 'error');
                return;
              }
              if (!evalRes.spellPreset) {
                pushToast(`⚠️ 未在法术库中找到【${scroll.spellName}】的规则数据`, 'warn');
                return;
              }
              const { classes: _ignored, ...spellObj } = evalRes.spellPreset;
              if (!canAffordMyAction(spellObj.actionCost)) {
                pushToast('🚫 本回合动作资源不足，无法阅读该卷轴！', 'error');
                return;
              }
              if (evalRes.needsAbilityCheck) {
                const abMod = calcAbilityMod(character.abilities[evalRes.checkAbility]);
                const chkEntry = await rollDice({
                  expression: `1d20${formatSigned(abMod)}`,
                  label: `高环卷轴阅读检定【${scroll.spellName}】(${evalRes.checkAbility.toUpperCase()} DC ${evalRes.checkDc})`,
                  senderOverride: character.name,
                  meta: { dcTarget: evalRes.checkDc },
                });
                const total = chkEntry?.roll?.total ?? 0;
                if (total < evalRes.checkDc) {
                  tryConsumeMyAction(spellObj.actionCost);
                  consumeInventoryItem(item.id);
                  socket.emit('log:system-note', {
                    title: '魔法卷轴施法失败',
                    content: `💨【${character.name}】尝试阅读高环卷轴【${scroll.spellName}】但施法属性检定失败（${total} < DC ${evalRes.checkDc}），法术未能成型，卷轴化为灰烬！`,
                  });
                  pushToast(`❌ 高环卷轴阅读失败（${total} < DC ${evalRes.checkDc}），卷轴化灰销毁！`, 'error');
                  return;
                }
                pushToast(`✅ 高环卷轴检定通过（${total} ≥ DC ${evalRes.checkDc}）！立即施放【${scroll.spellName}】！`, 'gold');
              }
              await handleCastSpell(spellObj, false, {
                itemId: item.id,
                saveDc: scroll.saveDc,
                attackBonus: scroll.attackBonus,
              });
            };

            const executeUseConsumable = (item: InventoryItem, targetId?: string, isSelfDrink = false) => {
              const eff = item.consumableEffect;
              if (!eff) {
                consumeInventoryItem(item.id);
                socket.emit('log:system-note', {
                  title: `使用道具 · ${item.name}`,
                  content: `${character.name} 使用了【${item.name}】。`,
                });
                return;
              }
              const actionCost: ActionCostType =
                isSelfDrink && eff.isPotion ? selfPotionCost : 'action';
              if (!canAffordMyAction(actionCost)) {
                pushToast(
                  `🚫 本回合${actionCost === 'bonus' ? '附赠动作' : '标准动作'}已用尽，无法使用【${item.name}】！`,
                  'error'
                );
                return;
              }
              const finalTargetId = isSelfDrink ? myPcCombatant?.id : targetId || primaryTarget?.id;
              if (!finalTargetId) {
                pushToast(`请先锁定 1 名目标（或先加入先攻表）再使用【${item.name}】`, 'warn');
                return;
              }
              socket.emit(
                'combat:use-item',
                {
                  actorCombatantId: myPcCombatant?.id,
                  actorName: character.name,
                  targetCombatantId: finalTargetId,
                  itemName: item.name,
                  effectType: eff.effectType,
                  diceExpr: eff.diceExpr,
                  damageType: eff.damageType,
                  rangeFt: eff.rangeFt,
                  saveAbility: eff.saveAbility,
                  saveDc: eff.saveDc,
                  applyConditionOnFail: eff.applyConditionOnFail,
                  effectiveVsTypes: eff.effectiveVsTypes,
                },
                (res: { ok: boolean; error?: string }) => {
                  if (!res?.ok) {
                    pushToast(`🚫 ${res?.error || '道具使用失败'}`, 'error');
                    return;
                  }
                  tryConsumeMyAction(actionCost);
                  consumeInventoryItem(item.id);
                }
              );
            };

            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>
                    当前喝药房规：
                    <strong className="text-gold-300">
                      {houseRules.potionBonusAction ? '附赠动作自饮 (BG3/2024)' : '标准动作自饮 (2014 PHB)'}
                    </strong>
                    {' · '}喂服/投掷他人消耗标准动作
                  </span>
                  {dyingAlly && (
                    <button
                      type="button"
                      disabled={!canAffordMyAction('action')}
                      onClick={() => {
                        if (!tryConsumeMyAction('action')) return;
                        const medBonus = getCharacterSkillBonus5e(character, 'medicine').bonus;
                        socket.emit(
                          'combat:stabilize',
                          {
                            actorCombatantId: myPcCombatant?.id,
                            actorName: character.name,
                            targetCombatantId: dyingAlly.id,
                            medicineBonus: medBonus,
                          },
                          (res: { ok: boolean; error?: string }) => {
                            if (!res?.ok && res?.error) pushToast(`🚫 ${res.error}`, 'error');
                          }
                        );
                      }}
                      className="rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/35 disabled:opacity-35"
                    >
                      🩹 急救稳伤 {dyingAlly.name} (医药 DC 10)
                    </button>
                  )}
                </div>

                {consumables.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    背包暂无战斗消耗品，可在「完整人物卡 → 装备与背包」添加药水/投掷瓶。
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {consumables.map((item) => {
                      if (item.charges?.spellId) {
                        const ch = item.charges;
                        return (
                          <div
                            key={item.id}
                            className="flex min-w-[215px] max-w-[280px] flex-col justify-between gap-1.5 rounded-xl border border-gold-400/50 bg-amber-950/25 p-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-bold text-gold-200">🪄 {item.name}</span>
                              <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                                ⚡ {ch.current}/{ch.max}
                              </span>
                            </div>
                            <RichTooltip content={item.summary}>
                              <div className="line-clamp-2 text-[10px] text-slate-400">
                                {item.summary}
                              </div>
                            </RichTooltip>
                            <button
                              type="button"
                              disabled={ch.current <= 0 || !canAffordMyAction('action')}
                              onClick={() => void executeUseChargedWand(item)}
                              className="w-full rounded-lg bg-gradient-to-r from-amber-400 to-gold-400 px-2.5 py-1 text-[11px] font-extrabold text-obsidian-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {ch.current <= 0
                                ? '充能耗尽（黎明恢复）'
                                : `⚡ 消耗 1 充能施放【${ch.spellName || '法术'}】`}
                            </button>
                          </div>
                        );
                      }
                      if (item.spellScroll) {
                        const evalRes = evaluateSpellScrollUsability5e(
                          character,
                          item.spellScroll,
                          Boolean(houseRules.anyClassCanUseScrolls)
                        );
                        const spCost = evalRes.spellPreset?.actionCost || 'action';
                        const badge = actionCostBadge(spCost);
                        return (
                          <div
                            key={item.id}
                            className="flex min-w-[215px] max-w-[280px] flex-col justify-between gap-1.5 rounded-xl border border-purple-500/45 bg-purple-950/25 p-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-bold text-purple-200">📜 {item.name}</span>
                              <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold-300">
                                ×{item.quantity}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              <span className={`rounded border px-1 py-0.5 font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              <span className="rounded bg-obsidian-950 px-1 py-0.5 font-mono text-sky-300">
                                DC {item.spellScroll.saveDc} / +{item.spellScroll.attackBonus}
                              </span>
                              {evalRes.needsAbilityCheck && (
                                <span className="rounded bg-amber-950/80 px-1 py-0.5 text-amber-300">
                                  高环检定DC{evalRes.checkDc}
                                </span>
                              )}
                            </div>
                            <RichTooltip content={item.summary}>
                              <div className="line-clamp-2 text-[10px] text-slate-400">
                                {item.summary}
                              </div>
                            </RichTooltip>
                            <button
                              type="button"
                              disabled={!evalRes.canUse || !canAffordMyAction(spCost)}
                              title={!evalRes.canUse ? evalRes.reason : '不消耗法术位，用完销毁'}
                              onClick={() => void executeUseSpellScroll(item)}
                              className="w-full rounded-lg bg-gradient-to-r from-purple-500/80 to-gold-500/85 px-2.5 py-1 text-[11px] font-extrabold text-obsidian-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {!evalRes.canUse
                                ? '🚫 职业不可阅读'
                                : `✨ 阅读卷轴施放 [${badge.label}]`}
                            </button>
                          </div>
                        );
                      }

                      const eff = item.consumableEffect;
                      const isAllyItem =
                        eff?.targetDisposition === 'ally' || eff?.targetDisposition === 'self';
                      const canSelfDrink = Boolean(
                        eff && (eff.effectType === 'heal' || eff.effectType === 'temp_hp' || eff.effectType === 'cure_poison')
                      );
                      const selfCostLabel =
                        eff?.isPotion && houseRules.potionBonusAction ? '附赠' : '动作';
                      const selfCanAfford = canAffordMyAction(
                        eff?.isPotion ? selfPotionCost : 'action'
                      );
                      const throwCanAfford = canAffordMyAction('action');
                      return (
                        <div
                          key={item.id}
                          className="flex min-w-[205px] max-w-[270px] flex-col justify-between gap-1.5 rounded-xl border border-emerald-500/35 bg-obsidian-900 p-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold text-emerald-200">{item.name}</span>
                            <span className="rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold-300">
                              ×{item.quantity}
                            </span>
                          </div>
                          <RichTooltip content={item.summary}>
                            <div className="line-clamp-2 text-[10px] text-slate-400">
                              {item.summary}
                            </div>
                          </RichTooltip>
                          <div className="flex flex-wrap gap-1.5">
                            {canSelfDrink && (
                              <button
                                type="button"
                                disabled={!selfCanAfford}
                                onClick={() => executeUseConsumable(item, myPcCombatant?.id, true)}
                                className="flex-1 rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                🧪 自饮 [{selfCostLabel}]
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!throwCanAfford || !primaryTarget}
                              title={
                                !primaryTarget
                                  ? `请先锁定 1 名${isAllyItem ? '队友' : '敌对'}目标`
                                  : `对【${primaryTarget.name}】使用（射程 ${eff?.rangeFt || 20} 尺）`
                              }
                              onClick={() => executeUseConsumable(item, primaryTarget?.id, false)}
                              className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-35 ${
                                isAllyItem
                                  ? 'bg-sky-500/20 text-sky-200 hover:bg-sky-500/35'
                                  : 'bg-crimson-700/40 text-rose-200 hover:bg-crimson-600/55'
                              }`}
                            >
                              {isAllyItem
                                ? `🎯 投掷/喂服${primaryTarget ? `→${primaryTarget.name}` : ''}`
                                : `💥 投掷${primaryTarget ? `→${primaryTarget.name}` : ''}`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {plTab === 'resources' && (
            <div className="flex flex-wrap gap-2">
              {character.resources.length === 0 ? (
                <div className="py-2 text-slate-500">当前无特殊职业资源，可在人物卡中添加。</div>
              ) : (
                character.resources.map((res) => {
                  const cost =
                    res.actionCost ||
                    (res.name.includes('动作如潮') || res.name.includes('奥术回想')
                      ? 'free'
                      : 'bonus');
                  const badge = actionCostBadge(cost);
                  const canUse = res.current > 0 && canAffordMyAction(cost);
                  const isLayOnHands =
                    res.effectKind === 'layOnHands' || res.name.includes('圣疗');
                  if (isLayOnHands) {
                    const clampedAmt = Math.max(1, Math.min(res.current || 1, layOnHandsAmt));
                    return (
                      <div
                        key={res.id}
                        className="flex min-w-[260px] flex-col gap-1.5 rounded-xl border border-gold-500/40 bg-obsidian-900 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-bold text-gold-200">
                            <Zap className="h-3.5 w-3.5 text-amber-400" />
                            {res.name}
                            <span className={`rounded border px-1 text-[10px] ${badge.cls}`}>{badge.label}</span>
                          </div>
                          <span className="rounded-lg bg-obsidian-950 px-2 py-0.5 font-mono text-xs font-extrabold text-gold-300">
                            {res.current}/{res.max}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, res.current)}
                            value={clampedAmt}
                            onChange={(e) => setLayOnHandsAmt(Math.max(1, Number(e.target.value) || 1))}
                            className="w-14 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-center font-mono text-xs text-gold-300"
                          />
                          <button
                            type="button"
                            disabled={!canUse}
                            onClick={() => triggerClassResource(res, { amount: clampedAmt })}
                            title="触及 5 尺内盟友（未锁目标则治疗自身）"
                            className="flex-1 rounded-lg bg-emerald-600/30 border border-emerald-400/50 px-2 py-1 text-[11px] font-bold text-emerald-100 hover:bg-emerald-600/50 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            治疗 {clampedAmt} 点
                          </button>
                          <button
                            type="button"
                            disabled={!canUse || res.current < 5}
                            onClick={() => triggerClassResource(res, { curePoison: true })}
                            title="消耗 5 点圣疗池解除 5 尺内盟友/自身的【中毒】状态"
                            className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            解毒(5点)
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <button
                      key={res.id}
                      type="button"
                      disabled={!canUse}
                      onClick={() => handleUseClassResource(res)}
                      title={!canUse ? '次数或动作/附赠资源不足' : res.description}
                      className="flex min-w-[190px] items-center justify-between gap-3 rounded-xl border border-gold-500/40 bg-obsidian-900 p-2.5 text-left transition hover:border-gold-300 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 font-bold text-gold-200">
                          <Zap className="h-3.5 w-3.5 text-amber-400" />
                          {res.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <span className={`rounded border px-1 ${badge.cls}`}>{badge.label}</span>
                          <span>{res.resetOn === 'short' ? '短休恢复' : '长休恢复'}</span>
                        </div>
                      </div>
                      <span className="rounded-lg bg-obsidian-950 px-2 py-1 font-mono text-sm font-extrabold text-gold-300">
                        {res.current}/{res.max}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const EconomyGemsBar: React.FC<{
  eco: {
    actions: number;
    maxActions: number;
    bonusActions: number;
    maxBonusActions: number;
    reactions: number;
    maxReactions: number;
    movementRemaining: number;
    maxMovement: number;
  };
  onSpend: (kind: 'action' | 'bonus' | 'reaction' | 'movement' | 'reset', delta?: number) => void;
}> = ({ eco, onSpend }) => {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => onSpend('action', eco.actions > 0 ? -1 : 1)}
        title="标准动作（绿圆点）：点击手动消耗或恢复"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${
          eco.actions > 0
            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
            : 'border-obsidian-700 bg-obsidian-900 text-slate-500 line-through'
        }`}
      >
        <Circle className={`h-3 w-3 ${eco.actions > 0 ? 'fill-emerald-400 text-emerald-300' : ''}`} />
        动作 {eco.actions}/{eco.maxActions}
      </button>

      <button
        type="button"
        onClick={() => onSpend('bonus', eco.bonusActions > 0 ? -1 : 1)}
        title="附赠动作（橙三角）：点击手动消耗或恢复"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${
          eco.bonusActions > 0
            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
            : 'border-obsidian-700 bg-obsidian-900 text-slate-500 line-through'
        }`}
      >
        <Triangle
          className={`h-3 w-3 ${eco.bonusActions > 0 ? 'fill-amber-400 text-amber-300' : ''}`}
        />
        附赠 {eco.bonusActions}/{eco.maxBonusActions}
      </button>

      <button
        type="button"
        onClick={() => onSpend('reaction', eco.reactions > 0 ? -1 : 1)}
        title="反应（紫菱形）：用于借机攻击/护盾术/法术反制，点击手动消耗或恢复"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${
          eco.reactions > 0
            ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
            : 'border-obsidian-700 bg-obsidian-900 text-slate-500 line-through'
        }`}
      >
        <Swords className="h-3 w-3" />
        反应 {eco.reactions}/{eco.maxReactions}
      </button>

      <div className="inline-flex items-center overflow-hidden rounded-lg border border-sky-500/40 bg-sky-950/35 font-mono text-[11px]">
        <span className="inline-flex items-center gap-1 px-2 py-1 font-bold text-sky-200">
          <Footprints className="h-3 w-3 text-sky-400" />
          {eco.movementRemaining}/{eco.maxMovement}尺
        </span>
        <button
          type="button"
          onClick={() => onSpend('movement', -5)}
          title="消耗 5 尺（1 格）移动力"
          className="border-l border-sky-500/30 px-1.5 py-1 text-[10px] text-sky-300 hover:bg-sky-500/20"
        >
          -5
        </button>
      </div>

      <button
        type="button"
        onClick={() => onSpend('reset')}
        title="重置本回合动作经济"
        className="rounded-md p-1 text-slate-500 hover:bg-obsidian-800 hover:text-gold-300"
      >
        <RotateCcw className="h-3 w-3" />
      </button>
    </div>
  );
};
