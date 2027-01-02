import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  CheckCircle2,
  Crosshair,
  Dices,
  Flame,
  ShieldAlert,
  Sparkles,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  calcAbilityMod,
  calcProficiencyBonus,
  calcTokenDistanceFt,
  canCreatureSeeTarget5e,
  computeAttackAdvantage5e,
  computeBlessBaneRollModifier5e,
  doubleDamageDiceExpression,
  evaluateActionRange5e,
  evaluateCustomBuffModifiers5e,
  extractSingleWeaponDie5e,
  findTokenForCombatant,
  formatSigned,
  getBrutalCriticalExtraDice5e,
  getChampionCritThreshold5e,
  getCharacterFeatsAndInvocations5e,
  getRacialPassives5e,
  getSuperiorityDie,
  hasImprovedDivineSmite5e,
  inferAttackRangeFt,
  isAttackMagicalOrSilvered5e,
  isCombatantDead,
  isCreatureUndeadOrFiend5e,
  resolveWeaponAttackProfile5e,
  type AbilityKey,
  type Combatant,
  type ConditionTag,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const TargetSelectorBar: React.FC<{
  actorCombatant?: Combatant;
}> = ({ actorCombatant }) => {
  const {
    role,
    members,
    combat,
    battleMap,
    selectedTargetIds,
    toggleSelectedTarget,
    clearSelectedTargets,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      members: s.members,
      combat: s.combat,
      battleMap: s.battleMap,
      selectedTargetIds: s.selectedTargetIds,
      toggleSelectedTarget: s.toggleSelectedTarget,
      clearSelectedTargets: s.clearSelectedTargets,
      pushToast: s.pushToast,
    }))
  );

  const [smiteSlotKey, setSmiteSlotKey] = useState<string>('');
  const [nonLethalStrike, setNonLethalStrike] = useState(false);

  const socket = getSocket();

  const missingOnlinePls =
    role === 'DM'
      ? members.filter(
          (m) =>
            m.role === 'PL' &&
            m.online &&
            !combat.combatants.some((c) => c.type === 'pc' && c.ownerClientId === m.clientId)
        )
      : [];

  const actorToken =
    actorCombatant && battleMap
      ? findTokenForCombatant(actorCombatant, battleMap.tokens)
      : undefined;

  const getDistanceLabel = (target: Combatant): string | null => {
    if (!actorToken || !battleMap || target.id === actorCombatant?.id) return null;
    const tTok = findTokenForCombatant(target, battleMap.tokens);
    if (!tTok) return null;
    return `${calcTokenDistanceFt(actorToken, tTok, battleMap.gridSize)}尺`;
  };

  const lockedTargets = selectedTargetIds
    .map((id) => combat.combatants.find((c) => c.id === id))
    .filter((c): c is Combatant => Boolean(c));

  const selectableTargets = combat.combatants.filter((c) => {
    if (c.id === actorCombatant?.id) return false;
    if (role === 'PL' && c.type === 'monster' && isCombatantDead(c)) return false;
    return true;
  });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* Locked target chips with live 5e distance */}
      {lockedTargets.map((t) => {
        const dist = getDistanceLabel(t);
        const isPartyAlly = t.type === 'pc' || t.type === 'npc';
        return (
          <span
            key={t.id}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
              isPartyAlly && role === 'PL'
                ? 'border-sky-400/75 bg-sky-900/55 text-sky-100'
                : 'border-rose-400/75 bg-crimson-900/60 text-rose-100'
            }`}
          >
            <Crosshair
              className={`h-3 w-3 ${isPartyAlly && role === 'PL' ? 'text-sky-300' : 'text-rose-300'}`}
            />
            <span>
              {t.name}
              {isPartyAlly && role === 'PL' ? ' (盟友)' : ''}
            </span>
            {dist && (
              <span className="rounded bg-obsidian-950/80 px-1 font-mono text-[10px] text-amber-300">
                {dist}
              </span>
            )}
            <button
              type="button"
              onClick={() => toggleSelectedTarget(t.id, true)}
              title="移出目标列表"
              className="ml-0.5 text-rose-300 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        );
      })}

      {/* Add / Switch Target Dropdown */}
      {selectableTargets.length > 0 && (
        <div className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-0.5 text-[11px] text-slate-300">
          <Crosshair className="h-3 w-3 shrink-0 text-slate-400" />
          <select
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (!id) return;
              // If user already has targets and chooses another, add to AoE multi-target list if holding multi, else switch (or add via option)
              if (id.startsWith('add:')) {
                toggleSelectedTarget(id.slice(4), true);
              } else {
                toggleSelectedTarget(id, false);
              }
            }}
            className="max-w-[145px] bg-transparent text-[11px] font-semibold text-slate-200 focus:outline-none"
          >
            <option value="" className="bg-obsidian-950 text-slate-400">
              {lockedTargets.length === 0
                ? '锁定目标（先攻/地图点选）'
                : `+ 切换或追加目标 (${lockedTargets.length})`}
            </option>
            {selectableTargets.map((c) => {
              const dist = getDistanceLabel(c);
              const already = selectedTargetIds.includes(c.id);
              return (
                <option key={c.id} value={c.id} className="bg-obsidian-950 text-slate-100">
                  {already ? '✓ ' : ''}
                  {c.type === 'monster' ? '💀 ' : '🛡 '}
                  {c.name}
                  {dist ? ` (${dist})` : ''}
                </option>
              );
            })}
            {lockedTargets.length > 0 &&
              selectableTargets
                .filter((c) => !selectedTargetIds.includes(c.id))
                .map((c) => {
                  const dist = getDistanceLabel(c);
                  return (
                    <option
                      key={`add-${c.id}`}
                      value={`add:${c.id}`}
                      className="bg-obsidian-950 text-amber-200"
                    >
                      + AoE 追加：{c.name}
                      {dist ? ` (${dist})` : ''}
                    </option>
                  );
                })}
          </select>
          {lockedTargets.length > 1 && (
            <button
              type="button"
              onClick={clearSelectedTargets}
              title="清空全部目标"
              className="text-[10px] text-slate-400 hover:text-rose-300"
            >
              清空
            </button>
          )}
        </div>
      )}

      {/* DM Quick-Pull Online PLs Button when online PLs are not yet in combat! */}
      {missingOnlinePls.length > 0 && (
        <button
          type="button"
          onClick={() => {
            socket.emit(
              'combat:add-all-online-pcs',
              {},
              (res: { ok: boolean; addedCount?: number; combatantId?: string }) => {
                if (res?.ok && res.addedCount) {
                  if (res.combatantId) toggleSelectedTarget(res.combatantId, false);
                  pushToast(
                    `✅ 已拉入 ${res.addedCount} 名在线 PL 入战并锁定目标！`,
                    'gold'
                  );
                }
              }
            );
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/35"
        >
          <UserPlus className="h-3 w-3" />
          拉 {missingOnlinePls.length} 名在线 PL 入战
        </button>
      )}
    </div>
  );
};

export const PendingActionStrip: React.FC = () => {
  const {
    role,
    clientId,
    combat,
    battleMap,
    character,
    defaultAdvantage,
    selectedTargetId,
    selectedTargetIds,
    updateCharacter,
    rollDice,
    pendingHitAttack,
    setPendingHitAttack,
    pendingShieldAlert,
    setPendingShieldAlert,
    activeSaveBatch,
    setActiveSaveBatch,
    activeStrikeQueue,
    setActiveStrikeQueue,
    activeCombatBuffs,
    setActiveCombatBuffs,
    absorbElementsCharge,
    setAbsorbElementsCharge,
    setCritAttack,
    sneakAttackUsedThisTurn,
    setSneakAttackUsedThisTurn,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      clientId: s.clientId,
      combat: s.combat,
      battleMap: s.battleMap,
      character: s.character,
      defaultAdvantage: s.defaultAdvantage,
      selectedTargetId: s.selectedTargetId,
      selectedTargetIds: s.selectedTargetIds,
      updateCharacter: s.updateCharacter,
      rollDice: s.rollDice,
      pendingHitAttack: s.pendingHitAttack,
      setPendingHitAttack: s.setPendingHitAttack,
      pendingShieldAlert: s.pendingShieldAlert,
      setPendingShieldAlert: s.setPendingShieldAlert,
      activeSaveBatch: s.activeSaveBatch,
      setActiveSaveBatch: s.setActiveSaveBatch,
      activeStrikeQueue: s.activeStrikeQueue,
      setActiveStrikeQueue: s.setActiveStrikeQueue,
      activeCombatBuffs: s.activeCombatBuffs,
      setActiveCombatBuffs: s.setActiveCombatBuffs,
      absorbElementsCharge: s.absorbElementsCharge,
      setAbsorbElementsCharge: s.setAbsorbElementsCharge,
      setCritAttack: s.setCritAttack,
      sneakAttackUsedThisTurn: s.sneakAttackUsedThisTurn,
      setSneakAttackUsedThisTurn: s.setSneakAttackUsedThisTurn,
      pushToast: s.pushToast,
    }))
  );

  const [smiteSlotKey, setSmiteSlotKey] = useState<string>('');
  const [nonLethalStrike, setNonLethalStrike] = useState(false);

  const socket = getSocket();

  const hasActiveBuffs = Boolean(
    activeCombatBuffs.recklessAttackTurn ||
      activeCombatBuffs.sacredWeaponActive ||
      activeCombatBuffs.vowOfEnmityTargetId ||
      activeCombatBuffs.markedTarget
  );

  if (!pendingHitAttack && !activeSaveBatch && !activeStrikeQueue && !hasActiveBuffs) return null;

  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const supDie = getSuperiorityDie(character.level);
  const supRes = character.resources.find((r) => r.name.includes('卓越骰'));
  const hasSupDie = Boolean(supRes && supRes.current > 0);
  const kiRes = character.resources.find((r) => r.name.includes('气点'));
  const hasKi = Boolean(kiRes && kiRes.current > 0);
  const luckyRes = character.resources.find((r) => r.name.includes('幸运点'));
  const hasLuckyPoint = Boolean(luckyRes && luckyRes.current > 0);
  const hasFeature = (id: string) => (character.featureActions || []).some((f) => f.id === id);

  const myPcCombatant =
    combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId) ||
    combat.combatants.find((c) => c.type === 'pc' && c.name === character.name);
  const primaryTarget = selectedTargetId
    ? combat.combatants.find((c) => c.id === selectedTargetId)
    : undefined;

  // Execute one strike from Active Strike Queue (Monk Flurry x2, Eldritch Blast, Scorching Ray, Magic Missile, Frenzy, Riposte!)
  const handleExecuteQueuedStrike = async () => {
    if (!activeStrikeQueue || activeStrikeQueue.remaining <= 0) return;

    if (selectedTargetIds.length > 1) {
      pushToast(
        `🚫 【${activeStrikeQueue.label}】每次打击为单体目标，请仅锁定 1 个目标（支持打完这一击后再换目标）！`,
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
        pushToast(`💀 目标【${primaryTarget.name}】已阵亡，请切换其他存活目标！`, 'error');
        return;
      }
    }

    const rangeCheck = primaryTarget
      ? evaluateActionRange5e({
          attacker: myPcCombatant,
          target: primaryTarget,
          battleMap,
          combatants: combat.combatants,
          range: activeStrikeQueue.range,
          isAttackRoll: !activeStrikeQueue.isAutoHit,
        })
      : { status: 'no_tokens' as const };

    if (rangeCheck.status === 'out_of_range') {
      pushToast(`🚫 超出射程/触及：${rangeCheck.reason}`, 'error');
      return;
    }

    const strikeIndex = activeStrikeQueue.total - activeStrikeQueue.remaining + 1;
    const nextRemaining = activeStrikeQueue.remaining - 1;

    // Auto-hit dart (Magic Missile): PHB p.257 requires SEEING the target, and PHB p.275 Shield (+5 temp AC) grants complete immunity!
    if (activeStrikeQueue.isAutoHit) {
      if (activeStrikeQueue.kind === 'magic_missile' && primaryTarget) {
        const sight = canCreatureSeeTarget5e({
          observerId: myPcCombatant?.id,
          observerConditions: character.conditions,
          observerSensesText: character.featuresAndNotes,
          targetId: primaryTarget.id,
          targetConditions: primaryTarget.conditions,
          distanceFt: rangeCheck.distanceFt,
        });
        if (!sight.canSee) {
          pushToast(
            `🚫 【魔法飞弹】须指定可见目标：【${primaryTarget.name}】${sight.reason}！`,
            'error'
          );
          return;
        }
      }
      if (
        activeStrikeQueue.kind === 'magic_missile' &&
        primaryTarget &&
        (primaryTarget.tempAcBonus || 0) >= 5
      ) {
        socket.emit('log:system-note', {
          title: '护盾术免疫魔法飞弹',
          content: `🛡️【${primaryTarget.name}】正受【护盾术】保护，完全抵挡了【${activeStrikeQueue.label}】（第 ${strikeIndex}/${activeStrikeQueue.total} 发，0 伤害）！`,
        });
        pushToast(`🛡️ 【${primaryTarget.name}】受护盾术保护，免疫魔法飞弹！`, 'warn');
        if (nextRemaining <= 0) {
          setActiveStrikeQueue(null);
        } else {
          setActiveStrikeQueue({ ...activeStrikeQueue, remaining: nextRemaining });
        }
        return;
      }
      if (activeStrikeQueue.kind === 'magic_missile' && primaryTarget) {
        socket.emit('combat:magic-missile-target', {
          targetCombatantId: primaryTarget.id,
          attackerName: character.name,
        });
      }
      await rollDice({
        expression: activeStrikeQueue.damageExpr,
        label: `${activeStrikeQueue.label}（第 ${strikeIndex}/${activeStrikeQueue.total} 发 · 必中）`,
        advantage: 'normal',
        senderOverride: character.name,
        consumeInspiration: false,
        meta: primaryTarget
          ? {
              targetCombatantId: primaryTarget.id,
              applyEffect: 'damage',
              damageType: activeStrikeQueue.damageType,
            }
          : undefined,
      });
      if (nextRemaining <= 0) {
        setActiveStrikeQueue(null);
      } else {
        setActiveStrikeQueue({ ...activeStrikeQueue, remaining: nextRemaining });
      }
      return;
    }

    // Attack-roll strike (Two-Step Gated Hit -> Compare AC -> Unlock Damage!)
    const sqBb = computeBlessBaneRollModifier5e(character.conditions);
    const sqBuff = evaluateCustomBuffModifiers5e(myPcCombatant?.customBuffs || character.customBuffs);
    const extraAdv =
      (activeCombatBuffs.recklessAttackTurn && activeStrikeQueue.isMelee) ||
      Boolean(primaryTarget && activeCombatBuffs.vowOfEnmityTargetId === primaryTarget.id) ||
      sqBuff.attackAdvantage === 'advantage';
    const sqExhDis = (character.exhaustion || 0) >= 3;
    const sqExtraDis = sqBuff.attackAdvantage === 'disadvantage';
    const condEval = computeAttackAdvantage5e({
      attackerConditions: character.conditions,
      targetConditions: primaryTarget?.conditions,
      attackerSensesText: character.featuresAndNotes,
      targetSensesText: primaryTarget?.statBlock?.senses,
      isMelee: activeStrikeQueue.isMelee,
      distanceFt: rangeCheck.distanceFt,
      rangeDisadvantageReason:
        [
          rangeCheck.status === 'disadvantage' ? rangeCheck.reason : '',
          sqExhDis ? '力竭 3+ 级攻击劣势' : '',
          sqExtraDis ? '减益攻击劣势' : '',
          defaultAdvantage === 'disadvantage' ? '手动劣势' : '',
        ]
          .filter(Boolean)
          .join('；') || undefined,
      userOverride:
        defaultAdvantage === 'advantage' || extraAdv ? 'advantage' : undefined,
    });

    const sqLabels = [sqBb.label || '', ...sqBuff.attackLabels].filter(Boolean);
    const sqAdvMode = condEval.mode;
    const sqFeats = getCharacterFeatsAndInvocations5e(character);
    const entry = await rollDice({
      expression: `1d20${formatSigned(activeStrikeQueue.attackBonus)}${sqBb.exprSuffix}${sqBuff.attackExprSuffix}`,
      label: `${activeStrikeQueue.label}（第 ${strikeIndex}/${activeStrikeQueue.total} 击）· 命中检定${sqLabels.length ? ` (${sqLabels.join(' / ')})` : ''}`,
      advantage: sqAdvMode,
      senderOverride: character.name,
      meta: {
        isAttack: true,
        isSpellCast: !activeStrikeQueue.isWeaponAttack,
        attackerCombatantId: myPcCombatant?.id,
        targetCombatantId: primaryTarget?.id,
        attackIsMelee: activeStrikeQueue.isMelee,
        attackIsRanged: !activeStrikeQueue.isMelee,
        repellingPushFt:
          activeStrikeQueue.kind === 'eldritch_blast' && sqFeats.repellingBlast ? 10 : undefined,
        critThreshold: activeStrikeQueue.isWeaponAttack
          ? getChampionCritThreshold5e(character)
          : undefined,
        attackAutoCrit: condEval.autoCritOnHit,
        rangeNote: rangeCheck.status === 'disadvantage' ? rangeCheck.reason : undefined,
        conditionAdvNote: condEval.summary || undefined,
      },
    });

    if (nextRemaining <= 0) {
      setActiveStrikeQueue(null);
    } else {
      setActiveStrikeQueue({ ...activeStrikeQueue, remaining: nextRemaining });
    }

    if (entry?.roll) {
      const outcome: 'hit' | 'miss' | 'untargeted' = !primaryTarget
        ? 'untargeted'
        : entry.meta?.attackHit
          ? 'hit'
          : 'miss';
      const isCrit = Boolean(entry.roll.isCritSuccess);

      // Check if marked by Hex / Hunter's Mark -> auto-attach +1d6 rider on hit!
      const mark = activeCombatBuffs.markedTarget;
      const markApplies =
        outcome !== 'miss' &&
        mark &&
        primaryTarget &&
        mark.targetId === primaryTarget.id &&
        (mark.kind === 'hex' || activeStrikeQueue.isWeaponAttack);

      const baseRider = outcome !== 'miss' ? activeStrikeQueue.autoAttachRider : undefined;
      const riderLabels: string[] = [];
      const riderDiceList: string[] = [];
      const typedRiders: Array<{ label: string; diceExpr: string; damageType: string }> = [];
      if (baseRider) {
        riderLabels.push(baseRider.label);
        riderDiceList.push(baseRider.extraDice);
      }
      if (markApplies && mark) {
        if (mark.kind === 'hex') {
          typedRiders.push({
            label: '脆弱诅咒',
            diceExpr: mark.extraDice,
            damageType: mark.damageType || '暗蚀',
          });
        } else {
          riderLabels.push('猎人印记');
          riderDiceList.push(mark.extraDice);
        }
      }

      setPendingHitAttack({
        id: `ph-q-${Date.now()}`,
        actorKind: 'pc',
        actorId: myPcCombatant?.id,
        actorName: character.name,
        attackId: activeStrikeQueue.id,
        attackName: `${activeStrikeQueue.label} (${strikeIndex}/${activeStrikeQueue.total})`,
        targetId: primaryTarget?.id,
        targetName: primaryTarget?.name,
        outcome,
        rollTotal: entry.roll.total,
        attackBonus: activeStrikeQueue.attackBonus,
        isCrit,
        isAutoCrit: outcome === 'hit' && condEval.autoCritOnHit,
        damageExpr: activeStrikeQueue.damageExpr,
        damageType: activeStrikeQueue.damageType,
        isWeaponAttack: activeStrikeQueue.isWeaponAttack,
        isMelee: activeStrikeQueue.isMelee,
        riderLabel: riderLabels.length > 0 ? riderLabels.join('+') : undefined,
        riderExtraDice: riderDiceList.length > 0 ? riderDiceList.join('+') : undefined,
        typedRiders: typedRiders.length > 0 ? typedRiders : undefined,
      });

      if (outcome === 'miss') {
        pushToast(`❌ ${activeStrikeQueue.label} 第 ${strikeIndex} 击未命中，伤害已锁定`, 'info');
      } else if (isCrit || condEval.autoCritOnHit) {
        pushToast(`🔥 ${activeStrikeQueue.label} 第 ${strikeIndex} 击重击命中！请点「掷重击伤害」！`, 'gold');
      }
    }
  };

  const getAvailableSmiteSlots = (): Array<{ kind: 'regular' | 'pact'; level: SpellLevel; key: string; label: string }> => {
    const list: Array<{ kind: 'regular' | 'pact'; level: SpellLevel; key: string; label: string }> = [];
    for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]) {
      const slot = character.spellSlots[lvl];
      if (slot && slot.used < slot.max) {
        list.push({
          kind: 'regular',
          level: lvl,
          key: `regular:${lvl}`,
          label: `${lvl}环 (${slot.max - slot.used}/${slot.max})`,
        });
      }
    }
    if (character.pactSlots.max > 0 && character.pactSlots.used < character.pactSlots.max) {
      const pLvl = character.pactSlots.level as SpellLevel;
      list.push({
        kind: 'pact',
        level: pLvl,
        key: `pact:${pLvl}`,
        label: `契约${pLvl}环 (${character.pactSlots.max - character.pactSlots.used}/${character.pactSlots.max})`,
      });
    }
    return list;
  };

  // Roll Damage for Confirmed Hit Attack (Step 2 of Two-Step Gated Flow!)
  const handleRollConfirmedAttackDamage = async () => {
    if (!pendingHitAttack) return;
    if (pendingHitAttack.outcome === 'miss') return;

    const effectiveCrit = Boolean(pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit);
    let baseExpr = effectiveCrit
      ? doubleDamageDiceExpression(pendingHitAttack.damageExpr)
      : pendingHitAttack.damageExpr;
    // 5e Half-Orc Savage Attacks (+1 die) & Barbarian Lv.9/13/17 Brutal Critical (+1/+2/+3 dice)!
    if (
      effectiveCrit &&
      pendingHitAttack.actorKind === 'pc' &&
      pendingHitAttack.isWeaponAttack &&
      pendingHitAttack.isMelee
    ) {
      const singleDie = extractSingleWeaponDie5e(pendingHitAttack.damageExpr);
      if (singleDie) {
        const extraDiceCount =
          (getRacialPassives5e(character.race).savageAttacks ? 1 : 0) +
          getBrutalCriticalExtraDice5e(character);
        for (let k = 0; k < extraDiceCount; k++) {
          baseExpr = `${baseExpr}+${singleDie}`;
        }
      }
    }
    const riderExpr = pendingHitAttack.riderExtraDice
      ? effectiveCrit
        ? doubleDamageDiceExpression(pendingHitAttack.riderExtraDice)
        : pendingHitAttack.riderExtraDice
      : '';
    const finalExpr = riderExpr ? `${baseExpr}+${riderExpr}` : baseExpr;

    const saveAbility = pendingHitAttack.riderSaveAbility || pendingHitAttack.saveAbility;
    const saveDc = pendingHitAttack.riderSaveDc || pendingHitAttack.saveDc;
    const failCond = pendingHitAttack.riderFailCondition || pendingHitAttack.applyConditionOnFail;
    const hasBatchFollowupSave = Boolean(
      saveAbility &&
        saveDc &&
        pendingHitAttack.targetId &&
        (pendingHitAttack.extraSaveDamageExpr ||
          pendingHitAttack.forcedMoveFt ||
          pendingHitAttack.reduceMaxHpOnFail)
    );

    const primaryRollEntry = await rollDice({
      expression: finalExpr,
      label: `${pendingHitAttack.attackName}${
        pendingHitAttack.riderLabel ? ` + ${pendingHitAttack.riderLabel}` : ''
      } · ${effectiveCrit ? '重击' : ''}${pendingHitAttack.damageType}伤害`,
      advantage: 'normal',
      senderOverride: pendingHitAttack.actorName,
      consumeInspiration: false,
      meta: {
        isCritDamage: effectiveCrit,
        attackerCombatantId: pendingHitAttack.actorId,
        targetCombatantId: pendingHitAttack.targetId,
        applyEffect: pendingHitAttack.targetId ? 'damage' : undefined,
        damageType: pendingHitAttack.damageType,
        attackIsRanged: Boolean(pendingHitAttack.isWeaponAttack && !pendingHitAttack.isMelee),
        attackIsMelee: Boolean(pendingHitAttack.isMelee),
        gwfReroll12: Boolean(pendingHitAttack.gwfEligible),
        isMagicalOrSilvered: isAttackMagicalOrSilvered5e(
          pendingHitAttack.attackName,
          pendingHitAttack.damageType,
          pendingHitAttack.actorKind === 'pc' ? character : undefined
        ),
        nonLethal: Boolean(pendingHitAttack.isMelee && nonLethalStrike),
        lifestealActorId:
          pendingHitAttack.lifesteal === 'all' ? pendingHitAttack.actorId : undefined,
        saveAbility: hasBatchFollowupSave ? undefined : saveAbility,
        saveDc: hasBatchFollowupSave ? undefined : saveDc,
        applyConditionOnFail: hasBatchFollowupSave ? undefined : failCond,
      },
    });

    // Independent Typed Riders (e.g. Paladin Divine Smite Radiant, Warlock Hex Necrotic) — settle each with its OWN damageType!
    if (pendingHitAttack.typedRiders && pendingHitAttack.typedRiders.length > 0) {
      for (const tr of pendingHitAttack.typedRiders) {
        const trExpr = effectiveCrit
          ? doubleDamageDiceExpression(tr.diceExpr)
          : tr.diceExpr;
        await rollDice({
          expression: trExpr,
          label: `${pendingHitAttack.attackName} · ${tr.label} · ${effectiveCrit ? '重击' : ''}${tr.damageType}伤害`,
          advantage: 'normal',
          senderOverride: pendingHitAttack.actorName,
          consumeInspiration: false,
          meta: {
            isCritDamage: effectiveCrit,
            attackerCombatantId: pendingHitAttack.actorId,
            targetCombatantId: pendingHitAttack.targetId,
            applyEffect: pendingHitAttack.targetId ? 'damage' : undefined,
            damageType: tr.damageType,
            isMagicalOrSilvered: true,
            nonLethal: Boolean(pendingHitAttack.isMelee && nonLethalStrike),
          },
        });
      }
    }

    // Dual-Type Compound Damage (e.g. Dragon Bite +1d6 Fire, Mimic +1d8 Acid, Balor +3d8 Lightning, Vampire +2d6 Necrotic Lifesteal!)
    if (pendingHitAttack.bonusDamageExpr && pendingHitAttack.bonusDamageType) {
      const bonusExpr = effectiveCrit
        ? doubleDamageDiceExpression(pendingHitAttack.bonusDamageExpr)
        : pendingHitAttack.bonusDamageExpr;
      await rollDice({
        expression: bonusExpr,
        label: `${pendingHitAttack.attackName} · ${effectiveCrit ? '重击' : ''}附加${pendingHitAttack.bonusDamageType}伤害`,
        advantage: 'normal',
        senderOverride: pendingHitAttack.actorName,
        consumeInspiration: false,
        meta: {
          isCritDamage: effectiveCrit,
          targetCombatantId: pendingHitAttack.targetId,
          applyEffect: pendingHitAttack.targetId ? 'damage' : undefined,
          damageType: pendingHitAttack.bonusDamageType,
          lifestealActorId:
            pendingHitAttack.lifesteal === 'bonus' || pendingHitAttack.lifesteal === 'all'
              ? pendingHitAttack.actorId
              : undefined,
        },
      });
    }

    // Auto-apply guaranteed on-hit condition (respecting target conditionImmunities via combat:apply-target-effect!)
    if (pendingHitAttack.autoApplyConditionOnHit && pendingHitAttack.targetId) {
      socket.emit('combat:apply-target-effect', {
        targetCombatantId: pendingHitAttack.targetId,
        kind: 'condition',
        sourceName: pendingHitAttack.actorName,
        effectName: pendingHitAttack.attackName,
        condition: pendingHitAttack.autoApplyConditionOnHit,
      });
    }

    // Secondary On-Hit Save: Extra Poison Damage (Giant Spider/Assassin) / Pull or Push (Balor Whip) / Reduce Max HP (Wight Life Drain)!
    if (hasBatchFollowupSave && saveAbility && saveDc && pendingHitAttack.targetId) {
      socket.emit('combat:initiate-save', {
        sourceName: pendingHitAttack.actorName,
        effectName: pendingHitAttack.extraSaveDamageExpr
          ? `${pendingHitAttack.attackName} · 附加${pendingHitAttack.extraSaveDamageType || '毒素'}豁免`
          : pendingHitAttack.attackName,
        targetCombatantIds: [pendingHitAttack.targetId],
        saveAbility,
        saveDc,
        damageExpr: pendingHitAttack.extraSaveDamageExpr,
        damageType: pendingHitAttack.extraSaveDamageType || (pendingHitAttack.extraSaveDamageExpr ? '毒素' : undefined),
        saveHalfOnSuccess: pendingHitAttack.saveHalfOnSuccess !== false,
        applyConditionOnFail: failCond,
        forcedMoveFt: pendingHitAttack.forcedMoveFt,
        reduceMaxHpAmount: pendingHitAttack.reduceMaxHpOnFail
          ? primaryRollEntry?.roll?.total || 0
          : undefined,
      });
      pushToast(`🎲 已触发【${pendingHitAttack.attackName}】附带豁免（DC ${saveDc}）！`, 'gold');
    }

    if (pendingHitAttack.actorKind === 'pc' && pendingHitAttack.riderLabel?.includes('偷袭')) {
      setSneakAttackUsedThisTurn(true);
    }

    // V25: Separate Elemental Damage Roll for Absorb Elements (+Nd6 own damage type!)
    if (
      pendingHitAttack.actorKind === 'pc' &&
      pendingHitAttack.isMelee &&
      absorbElementsCharge?.extraDice
    ) {
      const absExpr = effectiveCrit
        ? doubleDamageDiceExpression(absorbElementsCharge.extraDice)
        : absorbElementsCharge.extraDice;
      await rollDice({
        expression: absExpr,
        label: `吸收元素附魔 · ${effectiveCrit ? '重击' : ''}${absorbElementsCharge.damageType}伤害`,
        advantage: 'normal',
        senderOverride: pendingHitAttack.actorName,
        consumeInspiration: false,
        meta: {
          isCritDamage: effectiveCrit,
          attackerCombatantId: pendingHitAttack.actorId,
          targetCombatantId: pendingHitAttack.targetId,
          applyEffect: pendingHitAttack.targetId ? 'damage' : undefined,
          damageType: absorbElementsCharge.damageType,
          isMagicalOrSilvered: true,
        },
      });
    }

    // V25: Paladin Lv.11 Improved Divine Smite (+1d8 Radiant on every melee weapon hit!)
    if (
      pendingHitAttack.actorKind === 'pc' &&
      pendingHitAttack.isWeaponAttack &&
      pendingHitAttack.isMelee &&
      hasImprovedDivineSmite5e(character)
    ) {
      const idsExpr = effectiveCrit ? '2d8' : '1d8';
      await rollDice({
        expression: idsExpr,
        label: `精通至圣斩 · ${effectiveCrit ? '重击' : ''}光耀伤害`,
        advantage: 'normal',
        senderOverride: pendingHitAttack.actorName,
        consumeInspiration: false,
        meta: {
          isCritDamage: effectiveCrit,
          attackerCombatantId: pendingHitAttack.actorId,
          targetCombatantId: pendingHitAttack.targetId,
          applyEffect: pendingHitAttack.targetId ? 'damage' : undefined,
          damageType: '光耀',
          isMagicalOrSilvered: true,
        },
      });
    }

    // V25: Great Weapon Master (PHB p.167): Melee Weapon Crit or Killing Blow unlocks 1 Bonus Action melee strike!
    if (
      pendingHitAttack.actorKind === 'pc' &&
      pendingHitAttack.isWeaponAttack &&
      pendingHitAttack.isMelee &&
      getCharacterFeatsAndInvocations5e(character).gwm
    ) {
      const targetBefore = pendingHitAttack.targetId
        ? combat.combatants.find((c) => c.id === pendingHitAttack.targetId)
        : undefined;
      const estimatedKilled = Boolean(
        targetBefore &&
          targetBefore.hp !== undefined &&
          primaryRollEntry?.roll?.total !== undefined &&
          targetBefore.hp > 0 &&
          targetBefore.hp - primaryRollEntry.roll.total <= 0
      );
      if (effectiveCrit || estimatedKilled) {
        const meleeAtk = (character.attacks || []).find((a) => a.attackType === 'melee');
        if (meleeAtk) {
          const prof = resolveWeaponAttackProfile5e(character, meleeAtk);
          const dmgStr =
            prof.effectiveDamageBonus === 0
              ? prof.effectiveDamageDiceExpr
              : `${prof.effectiveDamageDiceExpr}${formatSigned(prof.effectiveDamageBonus)}`;
          setActiveStrikeQueue({
            id: `gwm-cleave-${Date.now()}`,
            kind: 'frenzy',
            label: `巨武器大师顺劈 [附赠] · ${meleeAtk.name}`,
            remaining: 1,
            total: 1,
            attackBonus: prof.effectiveAttackBonus,
            damageExpr: dmgStr,
            damageType: meleeAtk.damageType,
            range: inferAttackRangeFt(meleeAtk),
            isMelee: true,
            isWeaponAttack: true,
          });
          pushToast('🔥 巨武器大师（重击/击杀）触发！已解锁 1 次附赠动作顺劈攻击！', 'gold');
        }
      }
    }

    setCritAttack(pendingHitAttack.attackId, false);
    if (pendingHitAttack.actorKind === 'pc' && pendingHitAttack.isMelee) {
      setAbsorbElementsCharge(null);
    }
    setNonLethalStrike(false);
    setPendingHitAttack(null);
  };

  // Battle Master Precision Attack: turn a near-miss into a Hit!
  const handlePrecisionAttack = async () => {
    if (!pendingHitAttack || !supRes || supRes.current <= 0) return;
    if (pendingHitAttack.maneuverUsed) {
      pushToast(
        `🚫 按 5e 规则每次攻击只能使用 1 种战技（本次已使用：${pendingHitAttack.maneuverName || '战技'}）`,
        'warn'
      );
      return;
    }
    updateCharacter((prev) => ({
      ...prev,
      resources: prev.resources.map((r) =>
        r.id === supRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
      ),
    }));
    const bonusEntry = await rollDice({
      expression: `1d${supDie}`,
      label: `精准攻击 · 命中补正（原命中 ${pendingHitAttack.rollTotal}）`,
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
    });
    const added = bonusEntry?.roll?.total || 0;
    const newTotal = pendingHitAttack.rollTotal + added;

    if (pendingHitAttack.targetId) {
      socket.emit(
        'combat:recheck-attack-hit',
        { targetCombatantId: pendingHitAttack.targetId, newTotal },
        (res: { ok: boolean; hit?: boolean }) => {
          if (res?.ok && res.hit) {
            setPendingHitAttack({
              ...pendingHitAttack,
              outcome: 'hit',
              rollTotal: newTotal,
              maneuverUsed: true,
              maneuverName: '精准攻击',
            });
            pushToast(`🎯 精准攻击补正 +${added} → 总命中 ${newTotal}，成功逆转命中（本次攻击已消耗战技限额）！`, 'gold');
          } else {
            setPendingHitAttack({
              ...pendingHitAttack,
              rollTotal: newTotal,
              maneuverUsed: true,
              maneuverName: '精准攻击',
            });
            pushToast(`精准攻击补正 +${added} → 总命中 ${newTotal}，仍未穿透目标 AC`, 'warn');
          }
        }
      );
    }
  };

  const attachHitRider = (opts: {
    label: string;
    extraDice?: string;
    damageType?: string;
    spendSlot?: { kind: 'regular' | 'pact'; level: SpellLevel };
    spendSupDie?: boolean;
    isManeuver?: boolean;
    spendKi?: boolean;
    saveAbility?: AbilityKey;
    saveDc?: number;
    failCondition?: ConditionTag;
    forcedMoveFt?: number;
  }) => {
    if (!pendingHitAttack) return;
    if (opts.isManeuver && pendingHitAttack.maneuverUsed) {
      pushToast(
        `🚫 5e 规则每次攻击只能使用 1 种战技（本次攻击已使用【${pendingHitAttack.maneuverName || '战技'}】）！`,
        'warn'
      );
      return;
    }
    if (opts.spendSlot) {
      const sp = opts.spendSlot;
      if (sp.kind === 'regular') {
        const curSlot = character.spellSlots[sp.level];
        if (!curSlot || curSlot.used >= curSlot.max) {
          pushToast(`🚫 ${sp.level} 环法术位已耗尽`, 'error');
          return;
        }
        updateCharacter((prev) => ({
          ...prev,
          spellSlots: {
            ...prev.spellSlots,
            [sp.level]: { ...prev.spellSlots[sp.level], used: prev.spellSlots[sp.level].used + 1 },
          },
        }));
      } else {
        if (!character.pactSlots || character.pactSlots.used >= character.pactSlots.max) {
          pushToast('🚫 契约法术位已耗尽', 'error');
          return;
        }
        updateCharacter((prev) => ({
          ...prev,
          pactSlots: { ...prev.pactSlots, used: prev.pactSlots.used + 1 },
        }));
      }
    }
    if (opts.spendSupDie) {
      if (!supRes || supRes.current <= 0) {
        pushToast('🚫 卓越骰已耗尽', 'error');
        return;
      }
      updateCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === supRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      }));
    }
    if (opts.spendKi) {
      if (!kiRes || kiRes.current <= 0) {
        pushToast('🚫 气点已耗尽', 'error');
        return;
      }
      updateCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === kiRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      }));
    }
    if (opts.damageType && opts.extraDice) {
      const nextTyped = [
        ...(pendingHitAttack.typedRiders || []),
        { label: opts.label, diceExpr: opts.extraDice, damageType: opts.damageType },
      ];
      setPendingHitAttack({
        ...pendingHitAttack,
        typedRiders: nextTyped,
        riderSaveAbility: opts.saveAbility || pendingHitAttack.riderSaveAbility,
        riderSaveDc: opts.saveDc || pendingHitAttack.riderSaveDc,
        riderFailCondition: opts.failCondition || pendingHitAttack.riderFailCondition,
        forcedMoveFt: opts.forcedMoveFt ?? pendingHitAttack.forcedMoveFt,
        maneuverUsed: opts.isManeuver ? true : pendingHitAttack.maneuverUsed,
        maneuverName: opts.isManeuver ? opts.label : pendingHitAttack.maneuverName,
      });
    } else {
      const prevDice = pendingHitAttack.riderExtraDice;
      const prevLbl = pendingHitAttack.riderLabel;
      setPendingHitAttack({
        ...pendingHitAttack,
        riderLabel: prevLbl ? `${prevLbl}+${opts.label}` : opts.label,
        riderExtraDice: opts.extraDice
          ? prevDice
            ? `${prevDice}+${opts.extraDice}`
            : opts.extraDice
          : prevDice,
        riderSaveAbility: opts.saveAbility || pendingHitAttack.riderSaveAbility,
        riderSaveDc: opts.saveDc || pendingHitAttack.riderSaveDc,
        riderFailCondition: opts.failCondition || pendingHitAttack.riderFailCondition,
        forcedMoveFt: opts.forcedMoveFt ?? pendingHitAttack.forcedMoveFt,
        maneuverUsed: opts.isManeuver ? true : pendingHitAttack.maneuverUsed,
        maneuverName: opts.isManeuver ? opts.label : pendingHitAttack.maneuverName,
      });
    }
    pushToast(
      `✨ 已挂载【${opts.label}】${opts.extraDice ? `(${opts.extraDice}${opts.damageType ? ` ${opts.damageType}` : ''})` : ''}，点击「掷伤害」一并结算！`,
      'gold'
    );
  };

  // Roll Shared AoE / Save-First Damage (Step 2 of Save-First Flow!)
  const handleRollSaveBatchDamage = async () => {
    if (!activeSaveBatch || !activeSaveBatch.damageExpr) return;
    await rollDice({
      expression: activeSaveBatch.damageExpr,
      label: `【${activeSaveBatch.effectName}】· ${activeSaveBatch.damageType || ''}伤害结算`,
      advantage: 'normal',
      senderOverride: activeSaveBatch.sourceName,
      consumeInspiration: false,
      meta: {
        applyEffect: 'damage',
        saveBatchId: activeSaveBatch.id,
        damageType: activeSaveBatch.damageType,
      },
    });
    setActiveSaveBatch(null);
  };

  const maneuverDc =
    8 + pb + Math.max(calcAbilityMod(character.abilities.str), calcAbilityMod(character.abilities.dex));
  const monkKiDc = 8 + pb + calcAbilityMod(character.abilities.wis);
  const availableSmiteSlots = role === 'PL' && hasFeature('pal-divine-smite') ? getAvailableSmiteSlots() : [];
  const smiteSlot =
    availableSmiteSlots.find((s) => s.key === smiteSlotKey) || availableSmiteSlots[0] || null;
  const sneakDiceCount = Math.ceil(character.level / 2);

  return (
    <div className="space-y-1.5 border-b border-obsidian-800 bg-obsidian-950/90 px-3 py-2">
      {/* 0. ACTIVE COMBAT BUFFS & TARGET MARKS STRIP */}
      {hasActiveBuffs && role === 'PL' && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="font-bold text-slate-400">生效中增益：</span>
          {activeCombatBuffs.recklessAttackTurn && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/50 bg-crimson-950/60 px-2 py-0.5 font-bold text-rose-200">
              🔥 鲁莽攻击（本回合近战力量优势）
            </span>
          )}
          {activeCombatBuffs.sacredWeaponActive && (
            <span className="inline-flex items-center gap-1 rounded-md border border-gold-400/60 bg-gold-500/15 px-2 py-0.5 font-bold text-gold-200">
              ✨ 神圣武器（武器命中 +{Math.max(1, calcAbilityMod(character.abilities.cha))}）
              <button
                type="button"
                onClick={() => setActiveCombatBuffs({ sacredWeaponActive: false })}
                className="hover:text-white"
              >
                ×
              </button>
            </span>
          )}
          {activeCombatBuffs.vowOfEnmityTargetId && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/60 bg-amber-950/50 px-2 py-0.5 font-bold text-amber-200">
              ⚔️ 仇敌誓言（对【
              {combat.combatants.find((c) => c.id === activeCombatBuffs.vowOfEnmityTargetId)?.name || '目标'}
              】攻击优势）
              <button
                type="button"
                onClick={() => setActiveCombatBuffs({ vowOfEnmityTargetId: null })}
                className="hover:text-white"
              >
                ×
              </button>
            </span>
          )}
          {activeCombatBuffs.markedTarget && (
            <span className="inline-flex items-center gap-1 rounded-md border border-purple-400/60 bg-purple-950/50 px-2 py-0.5 font-bold text-purple-200">
              🔮 {activeCombatBuffs.markedTarget.kind === 'hex' ? '脆弱诅咒' : '猎人印记'} →【
              {activeCombatBuffs.markedTarget.targetName}】（命中自动 +{activeCombatBuffs.markedTarget.extraDice}{' '}
              {activeCombatBuffs.markedTarget.damageType}）
              <button
                type="button"
                onClick={() => setActiveCombatBuffs({ markedTarget: null })}
                className="hover:text-white"
              >
                ×
              </button>
            </span>
          )}
        </div>
      )}

      {/* 0.5 ACTIVE STRIKE QUEUE (Monk Flurry x2, Martial Arts, Frenzy, Riposte, Eldritch Blast, Scorching Ray, Magic Missile) */}
      {activeStrikeQueue && role === 'PL' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/80 bg-gradient-to-r from-amber-950/55 via-obsidian-900 to-obsidian-900 px-3 py-2 shadow-gold">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-obsidian-950">
              剩余 {activeStrikeQueue.remaining}/{activeStrikeQueue.total}
            </span>
            <span className="font-bold text-amber-100">{activeStrikeQueue.label}</span>
            <span className="text-[11px] text-slate-300">
              {primaryTarget
                ? `当前锁定：【${primaryTarget.name}】`
                : '请先锁定 1 名目标'}
            </span>
            <span className="font-mono text-[10px] text-rose-300">
              伤害 {activeStrikeQueue.damageExpr} {activeStrikeQueue.damageType}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExecuteQueuedStrike}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-gold-500 to-amber-400 px-3 py-1 font-mono text-xs font-extrabold text-obsidian-950 shadow hover:brightness-110"
            >
              <Dices className="h-3.5 w-3.5" />
              {activeStrikeQueue.isAutoHit
                ? `发射飞弹 (${activeStrikeQueue.damageExpr} 必中)`
                : `① 掷命中 (${formatSigned(activeStrikeQueue.attackBonus)})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveStrikeQueue(null)}
              title="结束剩余打击队列"
              className="rounded p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 1. TWO-STEP GATED ATTACK RESOLUTION STRIP */}
      {pendingHitAttack && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
            pendingHitAttack.outcome === 'miss'
              ? 'border-crimson-600/60 bg-crimson-950/35'
              : pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit
                ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                : 'border-emerald-500/60 bg-emerald-950/35'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {pendingHitAttack.outcome === 'miss' ? (
              <>
                <XCircle className="h-4 w-4 text-rose-400" />
                <span className="font-bold text-rose-200">
                  ❌ 未命中{pendingHitAttack.targetName ? `【${pendingHitAttack.targetName}】` : ''}（命中{' '}
                  {pendingHitAttack.rollTotal} 未穿透 AC）
                </span>
                <span className="rounded bg-obsidian-900 px-1.5 py-0.5 text-[10px] text-slate-400">
                  伤害已锁定
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="font-bold text-emerald-200">
                  {pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit ? '🔥 重击命中' : '✅ 命中'}
                  {pendingHitAttack.targetName ? `【${pendingHitAttack.targetName}】` : '（未锁定目标）'}
                  （总计 {pendingHitAttack.rollTotal}）
                </span>
                {pendingHitAttack.isAutoCrit && (
                  <span className="rounded bg-gold-500/25 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                    麻痹/昏迷 5尺内自动重击
                  </span>
                )}
                {pendingHitAttack.riderLabel && (
                  <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                    已附加：{pendingHitAttack.riderLabel}
                    {pendingHitAttack.riderExtraDice ? ` (+${pendingHitAttack.riderExtraDice})` : ''}
                  </span>
                )}
                {pendingHitAttack.typedRiders?.map((tr, i) => (
                  <span
                    key={`${tr.label}-${i}`}
                    className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-bold text-purple-200"
                  >
                    已附加：{tr.label} (+{tr.diceExpr} {tr.damageType})
                  </span>
                ))}
                {role === 'DM' &&
                  pendingShieldAlert &&
                  pendingShieldAlert.targetCombatantId === pendingHitAttack.targetId && (
                    <span className="animate-pulse rounded border border-sky-400/70 bg-sky-950/80 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                      🛡️ 【{pendingShieldAlert.targetName}】持有护盾术反应
                      {pendingShieldAlert.willDeflect ? '（可挡下！先扣血也会自动退回）' : ''}
                    </span>
                  )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Battle Master Precision Attack on MISS (5e PHB p.73: 1 maneuver per attack)! */}
            {pendingHitAttack.outcome === 'miss' &&
              role === 'PL' &&
              pendingHitAttack.actorKind === 'pc' &&
              hasFeature('bm-precision-attack') &&
              hasSupDie &&
              !pendingHitAttack.maneuverUsed && (
                <button
                  type="button"
                  onClick={handlePrecisionAttack}
                  className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-gold-500/20 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/35"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  精准攻击 (+1d{supDie} 补救命中)
                </button>
              )}

            {/* V25: Lucky Feat (PHB p.167): Spend 1 Luck Point to reroll d20 on a missed attack! */}
            {pendingHitAttack.outcome === 'miss' &&
              role === 'PL' &&
              pendingHitAttack.actorKind === 'pc' &&
              hasLuckyPoint &&
              luckyRes && (
                <button
                  type="button"
                  onClick={async () => {
                    updateCharacter((prev) => ({
                      ...prev,
                      resources: prev.resources.map((r) =>
                        r.id === luckyRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
                      ),
                    }));
                    const rerollEntry = await rollDice({
                      expression: '1d20',
                      label: `🍀 幸运专长重掷（${pendingHitAttack.attackName}）`,
                      advantage: 'normal',
                      senderOverride: character.name,
                      consumeInspiration: false,
                    });
                    const d20Val = rerollEntry?.roll?.total || 1;
                    // Use exact stored attackBonus (never guess with rollTotal - 5!)
                    const exactBonus =
                      typeof pendingHitAttack.attackBonus === 'number'
                        ? pendingHitAttack.attackBonus
                        : 0;
                    const newTotal = d20Val + exactBonus;
                    if (pendingHitAttack.targetId) {
                      socket.emit(
                        'combat:recheck-attack-hit',
                        { targetCombatantId: pendingHitAttack.targetId, newTotal },
                        (res: { ok: boolean; hit?: boolean }) => {
                          if (res?.ok && (res.hit || d20Val === 20)) {
                            setPendingHitAttack({
                              ...pendingHitAttack,
                              outcome: 'hit',
                              isCrit: d20Val === 20,
                              rollTotal: newTotal,
                            });
                            pushToast(`🍀 幸运重掷出 ${d20Val}（总计 ${newTotal}），成功逆转命中！`, 'gold');
                          } else {
                            pushToast(`🍀 幸运重掷出 ${d20Val}（总计 ${newTotal}），仍未穿透 AC`, 'warn');
                          }
                        }
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                >
                  🍀 幸运重掷 ({luckyRes.current})
                </button>
              )}

            {/* V25: Non-Lethal Knockout Toggle on Confirmed Melee Hit (PHB p.198) */}
            {pendingHitAttack.outcome !== 'miss' && pendingHitAttack.isMelee && (
              <button
                type="button"
                onClick={() => setNonLethalStrike((v) => !v)}
                title="PHB p.198：近战击倒至 0 HP 时击晕留活口（昏迷且稳定）"
                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                  nonLethalStrike
                    ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-sky-200'
                }`}
              >
                💫 {nonLethalStrike ? '非致命：开' : '非致命'}
              </button>
            )}

            {/* PL Hit-Rider Buttons in the Hit->Damage Window */}
            {pendingHitAttack.outcome !== 'miss' &&
              role === 'PL' &&
              pendingHitAttack.actorKind === 'pc' &&
              pendingHitAttack.isWeaponAttack && (
                <>
                  {smiteSlot &&
                    pendingHitAttack.isMelee &&
                    !pendingHitAttack.riderLabel?.includes('至圣斩') &&
                    !pendingHitAttack.typedRiders?.some((tr) => tr.label.includes('至圣斩')) && (() => {
                    const smiteTarget = pendingHitAttack.targetId
                      ? combat.combatants.find((c) => c.id === pendingHitAttack.targetId)
                      : undefined;
                    const vsUndeadFiend = isCreatureUndeadOrFiend5e(smiteTarget);
                    // 5e PHB p.85: melee weapon hit ONLY; 2d8 + 1d8/slot above 1st (max 5d8) + 1d8 vs Undead/Fiends (max 6d8)!
                    const smiteDice = Math.min(5, 1 + smiteSlot.level) + (vsUndeadFiend ? 1 : 0);
                    return (
                      <div className="inline-flex items-center gap-1">
                        {availableSmiteSlots.length > 1 && (
                          <select
                            value={smiteSlot.key}
                            onChange={(e) => setSmiteSlotKey(e.target.value)}
                            title="选择至圣斩消耗的法术位环阶"
                            className="rounded-lg border border-amber-400/50 bg-obsidian-900 px-1.5 py-1 text-[10px] font-bold text-amber-200 focus:outline-none"
                          >
                            {availableSmiteSlots.map((s) => (
                              <option key={s.key} value={s.key} className="bg-obsidian-950 text-amber-100">
                                {s.label}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            attachHitRider({
                              label: `至圣斩(${smiteSlot.level}环${vsUndeadFiend ? '·克制不死/邪魔' : ''})`,
                              extraDice: `${smiteDice}d8`,
                              damageType: '光耀',
                              spendSlot: { kind: smiteSlot.kind, level: smiteSlot.level },
                            })
                          }
                          className="rounded-lg border border-amber-400/60 bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/30"
                        >
                          ✨ +至圣斩 ({smiteDice}d8 光耀{vsUndeadFiend ? ' ☀' : ''})
                        </button>
                      </div>
                    );
                  })()}
                  {(hasFeature('rog-sneak-attack') || /游荡者|rogue/i.test(character.className)) &&
                    !sneakAttackUsedThisTurn &&
                    !pendingHitAttack.riderLabel?.includes('偷袭') && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '偷袭',
                            extraDice: `${sneakDiceCount}d6`,
                          })
                        }
                        title="手动附加本回合 1 次游荡者偷袭骰（满足 5e 灵巧/远程 + 优势或 5 尺盟友时会自动附加）"
                        className="rounded-lg border border-purple-400/60 bg-purple-500/15 px-2 py-1 text-[11px] font-bold text-purple-200 hover:bg-purple-500/30"
                      >
                        🗡️ +偷袭 ({sneakDiceCount}d6)
                      </button>
                    )}
                  {pendingHitAttack.riderLabel?.includes('偷袭') && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextLabels = (pendingHitAttack.riderLabel || '')
                          .split('+')
                          .filter((l) => l !== '偷袭');
                        const nextDice = (pendingHitAttack.riderExtraDice || '')
                          .split('+')
                          .filter((d) => d !== `${sneakDiceCount}d6`);
                        setPendingHitAttack({
                          ...pendingHitAttack,
                          riderLabel: nextLabels.length > 0 ? nextLabels.join('+') : undefined,
                          riderExtraDice: nextDice.length > 0 ? nextDice.join('+') : undefined,
                        });
                        pushToast('已暂缓本次偷袭，保留至本回合下一次命中', 'info');
                      }}
                      title="取消本次自动附加的偷袭骰，保留给本回合下一次攻击"
                      className="rounded-lg border border-purple-400/50 bg-purple-950/60 px-2 py-1 text-[11px] font-bold text-purple-200 hover:bg-purple-900/70"
                    >
                      🗡️ 偷袭已就绪 ({sneakDiceCount}d6) ×
                    </button>
                  )}
                  {/* 5e PHB p.73: Strictly 1 Battle Master Maneuver per attack! */}
                  {pendingHitAttack.maneuverUsed && (
                    <span className="rounded-lg border border-gold-500/40 bg-obsidian-900 px-2 py-1 text-[10px] font-bold text-gold-300">
                      ⚔️ 本击已用战技：{pendingHitAttack.maneuverName || '战技'}
                    </span>
                  )}
                  {!pendingHitAttack.maneuverUsed &&
                    hasFeature('bm-trip-attack') &&
                    hasSupDie && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '摔绊攻击',
                            extraDice: `1d${supDie}`,
                            spendSupDie: true,
                            isManeuver: true,
                            saveAbility: 'str',
                            saveDc: maneuverDc,
                            failCondition: '倒地',
                          })
                        }
                        className="rounded-lg border border-gold-400/60 bg-gold-500/15 px-2 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
                      >
                        ⚔️ +摔绊 (+1d{supDie}/倒地)
                      </button>
                    )}
                  {!pendingHitAttack.maneuverUsed &&
                    hasFeature('bm-disarming-attack') &&
                    hasSupDie && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '缴械攻击',
                            extraDice: `1d${supDie}`,
                            spendSupDie: true,
                            isManeuver: true,
                            saveAbility: 'str',
                            saveDc: maneuverDc,
                          })
                        }
                        className="rounded-lg border border-gold-400/60 bg-gold-500/15 px-2 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
                      >
                        ⚔️ +缴械 (+1d{supDie})
                      </button>
                    )}
                  {!pendingHitAttack.maneuverUsed &&
                    hasFeature('bm-menacing-attack') &&
                    hasSupDie && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '威慑攻击',
                            extraDice: `1d${supDie}`,
                            spendSupDie: true,
                            isManeuver: true,
                            saveAbility: 'wis',
                            saveDc: maneuverDc,
                            failCondition: '恐慌',
                          })
                        }
                        className="rounded-lg border border-gold-400/60 bg-gold-500/15 px-2 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
                      >
                        ⚔️ +威慑 (+1d{supDie}/恐慌)
                      </button>
                    )}
                  {!pendingHitAttack.maneuverUsed &&
                    hasFeature('bm-pushing-attack') &&
                    hasSupDie && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '推击攻击',
                            extraDice: `1d${supDie}`,
                            spendSupDie: true,
                            isManeuver: true,
                            saveAbility: 'str',
                            saveDc: maneuverDc,
                            forcedMoveFt: 15,
                          })
                        }
                        className="rounded-lg border border-gold-400/60 bg-gold-500/15 px-2 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
                      >
                        💨 +推击 (+1d{supDie}/击退15尺)
                      </button>
                    )}
                  {hasFeature('monk-stunning-strike') &&
                    pendingHitAttack.isMelee &&
                    hasKi &&
                    !pendingHitAttack.riderLabel?.includes('震慑拳') && (
                      <button
                        type="button"
                        onClick={() =>
                          attachHitRider({
                            label: '震慑拳',
                            spendKi: true,
                            saveAbility: 'con',
                            saveDc: monkKiDc,
                            failCondition: '眩晕',
                          })
                        }
                        className="rounded-lg border border-sky-400/60 bg-sky-500/15 px-2 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30"
                      >
                        ⚡ +震慑拳 (1气 · DC{monkKiDc}眩晕)
                      </button>
                    )}
                  {hasFeature('rng-colossus-slayer') &&
                    !useVttStore.getState().colossusSlayerUsedThisTurn &&
                    !pendingHitAttack.riderLabel?.includes('巨像杀手') &&
                    (() => {
                      const tCmb = pendingHitAttack.targetId
                        ? combat.combatants.find((c) => c.id === pendingHitAttack.targetId)
                        : undefined;
                      // PHB p.93 Colossus Slayer: target must be below its HP max (or injured/bloodied/critical if PL cannot see exact HP)
                      const targetInjured = !tCmb
                        ? true
                        : tCmb.hp !== undefined && tCmb.maxHp !== undefined
                          ? tCmb.hp < tCmb.maxHp
                          : tCmb.healthTier !== 'healthy';
                      if (!targetInjured) return null;
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            useVttStore.getState().setColossusSlayerUsedThisTurn(true);
                            attachHitRider({
                              label: '巨像杀手',
                              extraDice: '1d8',
                            });
                          }}
                          className="rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          🏹 +巨像杀手 (+1d8·1/回合)
                        </button>
                      );
                    })()}
                </>
              )}

            {/* Step 2 Damage Roll Button (ONLY unlocked on HIT!) */}
            {pendingHitAttack.outcome !== 'miss' && (
              <button
                type="button"
                onClick={handleRollConfirmedAttackDamage}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-600 to-crimson-500 px-3 py-1 font-mono text-xs font-extrabold text-white shadow hover:brightness-110"
              >
                <Dices className="h-3.5 w-3.5" />
                {pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit ? '掷重击伤害 ' : '掷伤害扣血 '}
                (
                {pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit
                  ? doubleDamageDiceExpression(pendingHitAttack.damageExpr)
                  : pendingHitAttack.damageExpr}
                {pendingHitAttack.riderExtraDice
                  ? `+${
                      pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit
                        ? doubleDamageDiceExpression(pendingHitAttack.riderExtraDice)
                        : pendingHitAttack.riderExtraDice
                    }`
                  : ''}
                {pendingHitAttack.typedRiders?.length
                  ? pendingHitAttack.typedRiders
                      .map(
                        (tr) =>
                          ` + ${
                            pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit
                              ? doubleDamageDiceExpression(tr.diceExpr)
                              : tr.diceExpr
                          }${tr.damageType}`
                      )
                      .join('')
                  : ''}
                {pendingHitAttack.bonusDamageExpr
                  ? ` + ${
                      pendingHitAttack.isCrit || pendingHitAttack.isAutoCrit
                        ? doubleDamageDiceExpression(pendingHitAttack.bonusDamageExpr)
                        : pendingHitAttack.bonusDamageExpr
                    }${pendingHitAttack.bonusDamageType || ''}`
                  : ''}
                )
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPendingShieldAlert(null);
                setPendingHitAttack(null);
              }}
              title="关闭本次攻击结算条"
              className="rounded p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. SAVE-FIRST / MULTI-TARGET (AoE) RESOLUTION STRIP */}
      {activeSaveBatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-500/60 bg-purple-950/35 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <Flame className="h-4 w-4 text-purple-300" />
            <span className="font-bold text-purple-100">
              【{activeSaveBatch.effectName}】豁免结果（DC {activeSaveBatch.saveDc}）
            </span>
            <div className="flex flex-wrap gap-1.5">
              {activeSaveBatch.targets.map((t) => {
                const cmb = combat.combatants.find((c) => c.id === t.combatantId);
                const canLegendary =
                  role === 'DM' &&
                  t.status === 'failed' &&
                  !activeSaveBatch.resolved &&
                  Boolean(cmb?.legendaryResistances && cmb.legendaryResistances.current > 0);
                return (
                  <span key={t.combatantId} className="inline-flex items-center gap-1">
                    <span
                      title={t.autoFailReason}
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                        t.status === 'pending'
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 animate-pulse'
                          : t.status === 'failed'
                            ? 'border-rose-400/60 bg-crimson-900/60 text-rose-200'
                            : 'border-emerald-400/50 bg-emerald-950/50 text-emerald-200'
                      }`}
                    >
                      {t.status === 'pending'
                        ? `⏳ ${t.name} 等待豁免…`
                        : t.status === 'failed'
                          ? `❌ ${t.name} 失败(${t.rollTotal ?? '自动'})`
                          : t.legendaryUsed
                            ? `👑 ${t.name} 传奇抗性改判通过`
                            : `✅ ${t.name} 通过(${t.rollTotal ?? '-'})`}
                      {t.magicResistanceAdv && (
                        <span className="ml-1 text-[9px] text-sky-300">[魔抗优]</span>
                      )}
                    </span>
                    {canLegendary && cmb?.legendaryResistances && (
                      <button
                        type="button"
                        onClick={() =>
                          socket.emit(
                            'combat:use-legendary-resistance',
                            { batchId: activeSaveBatch.id, combatantId: t.combatantId },
                            (res: { ok: boolean; error?: string; remaining?: number }) => {
                              if (res?.ok) {
                                pushToast(
                                  `👑 【${t.name}】消耗传奇抗性改判通过（剩余 ${res.remaining} 次）！`,
                                  'gold'
                                );
                              } else if (res?.error) {
                                pushToast(res.error, 'error');
                              }
                            }
                          )
                        }
                        className="rounded-md border border-gold-400 bg-gold-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-gold-200 hover:bg-gold-500/40"
                      >
                        👑 传奇抗性 ({cmb.legendaryResistances.current}/{cmb.legendaryResistances.max}) 改判通过
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {(() => {
              const hasPending = activeSaveBatch.targets.some((t) => t.status === 'pending');
              const anyWillTakeDmg =
                Boolean(activeSaveBatch.damageExpr) &&
                activeSaveBatch.targets.some(
                  (t) =>
                    t.status === 'failed' ||
                    (t.status === 'passed' && activeSaveBatch.saveHalfOnSuccess)
                );

              if (activeSaveBatch.resolved || (!hasPending && !anyWillTakeDmg)) {
                return (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-obsidian-900 px-2 py-1 text-[11px] font-semibold text-slate-300">
                    <ShieldAlert className="h-3.5 w-3.5 text-emerald-400" />
                    {activeSaveBatch.damageExpr ? '全员豁免通过，未造成伤害' : '豁免与状态已结算完毕'}
                  </span>
                );
              }

              if (hasPending) {
                return (
                  <span className="text-[11px] text-amber-300">
                    等待目标玩家点击豁免弹窗…
                  </span>
                );
              }

              return (
                <button
                  type="button"
                  onClick={handleRollSaveBatchDamage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-rose-600 px-3 py-1 font-mono text-xs font-extrabold text-white shadow hover:brightness-110"
                >
                  <Dices className="h-3.5 w-3.5" />
                  掷一次伤害结算全员 ({activeSaveBatch.damageExpr}
                  {activeSaveBatch.saveHalfOnSuccess ? ' · 成功半伤' : ''})
                </button>
              );
            })()}
            <button
              type="button"
              onClick={() => setActiveSaveBatch(null)}
              className="rounded p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
