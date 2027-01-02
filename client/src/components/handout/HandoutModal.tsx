import React from 'react';
import { AlertTriangle, BellRing, Dices, ScrollText, X } from 'lucide-react';
import {
  calcAbilityMod,
  calcProficiencyBonus,
  calcTokenDistanceFt,
  computeBlessBaneRollModifier5e,
  computeCoverBonus5e,
  computeEquipmentDerivedStats5e,
  evaluateArmorProficiencyPenalty5e,
  evaluateCustomBuffModifiers5e,
  evaluateRacialSaveAdvantage5e,
  findTokenForCombatant,
  formatSigned,
  getCharacterFeatsAndInvocations5e,
  getCharacterSaveBonus5e,
  getCharacterSkillBonus5e,
  hasBarbarianDangerSense5e,
  hasJackOfAllTrades5e,
  hasReliableTalent5e,
  INCAPACITATING_CONDITIONS,
  SKILL_LIST,
  type AdvantageMode,
  type CheckRequestPayload,
} from '@dnd-vtt/shared';
import { useVttStore } from '../../stores/useVttStore';
import { getSocket } from '../../stores/socket';
import { RichTooltip } from '../common/RichTooltip';
import { RequestCheckModal } from '../dm/RequestCheckModal';

export const HandoutAndOverlays: React.FC = () => {
  const {
    role,
    activeHandout,
    setActiveHandout,
    handoutHistoryOpen,
    setHandoutHistoryOpen,
    publishedHandouts,
    concentrationPrompt,
    setConcentrationPrompt,
    pendingCheckRequests,
    dismissCheckRequest,
    neutralProvocations,
    dismissNeutralProvocation,
    trapPrompts,
    dismissTrapPrompt,
    turnBannerText,
    setTurnBannerText,
    character,
    clientId,
    combat,
    battleMap,
    updateCharacter,
    rollDice,
    triggerClassResource,
    toasts,
    dismissToast,
    pushToast,
  } = useVttStore();

  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);

  const handleRollConcentration = () => {
    if (!concentrationPrompt) return;
    const bonus = getCharacterSaveBonus5e(character, 'con').bonus;
    const bb = computeBlessBaneRollModifier5e(character.conditions);
    const buff = evaluateCustomBuffModifiers5e(character.customBuffs);
    const feats = getCharacterFeatsAndInvocations5e(character);
    const hasAdv = feats.warCaster || buff.saveAdvantage === 'advantage';
    const hasDis = (character.exhaustion || 0) >= 3 || buff.saveAdvantage === 'disadvantage';
    const advMode: AdvantageMode = hasAdv && !hasDis ? 'advantage' : hasDis && !hasAdv ? 'disadvantage' : 'normal';
    const notes = [
      feats.warCaster ? '战地施法者优势' : '',
      bb.label || '',
      ...buff.saveLabels,
      (character.exhaustion || 0) >= 3 ? '力竭3+劣势' : '',
    ].filter(Boolean);

    rollDice({
      expression: `1d20${formatSigned(bonus)}${bb.exprSuffix}${buff.saveExprSuffix}`,
      label: `专注体质豁免 (DC ${concentrationPrompt.dc})${notes.length ? ` · ${notes.join(' / ')}` : ''}`,
      advantage: advMode,
      senderOverride: character.name,
      meta: {
        dcTarget: concentrationPrompt.dc,
        targetClientId: clientId,
        isConcentrationSave: true,
        saveAbility: 'con',
      },
    });
    setConcentrationPrompt(null);
  };

  const computeCheckRequestBonus = (
    req: CheckRequestPayload,
    overrideSkill?: 'athletics' | 'acrobatics'
  ): {
    bonus: number;
    detail: string;
    autoAdv?: AdvantageMode;
    racialAdvReason?: string;
    autoFailReason?: string;
    reliableMinRoll?: number;
  } => {
    const conds = new Set(character.conditions || []);
    const myPcCmb =
      combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === clientId) ||
      combat.combatants.find((c) => c.type === 'pc' && c.name === character.name);
    const effSkill = overrideSkill || req.skillKey;
    if ((req.checkKind === 'skill' || overrideSkill) && effSkill) {
      const sk = SKILL_LIST.find((s) => s.key === effSkill);
      const abKey = sk?.ability || 'wis';
      const abMod = calcAbilityMod(character.abilities[abKey]);
      const prof = character.skills[effSkill] || 0;
      const { bonus } = getCharacterSkillBonus5e(character, effSkill);
      const joat = prof === 0 && hasJackOfAllTrades5e(character) ? Math.floor(pb / 2) : 0;
      const profText =
        prof === 2
          ? `专精 ${formatSigned(2 * pb)}`
          : prof === 1
            ? `熟练 ${formatSigned(pb)}`
            : joat > 0
              ? `万事通 +${joat}`
              : '未熟练 +0';
      const eqDerived = computeEquipmentDerivedStats5e(character);
      const hasCloak = (character.inventory || []).some(
        (i) => i.equipped && (!i.requiresAttunement || i.attuned) && /精灵斗篷/.test(i.name)
      );
      const hasAdv =
        (abKey === 'str' && conds.has('狂暴')) ||
        (effSkill === 'stealth' && hasCloak) ||
        Boolean(myPcCmb?.helpedCheckBy);
      const armorPen = evaluateArmorProficiencyPenalty5e(character);
      const hasDis =
        (effSkill === 'stealth' && eqDerived.stealthDisadvantage) ||
        ((abKey === 'str' || abKey === 'dex') && armorPen.strDexDisadvantage) ||
        conds.has('中毒') ||
        conds.has('恐慌') ||
        (character.exhaustion || 0) >= 1;
      const autoAdv: AdvantageMode | undefined =
        hasAdv && !hasDis ? 'advantage' : hasDis && !hasAdv ? 'disadvantage' : undefined;
      const reliableMinRoll = prof >= 1 && hasReliableTalent5e(character) ? 10 : undefined;
      return {
        bonus,
        detail: `${sk?.label || ''}：属性 ${formatSigned(abMod)} · ${profText}${reliableMinRoll ? ' · 可靠才能(≥10)' : ''}${autoAdv === 'disadvantage' ? ' · 劣势' : autoAdv === 'advantage' ? ' · 优势' : ''}`,
        autoAdv,
        reliableMinRoll,
      };
    }
    const abKey = req.abilityKey || 'dex';
    const abMod = calcAbilityMod(character.abilities[abKey]);
    if (req.checkKind === 'save') {
      const prof = character.savingThrows[abKey] || 0;
      const { bonus: baseBonus, auraBonus: ownAura, eqSaveBonus } = getCharacterSaveBonus5e(character, abKey);
      // V25: Check nearby conscious Paladin Aura of Protection within 10ft/30ft!
      let nearbyPalAura = 0;
      const myTok = myPcCmb && battleMap ? findTokenForCombatant(myPcCmb, battleMap.tokens) : undefined;
      for (const c of combat.combatants) {
        if (!c.paladinAura || c.paladinAura.saveBonus <= 0 || c.type === 'monster') continue;
        if ((c.hp ?? 0) <= 0 || c.banished) continue;
        if (c.conditions.some((cond) => INCAPACITATING_CONDITIONS.includes(cond))) continue;
        if (myPcCmb && c.id === myPcCmb.id) {
          nearbyPalAura = Math.max(nearbyPalAura, c.paladinAura.saveBonus);
          continue;
        }
        if (myTok && battleMap) {
          const pTok = findTokenForCombatant(c, battleMap.tokens);
          if (pTok && calcTokenDistanceFt(pTok, myTok, battleMap.gridSize) <= c.paladinAura.radiusFt) {
            nearbyPalAura = Math.max(nearbyPalAura, c.paladinAura.saveBonus);
          }
        }
      }
      const extraAuraBonus = Math.max(0, nearbyPalAura - ownAura);
      const totalAura = ownAura + extraAuraBonus;
      const ignoresCover = /圣火术|无视掩体|sacred flame/i.test(`${req.label} ${req.reason || ''}`);
      const coverBonus =
        abKey === 'dex' && !ignoresCover
          ? computeCoverBonus5e(myPcCmb?.cover)
          : 0;
      const slowDexPenalty = abKey === 'dex' && myPcCmb?.slowedActive ? -2 : 0;
      // V25: Shield Master adds equipped Shield AC bonus to single-target DEX saves!
      const feats = getCharacterFeatsAndInvocations5e(character);
      const eqShield = (character.inventory || []).find((i) => i.equipped && i.kind === 'shield');
      const shieldMasterBonus =
        abKey === 'dex' && feats.shieldMaster && eqShield && !req.saveBatchId
          ? eqShield.acBonus || 2
          : 0;
      const bonus = baseBonus + extraAuraBonus + coverBonus + slowDexPenalty + shieldMasterBonus;
      const profText = prof === 2 ? '专精' : prof === 1 ? '熟练' : '未熟练';
      let autoFailReason: string | undefined;
      if (
        (abKey === 'str' || abKey === 'dex') &&
        (conds.has('麻痹') || conds.has('昏迷') || conds.has('眩晕') || conds.has('石化'))
      ) {
        autoFailReason = '当前陷入麻痹/昏迷/眩晕/石化，力量与敏捷豁免自动失败！';
      }
      const racialAdv = evaluateRacialSaveAdvantage5e(
        character.race,
        abKey,
        `${req.label} ${req.reason || ''}`
      );
      const armorPen = evaluateArmorProficiencyPenalty5e(character);
      const hasDangerSense = abKey === 'dex' && hasBarbarianDangerSense5e(character);
      const hasAdv =
        (abKey === 'dex' && (conds.has('回避') || hasDangerSense)) ||
        (abKey === 'str' && conds.has('狂暴')) ||
        racialAdv.advantage;
      const hasDis =
        (abKey === 'dex' && conds.has('束缚')) ||
        ((abKey === 'str' || abKey === 'dex') && armorPen.strDexDisadvantage) ||
        (character.exhaustion || 0) >= 3;
      const autoAdv: AdvantageMode | undefined =
        hasAdv && !hasDis ? 'advantage' : hasDis && !hasAdv ? 'disadvantage' : undefined;
      return {
        bonus,
        detail: `属性 ${formatSigned(abMod)} · ${profText} ${formatSigned(prof * pb)}${totalAura > 0 ? ` · 守护灵光 +${totalAura}` : ''}${eqSaveBonus > 0 ? ` · 装备 +${eqSaveBonus}` : ''}${coverBonus > 0 ? ` · 掩体 +${coverBonus}` : ''}${shieldMasterBonus > 0 ? ` · 盾牌大师 +${shieldMasterBonus}` : ''}${slowDexPenalty < 0 ? ' · 缓慢 -2' : ''}`,
        autoAdv,
        racialAdvReason: racialAdv.advantage
          ? racialAdv.reason
          : hasDangerSense
            ? '🔥 野蛮人 2 级【危险感知】：敏捷豁免优势'
            : undefined,
        autoFailReason,
      };
    }
    return { bonus: abMod, detail: `属性调整值 ${formatSigned(abMod)}` };
  };

  const handleAcceptCheckRequest = async (
    req: CheckRequestPayload,
    adv: AdvantageMode,
    overrideSkill?: 'athletics' | 'acrobatics'
  ) => {
    const { bonus, reliableMinRoll } = computeCheckRequestBonus(req, overrideSkill);
    const bb =
      req.checkKind === 'save'
        ? computeBlessBaneRollModifier5e(character.conditions)
        : { exprSuffix: '' as const };
    const cb = evaluateCustomBuffModifiers5e(character.customBuffs);
    const customSuffix = req.checkKind === 'save' ? cb.saveExprSuffix : cb.checkExprSuffix;
    const customLabels = req.checkKind === 'save' ? cb.saveLabels : cb.checkLabels;
    const effectiveAdv: AdvantageMode =
      adv !== 'normal' ? adv : req.checkKind === 'save' && cb.saveAdvantage ? cb.saveAdvantage : 'normal';
    const extraTags = [bb.label || '', ...customLabels].filter(Boolean);
    const skillPrefix =
      overrideSkill === 'acrobatics'
        ? '体操对抗 · '
        : overrideSkill === 'athletics'
          ? '运动对抗 · '
          : '';
    await rollDice({
      expression: `1d20${formatSigned(bonus)}${bb.exprSuffix}${customSuffix}`,
      label: `${req.reason ? `${skillPrefix}${req.label}（${req.reason}）` : `${skillPrefix}${req.label}`}${extraTags.length ? ` · ${extraTags.join(' / ')}` : ''}`,
      advantage: effectiveAdv,
      senderOverride: character.name,
      meta: {
        dcTarget: req.dc,
        hideDc: req.hideDc,
        targetClientId: clientId,
        targetCombatantId: req.combatantId,
        checkRequestId: req.id,
        saveBatchId: req.saveBatchId,
        saveAbility: req.checkKind === 'save' ? req.abilityKey : undefined,
        pendingDamage: req.pendingDamage,
        damageType: req.damageType,
        saveHalfOnSuccess: req.saveHalfOnSuccess,
        onFailCondition: req.onFailCondition,
        onSuccessRemoveCondition: req.onSuccessRemoveCondition,
        reliableMinRoll,
        isBlindRoll: req.isBlindRoll,
        groupCheckId: req.groupCheckId,
      },
    });
    dismissCheckRequest(req.id);
  };

  return (
    <>
      {/* Turn Start Banner */}
      {turnBannerText && (
        <div
          onClick={() => setTurnBannerText(null)}
          className="animate-turn-banner fixed left-1/2 top-4 z-40 cursor-pointer rounded-2xl border-2 border-gold-400 bg-obsidian-950/95 px-6 py-2.5 font-fantasy text-base font-extrabold text-gold-300 shadow-gold backdrop-blur-sm"
        >
          {turnBannerText}
        </div>
      )}

      {/* DM Requested Check Auto-Calculated Prompt(s) for PL */}
      {pendingCheckRequests.length > 0 && (
        <div className="fixed left-1/2 top-4 z-50 flex w-full max-w-md -translate-x-1/2 flex-col gap-2.5 px-4">
          {pendingCheckRequests.map((req) => {
            const calc = computeCheckRequestBonus(req);
            const { bonus, detail, autoAdv, racialAdvReason, autoFailReason } = calc;
            const expr = `1d20${formatSigned(bonus)}`;
            const isContested = Boolean(req.contestedSkillOptions && req.contestedSkillOptions.length > 0);
            const acrCalc = isContested ? computeCheckRequestBonus(req, 'acrobatics') : null;
            const indomitableRes =
              req.checkKind === 'save'
                ? (character.resources || []).find(
                    (r) => r.name.includes('不屈') && r.current > 0
                  )
                : undefined;
            return (
              <div
                key={req.id}
                className={`animate-banner-drop rounded-2xl border-2 bg-obsidian-900/95 p-4 shadow-2xl ${
                  req.isBlindRoll
                    ? 'border-purple-400'
                    : req.groupCheckId
                      ? 'border-emerald-400'
                      : 'border-gold-400'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-gold-300">
                    <BellRing className="h-5 w-5 shrink-0 animate-bounce" />
                    <span className="font-bold text-sm">
                      {req.saveBatchId ? '豁免检定：' : 'DM 请求检定：'}
                      {req.label}
                    </span>
                    {req.isBlindRoll && (
                      <span className="rounded-md border border-purple-400/60 bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                        🙈 暗骰检定（结果仅 DM 可见）
                      </span>
                    )}
                    {req.groupCheckId && (
                      <span className="rounded-md border border-emerald-400/60 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                        👥 群体检定
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissCheckRequest(req.id)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {req.reason && (
                  <p className="mt-1.5 text-xs text-slate-200">{req.reason}</p>
                )}

                {autoFailReason && (
                  <div className="mt-2 rounded-lg border border-rose-500/50 bg-crimson-950/50 px-2.5 py-1.5 text-[11px] font-bold text-rose-200">
                    ⚠️ {autoFailReason}
                  </div>
                )}

                {racialAdvReason && (
                  <div className="mt-2 rounded-lg border border-gold-500/45 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-200">
                    🧬 种族特质自动生效：{racialAdvReason}
                  </div>
                )}

                {autoAdv && !racialAdvReason && (
                  <div className="mt-2 rounded-lg border border-sky-500/40 bg-sky-950/40 px-2.5 py-1 text-[11px] font-semibold text-sky-200">
                    ✨ 状态影响：{req.checkKind === 'save' ? '本次豁免' : '本次检定'}具有【
                    {autoAdv === 'advantage' ? '优势' : '劣势'}】
                  </div>
                )}

                <div className="mt-2.5 flex items-center justify-between rounded-xl border border-gold-500/30 bg-obsidian-950 px-3 py-2 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      【{character.name}】检定加值
                    </div>
                    <div className="text-[11px] text-sky-300">{detail}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-base font-extrabold text-gold-300">{expr}</div>
                    {req.dc !== undefined && (
                      <div className="text-[10px] text-amber-300">
                        {req.hideDc ? 'DC 暗置' : `难度 DC ${req.dc}`}
                      </div>
                    )}
                  </div>
                </div>

                {(req.onFailCondition || req.onSuccessRemoveCondition) && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                    {req.onFailCondition && (
                      <span className="rounded bg-crimson-900/60 px-2 py-0.5 text-rose-200">
                        失败自动挂载：【{req.onFailCondition}】
                      </span>
                    )}
                    {req.onSuccessRemoveCondition && (
                      <span className="rounded bg-emerald-900/60 px-2 py-0.5 text-emerald-200">
                        成功自动解除：【{req.onSuccessRemoveCondition}】
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                  {isContested && acrCalc ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAcceptCheckRequest(req, autoAdv || 'normal', 'athletics')}
                        className="inline-flex items-center gap-1 rounded-lg bg-gold-400 px-3 py-1.5 text-xs font-extrabold text-obsidian-950 hover:bg-gold-300"
                      >
                        <Dices className="h-3.5 w-3.5" />
                        用运动对抗 (1d20{formatSigned(bonus)})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAcceptCheckRequest(req, 'normal', 'acrobatics')}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400 bg-sky-500/20 px-3 py-1.5 text-xs font-extrabold text-sky-100 hover:bg-sky-500/35"
                      >
                        <Dices className="h-3.5 w-3.5" />
                        用体操对抗 (1d20{formatSigned(acrCalc.bonus)})
                      </button>
                    </>
                  ) : (
                    <>
                      {indomitableRes && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCharacter((prev) => ({
                              ...prev,
                              resources: prev.resources.map((r) =>
                                r.id === indomitableRes.id
                                  ? { ...r, current: Math.max(0, r.current - 1) }
                                  : r
                              ),
                            }));
                            handleAcceptCheckRequest(req, autoAdv || 'normal');
                          }}
                          className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                          title="消耗 1 次战士【不屈】带完整豁免加值重掷本次豁免"
                        >
                          🔥 不屈重掷 ({indomitableRes.current})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAcceptCheckRequest(req, 'disadvantage')}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                      >
                        劣势掷骰
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAcceptCheckRequest(req, 'advantage')}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                      >
                        优势掷骰
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAcceptCheckRequest(req, autoAdv || 'normal')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold ${
                          req.isBlindRoll
                            ? 'bg-purple-500 text-white hover:bg-purple-400'
                            : 'bg-gold-400 text-obsidian-950 hover:bg-gold-300'
                        }`}
                      >
                        <Dices className="h-4 w-4" />
                        {req.isBlindRoll ? '🙈 秘密掷骰' : '一键掷骰'} ({expr}
                        {autoAdv === 'advantage' ? '·优势' : autoAdv === 'disadvantage' ? '·劣势' : ''})
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DM Request Check Modal */}
      <RequestCheckModal />

      {/* Concentration Check Floating Alert */}
      {concentrationPrompt && (
        <div className="fixed left-1/2 top-4 z-50 w-full max-w-md -translate-x-1/2 px-4">
          <div className="animate-banner-drop rounded-2xl border-2 border-amber-400 bg-obsidian-900/95 p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <span className="font-bold text-sm">专注维持检定提醒</span>
              </div>
              <button
                type="button"
                onClick={() => setConcentrationPrompt(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-200">
              <strong className="text-gold-300">{concentrationPrompt.characterName}</strong> 受到{' '}
              <strong className="text-rose-400">{concentrationPrompt.damage}</strong> 点伤害！必须进行
              <strong>体质豁免检定</strong>以维持法术专注：
            </p>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-obsidian-950 px-3 py-2 border border-amber-500/30">
              <span className="text-xs text-slate-400">
                计算公式：max(10, ⌊{concentrationPrompt.damage} / 2⌋)
              </span>
              <span className="font-mono text-lg font-extrabold text-amber-300">
                DC {concentrationPrompt.dc}
              </span>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConcentrationPrompt(null)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200"
              >
                稍后处理
              </button>
              <button
                type="button"
                onClick={handleRollConcentration}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-amber-300"
              >
                <Dices className="h-4 w-4" />
                立即掷体质豁免
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Handout Popup Modal */}
      {activeHandout && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onClick={() => setActiveHandout(null)}
        >
          <div
            className="parchment-card relative w-full max-w-lg rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveHandout(null)}
              className="absolute right-4 top-4 rounded-full p-1 text-amber-900/70 hover:bg-amber-900/10 hover:text-amber-950"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="mb-3 flex items-center gap-2 border-b border-amber-900/25 pb-2">
              <ScrollText className="h-5 w-5 text-amber-800" />
              <h3 className="font-fantasy text-xl font-bold text-amber-950">
                {activeHandout.title}
              </h3>
            </div>
            {activeHandout.imageUrl && (
              <img
                src={activeHandout.imageUrl}
                alt={activeHandout.title}
                className="mb-4 max-h-64 w-full rounded-lg border border-amber-900/30 object-contain bg-black/10"
              />
            )}
            <p className="whitespace-pre-wrap font-serif text-base leading-relaxed text-parchment-900">
              {activeHandout.content}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveHandout(null)}
                className="rounded-lg bg-amber-900 px-4 py-1.5 text-xs font-semibold text-parchment-100 hover:bg-amber-800"
              >
                收入行囊
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Handout History Drawer */}
      {handoutHistoryOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/60"
          onClick={() => setHandoutHistoryOpen(false)}
        >
          <div
            className="flex h-full w-96 flex-col border-l border-gold-500/30 bg-obsidian-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-obsidian-700 pb-2">
              <span className="flex items-center gap-2 font-fantasy text-sm font-bold text-gold-300">
                <ScrollText className="h-4 w-4" />
                已收到的线索（{publishedHandouts.length}）
              </span>
              <button
                type="button"
                onClick={() => setHandoutHistoryOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto">
              {publishedHandouts.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-500">DM 尚未推送线索卡片</div>
              )}
              {publishedHandouts.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setActiveHandout(h)}
                  className="parchment-card block w-full rounded-xl p-3 text-left transition hover:brightness-105"
                >
                  <div className="font-fantasy text-sm font-bold text-amber-950">{h.title}</div>
                  <RichTooltip title={h.title} content={h.content}>
                    <p className="mt-1 line-clamp-3 text-xs text-amber-950/80">{h.content}</p>
                  </RichTooltip>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* V27: DM Neutral Provocation & Hidden Trap Trigger Banners */}
      {role === 'DM' && (neutralProvocations.length > 0 || trapPrompts.length > 0) && (
        <div className="fixed left-1/2 top-14 z-50 flex w-full max-w-lg -translate-x-1/2 flex-col gap-2 px-4">
          {neutralProvocations.map((p) => (
            <div
              key={p.id}
              className="animate-banner-drop rounded-2xl border-2 border-amber-400 bg-obsidian-950/95 p-3.5 text-xs shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-amber-300">
                  ⚠️ 中立单位受袭：【{p.attackerName}】攻击了【{p.targetName}】
                  {p.factionGroup ? `（阵营：${p.factionGroup}）` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => dismissNeutralProvocation(p.id)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => dismissNeutralProvocation(p.id)}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1 text-slate-300 hover:text-white"
                >
                  暂保持中立
                </button>
                {p.factionGroup && (
                  <button
                    type="button"
                    onClick={() => {
                      getSocket().emit(
                        'combat:set-faction',
                        {
                          combatantId: p.targetCombatantId,
                          tokenId: p.targetTokenId,
                          faction: 'hostile',
                          factionGroup: p.factionGroup,
                          applyToGroup: true,
                          joinInitiative: true,
                        },
                        (res: { ok: boolean; affectedCount?: number }) => {
                          if (res?.ok) {
                            pushToast(`🔴 「${p.factionGroup}」全员（${res.affectedCount || 1}）已转为敌对并入战！`, 'gold');
                          }
                        }
                      );
                      dismissNeutralProvocation(p.id);
                    }}
                    className="rounded-lg border border-rose-400/70 bg-crimson-800/80 px-2.5 py-1 font-bold text-rose-100 hover:bg-crimson-700"
                  >
                    🔥 「{p.factionGroup}」全体翻脸
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    getSocket().emit(
                      'combat:set-faction',
                      {
                        combatantId: p.targetCombatantId,
                        tokenId: p.targetTokenId,
                        faction: 'hostile',
                        joinInitiative: true,
                      },
                      (res: { ok: boolean }) => {
                        if (res?.ok) {
                          pushToast(`⚔️ 【${p.targetName}】已转为敌对并加入先攻！`, 'gold');
                        }
                      }
                    );
                    dismissNeutralProvocation(p.id);
                  }}
                  className="rounded-lg bg-crimson-600 px-3 py-1 font-extrabold text-white hover:bg-crimson-500"
                >
                  ⚔️ 转为敌对并入战
                </button>
              </div>
            </div>
          ))}

          {trapPrompts.map((tp) => (
            <div
              key={tp.id}
              className="animate-banner-drop rounded-2xl border-2 border-rose-400 bg-obsidian-950/95 p-3.5 text-xs shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-rose-300">
                    💣 踩中陷阱：【{tp.victimName}】踏入【{tp.trapName}】区域！
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300">
                    被动察觉 <strong className="font-mono text-gold-300">{tp.passivePerception}</strong> vs 察觉 DC{' '}
                    <strong className="font-mono text-amber-300">{tp.detectDc}</strong> →{' '}
                    {tp.passiveDetected ? (
                      <span className="font-bold text-emerald-300">✅ 被动已察觉异常</span>
                    ) : (
                      <span className="font-bold text-rose-300">❌ 未能察觉</span>
                    )}
                    {tp.damageExpr ? ` · 伤害 ${tp.damageExpr} ${tp.damageType || '穿刺'}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissTrapPrompt(tp.id)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => dismissTrapPrompt(tp.id)}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1 text-slate-300 hover:text-white"
                >
                  忽略
                </button>
                <button
                  type="button"
                  onClick={() => {
                    getSocket().emit('map:trigger-trap', { trapId: tp.trapId, revealOnly: true });
                    dismissTrapPrompt(tp.id);
                  }}
                  className="rounded-lg border border-sky-400/60 bg-sky-950/70 px-2.5 py-1 font-bold text-sky-200 hover:bg-sky-900/70"
                >
                  👁️ 仅显形陷阱
                </button>
                <button
                  type="button"
                  onClick={() => {
                    getSocket().emit('map:trigger-trap', {
                      trapId: tp.trapId,
                      victimCombatantIds: tp.victimCombatantId ? [tp.victimCombatantId] : undefined,
                    });
                    dismissTrapPrompt(tp.id);
                  }}
                  className="rounded-lg bg-crimson-600 px-3 py-1 font-extrabold text-white hover:bg-crimson-500"
                >
                  💥 立即触发陷阱结算
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`cursor-pointer rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-xl backdrop-blur ${
              t.tone === 'error'
                ? 'border-rose-500/60 bg-crimson-900/90 text-rose-100'
                : t.tone === 'gold'
                  ? 'border-gold-400/70 bg-obsidian-900/95 text-gold-300 shadow-gold'
                  : 'border-obsidian-700 bg-obsidian-850/95 text-slate-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </>
  );
};
