import React, { useState } from 'react';
import { Shield, Sparkles, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  calcAbilityMod,
  formatSigned,
  getSuperiorityDie,
  inferAttackRangeFt,
  resolveWeaponAttackProfile5e,
  type CharacterSpell,
  type InventoryItem,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const ReactionOverlayBanner: React.FC = () => {
  const {
    role,
    combat,
    character,
    reactionWindow,
    setReactionWindow,
    setAbsorbElementsCharge,
    setActiveStrikeQueue,
    setSelectedTargetId,
    updateCharacter,
    consumeInventoryItem,
    canAffordMyAction,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      combat: s.combat,
      character: s.character,
      reactionWindow: s.reactionWindow,
      setReactionWindow: s.setReactionWindow,
      setAbsorbElementsCharge: s.setAbsorbElementsCharge,
      setActiveStrikeQueue: s.setActiveStrikeQueue,
      setSelectedTargetId: s.setSelectedTargetId,
      updateCharacter: s.updateCharacter,
      consumeInventoryItem: s.consumeInventoryItem,
      canAffordMyAction: s.canAffordMyAction,
      pushToast: s.pushToast,
    }))
  );

  const [chosenCastLevels, setChosenCastLevels] = useState<Record<string, SpellLevel>>({});

  if (!reactionWindow) return null;

  const socket = getSocket();

  // ======================== DM MODE: Monster Reaction Shield / Parry ========================
  if (reactionWindow.targetRole === 'DM') {
    if (role !== 'DM') return null;
    const monster = combat.combatants.find((c) => c.id === reactionWindow.targetCombatantId);
    if (!monster || (monster.hp ?? 0) <= 0 || (monster.turnEconomy?.reactions ?? 1) <= 0) {
      return null;
    }
    const canShield = reactionWindow.eligibleSpells.includes('shield');
    const canParry = reactionWindow.eligibleSpells.includes('monster_parry');
    const willDeflectShield =
      reactionWindow.triggerKind === 'magic_missile' ||
      (reactionWindow.attackRollTotal !== undefined &&
        reactionWindow.targetAcBefore !== undefined &&
        reactionWindow.attackRollTotal < reactionWindow.targetAcBefore + 5);
    const willDeflectParry =
      reactionWindow.attackRollTotal !== undefined &&
      reactionWindow.targetAcBefore !== undefined &&
      reactionWindow.attackRollTotal < reactionWindow.targetAcBefore + 2;

    const handleMonsterReaction = (kind: 'shield' | 'monster_parry') => {
      socket.emit(
        'combat:resolve-reaction-spell',
        {
          spellKind: kind,
          casterCombatantId: monster.id,
          casterName: monster.name,
          castLevel: 1,
          attackerCombatantId: reactionWindow.attackerCombatantId,
          attackerName: reactionWindow.attackerName,
          attackRollTotal: reactionWindow.attackRollTotal,
          targetAcBefore: reactionWindow.targetAcBefore,
          damageType: reactionWindow.triggerKind === 'magic_missile' ? 'magic_missile' : undefined,
        },
        (res: { ok: boolean; deflected?: boolean; refundedHp?: number }) => {
          if (res?.ok) {
            const label = kind === 'monster_parry' ? '格挡/招架 (+2 AC)' : '护盾术 (+5 AC)';
            pushToast(
              res.deflected
                ? `🛡️ 【${monster.name}】发动${label} 成功挡下攻击${res.refundedHp ? `并退回 ${res.refundedHp} 伤害` : ''}！`
                : `🛡️ 【${monster.name}】已发动${label}！`,
              'gold'
            );
          }
        }
      );
      setReactionWindow(null);
    };

    return (
      <div className="animate-banner-drop fixed left-1/2 top-16 z-50 w-[min(92vw,720px)] -translate-x-1/2 rounded-2xl border-2 border-purple-400/80 bg-obsidian-950/95 px-4 py-3 shadow-2xl backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 text-purple-100">
            <Shield className="h-5 w-5 shrink-0 animate-pulse text-purple-300" />
            <div>
              <div className="font-extrabold text-gold-300">
                ⚡ 怪物反应时机 · 【{monster.name}】
              </div>
              <div className="text-[11px] text-slate-300">
                {reactionWindow.triggerKind === 'magic_missile'
                  ? `【${reactionWindow.attackerName}】正以【魔法飞弹】瞄准【${monster.name}】`
                  : `【${reactionWindow.attackerName}】命中了【${monster.name}】（命中 ${reactionWindow.attackRollTotal} vs AC ${reactionWindow.targetAcBefore}）`}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canShield && (
              <button
                type="button"
                onClick={() => handleMonsterReaction('shield')}
                className="rounded-lg bg-gradient-to-r from-purple-500 to-sky-400 px-3 py-1.5 font-extrabold text-obsidian-950 shadow hover:brightness-110"
              >
                🛡️ 怪物施放护盾术 [反应]{willDeflectShield ? ' · 可挡下！' : ''}
              </button>
            )}
            {canParry && (
              <button
                type="button"
                onClick={() => handleMonsterReaction('monster_parry')}
                className="rounded-lg bg-gradient-to-r from-amber-400 to-gold-400 px-3 py-1.5 font-extrabold text-obsidian-950 shadow hover:brightness-110"
              >
                ⚔️ 怪物格挡/招架 (+2 AC) [反应]{willDeflectParry ? ' · 可架开！' : ''}
              </button>
            )}
            <button
              type="button"
              onClick={() => setReactionWindow(null)}
              className="rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-300 hover:text-white"
            >
              放弃
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ======================== PL MODE: Reaction Spells, Scrolls & Class Reactions ========================
  if (role !== 'PL') return null;
  if (!canAffordMyAction('reaction')) return null;

  const myPcCombatant = combat.combatants.find(
    (c) => c.type === 'pc' && c.id === reactionWindow.targetCombatantId
  ) || combat.combatants.find((c) => c.type === 'pc' && c.name === character.name);

  const activeConditions = myPcCombatant ? myPcCombatant.conditions : character.conditions || [];
  const isRaging = activeConditions.includes('狂暴');
  const known = character.knownSpells || [];
  const acts = character.featureActions || [];
  const inv = character.inventory || [];
  const hasSupDice = (character.resources || []).some(
    (r) => r.name.includes('卓越骰') && r.current > 0
  );

  const getAvailableCastLevels = (minLevel: number): SpellLevel[] => {
    const lvls: SpellLevel[] = [];
    for (let l = Math.max(1, minLevel); l <= 9; l++) {
      const slot = character.spellSlots[l as SpellLevel];
      if (slot && slot.used < slot.max) lvls.push(l as SpellLevel);
    }
    if (
      character.pactSlots &&
      character.pactSlots.used < character.pactSlots.max &&
      character.pactSlots.level >= minLevel
    ) {
      const pl = character.pactSlots.level as SpellLevel;
      if (!lvls.includes(pl)) lvls.push(pl);
    }
    return lvls.sort((a, b) => a - b);
  };

  const spellMatches: Array<{
    kind: 'shield' | 'absorb_elements' | 'hellish_rebuke' | 'counterspell' | 'feather_fall';
    spell: CharacterSpell;
    availLevel: SpellLevel;
    availLevels: SpellLevel[];
  }> = [];
  let shieldScrollItem: InventoryItem | undefined;
  const classMatches: Array<
    | 'uncanny_dodge'
    | 'deflect_missiles'
    | 'bm_parry'
    | 'bm_riposte'
    | 'protection'
    | 'sentinel_strike'
    | 'shield_master_evade'
  > = [];

  for (const kind of reactionWindow.eligibleSpells) {
    if (
      kind === 'shield' ||
      kind === 'absorb_elements' ||
      kind === 'hellish_rebuke' ||
      kind === 'counterspell' ||
      kind === 'feather_fall'
    ) {
      if (isRaging) continue;
      const sp = known.find((s) =>
        kind === 'shield'
          ? s.id === 'sp-shield' || s.name.includes('护盾术')
          : kind === 'absorb_elements'
            ? s.id === 'sp-absorb-elements' || s.name.includes('吸收元素')
            : kind === 'hellish_rebuke'
              ? s.id === 'sp-hellish-rebuke' || s.name.includes('叱喝')
              : kind === 'feather_fall'
                ? s.id === 'sp-feather-fall' || s.name.includes('羽落术')
                : s.id === 'sp-counterspell' || s.name.includes('法术反制')
      );
      if (sp) {
        const lvls = getAvailableCastLevels(Math.max(1, sp.level));
        if (lvls.length > 0) {
          const picked = chosenCastLevels[kind];
          const defaultLvl =
            kind === 'counterspell' && reactionWindow.spellLevel
              ? lvls.find((l) => l >= reactionWindow.spellLevel!) || lvls[0]
              : lvls[0];
          const availLevel = picked && lvls.includes(picked) ? picked : defaultLvl;
          spellMatches.push({ kind, spell: sp, availLevel, availLevels: lvls });
        }
      }
      if (kind === 'shield') {
        shieldScrollItem = inv.find(
          (i) =>
            i.quantity > 0 &&
            (i.spellScroll?.spellId === 'sp-shield' || i.spellScroll?.spellName?.includes('护盾术'))
        );
      }
    } else if (kind === 'uncanny_dodge') {
      if (
        (character.className.includes('游荡者') && character.level >= 5) ||
        acts.some((a) => a.id === 'rogue-uncanny-dodge')
      ) {
        classMatches.push(kind);
      }
    } else if (kind === 'deflect_missiles') {
      if (
        (character.className.includes('武僧') && character.level >= 3) ||
        acts.some((a) => a.id === 'monk-deflect-missiles' || a.id === 'monk-deflect')
      ) {
        classMatches.push(kind);
      }
    } else if (kind === 'bm_parry') {
      if (hasSupDice && acts.some((a) => a.id === 'bm-parry')) {
        classMatches.push(kind);
      }
    } else if (kind === 'bm_riposte') {
      if (hasSupDice && acts.some((a) => a.id === 'bm-riposte')) {
        classMatches.push(kind);
      }
    } else if (kind === 'protection') {
      classMatches.push(kind);
    } else if (kind === 'sentinel_strike') {
      classMatches.push(kind);
    } else if (kind === 'shield_master_evade') {
      classMatches.push(kind);
    }
  }

  if (spellMatches.length === 0 && !shieldScrollItem && classMatches.length === 0) {
    return null;
  }

  const spellMod = character.spellcastingAbility
    ? calcAbilityMod(character.abilities[character.spellcastingAbility])
    : 0;
  const pb =
    character.proficiencyBonusOverride ?? Math.ceil(Math.max(1, character.level) / 4) + 1;
  const spellSaveDc = 8 + pb + spellMod;

  const triggerReactionSpell = (
    kind: 'shield' | 'absorb_elements' | 'hellish_rebuke' | 'counterspell' | 'feather_fall',
    castLvl: number,
    useScrollItem?: InventoryItem
  ) => {
    if (useScrollItem) {
      consumeInventoryItem(useScrollItem.id);
      if (kind === 'shield') {
        updateCharacter((prev) => ({
          ...prev,
          tempAcBonus: Math.max(prev.tempAcBonus || 0, 5),
        }));
      }
    } else {
      const regularSlot = character.spellSlots[castLvl as SpellLevel];
      if (regularSlot && regularSlot.used < regularSlot.max) {
        updateCharacter((prev) => ({
          ...prev,
          ...(kind === 'shield' ? { tempAcBonus: Math.max(prev.tempAcBonus || 0, 5) } : {}),
          spellSlots: {
            ...prev.spellSlots,
            [castLvl]: {
              ...prev.spellSlots[castLvl as SpellLevel],
              used: prev.spellSlots[castLvl as SpellLevel].used + 1,
            },
          },
        }));
      } else {
        updateCharacter((prev) => ({
          ...prev,
          ...(kind === 'shield' ? { tempAcBonus: Math.max(prev.tempAcBonus || 0, 5) } : {}),
          pactSlots: { ...prev.pactSlots, used: prev.pactSlots.used + 1 },
        }));
      }
    }

    if (kind === 'absorb_elements') {
      setAbsorbElementsCharge({
        damageType: reactionWindow.damageType || '元素',
        extraDice: `${castLvl}d6`,
      });
    }

    socket.emit(
      'combat:resolve-reaction-spell',
      {
        spellKind: kind,
        casterCombatantId: myPcCombatant?.id,
        casterName: character.name,
        castLevel: castLvl,
        spellSaveDc,
        spellAbilityMod: spellMod,
        attackerCombatantId: reactionWindow.attackerCombatantId,
        attackerName: reactionWindow.attackerName,
        attackRollTotal: reactionWindow.attackRollTotal,
        targetAcBefore: reactionWindow.targetAcBefore,
        damageAmount: reactionWindow.damageAmount,
        damageType:
          reactionWindow.triggerKind === 'magic_missile'
            ? 'magic_missile'
            : reactionWindow.damageType,
        enemySpellLevel: reactionWindow.spellLevel,
      },
      (res: { ok: boolean; deflected?: boolean; countered?: boolean; refundedHp?: number }) => {
        if (res?.ok) {
          if (kind === 'shield') {
            pushToast(
              res.deflected
                ? `🛡️ 护盾术 (+5 AC) 成功挡下本次攻击${res.refundedHp ? `，已自动退回 ${res.refundedHp} 点伤害` : ''}！`
                : '🛡️ 已施放护盾术 (+5 AC，持续至下回合开始)！',
              'gold'
            );
          } else if (kind === 'absorb_elements') {
            pushToast(
              `🌊 吸收元素生效：退回 +${res.refundedHp || 0} HP，下回合首次近战 +${castLvl}d6！`,
              'gold'
            );
          } else if (kind === 'hellish_rebuke') {
            pushToast('🔥 炼狱叱喝火焰反击已发出！', 'gold');
          } else if (kind === 'counterspell') {
            pushToast(
              res.countered ? '🚫 法术反制成功，彻底打断敌方法术！' : '❌ 法术反制检定未通过',
              res.countered ? 'gold' : 'info'
            );
          }
        }
      }
    );
    setReactionWindow(null);
  };

  const triggerClassReaction = (
    kind:
      | 'uncanny_dodge'
      | 'deflect_missiles'
      | 'bm_parry'
      | 'bm_riposte'
      | 'protection'
      | 'sentinel_strike'
      | 'shield_master_evade'
  ) => {
    if (!canAffordMyAction('reaction')) {
      pushToast('🚫 本回合反应已耗尽！', 'error');
      return;
    }
    const dexMod = calcAbilityMod(character.abilities.dex);
    const supDie = getSuperiorityDie(character.level);
    const atkCmbId = reactionWindow.attackerCombatantId;
    if (kind === 'bm_parry' || kind === 'bm_riposte') {
      const supRes = (character.resources || []).find((r) => r.name.includes('卓越骰'));
      if (!supRes || supRes.current <= 0) {
        pushToast('🚫 卓越骰已耗尽！', 'error');
        return;
      }
      updateCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === supRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      }));
    }
    socket.emit(
      'combat:resolve-reaction-spell',
      {
        spellKind: kind,
        casterCombatantId: myPcCombatant?.id,
        casterName: character.name,
        attackerCombatantId: atkCmbId,
        attackerName: reactionWindow.attackerName,
        attackRollTotal: reactionWindow.attackRollTotal,
        targetAcBefore: reactionWindow.targetAcBefore,
        damageAmount: reactionWindow.damageAmount,
        damageType: reactionWindow.damageType,
        dexMod,
        characterLevel: character.level,
        superiorityDie: supDie,
      },
      (res: { ok: boolean; refundedHp?: number; reducedBy?: number; deflected?: boolean }) => {
        if (res?.ok) {
          if (kind === 'uncanny_dodge') {
            pushToast(`💨 直觉闪避生效！已自动退回 +${res.refundedHp || 0} HP`, 'gold');
          } else if (kind === 'deflect_missiles') {
            pushToast(`🥋 拨挡飞箭减伤 ${res.reducedBy || 0}！退回 +${res.refundedHp || 0} HP`, 'gold');
          } else if (kind === 'bm_parry') {
            pushToast(`⚔️ 战技招架减伤 ${res.reducedBy || 0}！退回 +${res.refundedHp || 0} HP`, 'gold');
          } else if (kind === 'shield_master_evade') {
            pushToast(`🛡️ 盾牌大师完全免伤生效！已退回 +${res.refundedHp || 0} HP（0 伤）`, 'gold');
          } else if (kind === 'protection') {
            pushToast(
              res.deflected
                ? '🛡️ 护卫举盾生效：成功偏折了对盟友的攻击！'
                : '🛡️ 护卫举盾生效：已迫使敌人劣势重掷！',
              'gold'
            );
          } else if (kind === 'sentinel_strike') {
            const meleeAtk =
              (character.attacks || []).find((a) => a.attackType === 'melee') ||
              (character.attacks || [])[0];
            if (atkCmbId) setSelectedTargetId(atkCmbId);
            if (meleeAtk) {
              const prof = resolveWeaponAttackProfile5e(character, meleeAtk);
              const dmgExpr =
                prof.effectiveDamageBonus === 0
                  ? prof.effectiveDamageDiceExpr
                  : `${prof.effectiveDamageDiceExpr}${formatSigned(prof.effectiveDamageBonus)}`;
              setActiveStrikeQueue({
                id: `sentinel-${Date.now()}`,
                kind: 'riposte',
                label: `哨兵反击 · ${meleeAtk.name}`,
                remaining: 1,
                total: 1,
                attackBonus: prof.effectiveAttackBonus,
                damageExpr: dmgExpr,
                damageType: meleeAtk.damageType,
                range: inferAttackRangeFt(meleeAtk),
                isMelee: true,
                isWeaponAttack: true,
              });
              pushToast('⚔️ 哨兵反击已就绪（自动锁定敌人）！请在上方战斗条点击「掷命中」！', 'gold');
            }
          } else if (kind === 'bm_riposte') {
            // V24: Restore automated Riposte Strike Queue targeting the melee attacker!
            const meleeAtk =
              (character.attacks || []).find((a) => a.attackType === 'melee') ||
              (character.attacks || [])[0];
            if (atkCmbId) {
              setSelectedTargetId(atkCmbId);
            }
            if (meleeAtk) {
              const prof = resolveWeaponAttackProfile5e(character, meleeAtk);
              const dmgExpr =
                prof.effectiveDamageBonus === 0
                  ? prof.effectiveDamageDiceExpr
                  : `${prof.effectiveDamageDiceExpr}${formatSigned(prof.effectiveDamageBonus)}`;
              setActiveStrikeQueue({
                id: `riposte-${Date.now()}`,
                kind: 'riposte',
                label: `战技反击 · ${meleeAtk.name}`,
                remaining: 1,
                total: 1,
                attackBonus: prof.effectiveAttackBonus,
                damageExpr: dmgExpr,
                damageType: meleeAtk.damageType,
                range: inferAttackRangeFt(meleeAtk),
                isMelee: true,
                isWeaponAttack: true,
                autoAttachRider: { label: '反击卓越骰', extraDice: `1d${supDie}` },
              });
              pushToast(
                `⚔️ 战技反击已就绪（自动锁定目标并附加 +1d${supDie}）！请在上方战斗条点击「掷命中」！`,
                'gold'
              );
            } else {
              pushToast('⚔️ 战技反击已触发！', 'gold');
            }
          }
        }
      }
    );
    setReactionWindow(null);
  };

  const desc =
    reactionWindow.triggerKind === 'magic_missile'
      ? `【${reactionWindow.attackerName}】正以【魔法飞弹】瞄准你（施放护盾术可完全免疫伤害！）`
      : reactionWindow.triggerKind === 'attack_hit'
        ? reactionWindow.isCritHit
          ? `【${reactionWindow.attackerName}】掷出自然 20 重击（护盾术挡不住本击，但 +5 AC 可防御其后续多重攻击）`
          : `【${reactionWindow.attackerName}】攻击命中了你（命中 ${reactionWindow.attackRollTotal} vs AC ${reactionWindow.targetAcBefore}）`
        : reactionWindow.triggerKind === 'attack_miss'
          ? `【${reactionWindow.attackerName}】近战攻击落空（${reactionWindow.attackRollTotal} vs AC ${reactionWindow.targetAcBefore}）`
          : reactionWindow.triggerKind === 'ally_attacked'
            ? `【${reactionWindow.attackerName}】正在攻击你的盟友【${reactionWindow.targetName || '队友'}】（命中 ${reactionWindow.attackRollTotal ?? '?'}）`
            : reactionWindow.triggerKind === 'enemy_spell'
              ? `60 尺内【${reactionWindow.attackerName}】正在施放 ${reactionWindow.spellName || '法术'}`
              : `你刚受到来自【${reactionWindow.attackerName}】的 ${reactionWindow.damageAmount || ''} 点${reactionWindow.damageType || ''}伤害`;

  return (
    <div className="animate-banner-drop fixed left-1/2 top-16 z-50 w-[min(94vw,760px)] -translate-x-1/2 rounded-2xl border-2 border-sky-400/80 bg-obsidian-950/95 px-4 py-3 shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 text-sky-100">
          <Sparkles className="h-5 w-5 shrink-0 animate-pulse text-gold-300" />
          <div>
            <div className="font-extrabold text-gold-300">⚡ 5e 反应时机触发！</div>
            <div className="text-[11px] text-sky-100/90">{desc}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {spellMatches.map(({ kind, spell, availLevel, availLevels }) => {
            const willDeflect =
              kind === 'shield' &&
              (reactionWindow.triggerKind === 'magic_missile' ||
                (!reactionWindow.isCritHit &&
                  reactionWindow.attackRollTotal !== undefined &&
                  reactionWindow.targetAcBefore !== undefined &&
                  reactionWindow.attackRollTotal < reactionWindow.targetAcBefore + 5));
            const showUpcastPicker = kind !== 'shield' && availLevels.length > 1;
            return (
              <div key={kind} className="inline-flex items-center gap-1">
                {showUpcastPicker && (
                  <select
                    value={availLevel}
                    onChange={(e) =>
                      setChosenCastLevels((prev) => ({
                        ...prev,
                        [kind]: Number(e.target.value) as SpellLevel,
                      }))
                    }
                    title="选择施放环阶（支持升环反制/加伤）"
                    className="rounded-lg border border-sky-400/60 bg-obsidian-900 px-1.5 py-1.5 font-mono text-[11px] font-bold text-sky-200 focus:outline-none"
                  >
                    {availLevels.map((l) => (
                      <option key={l} value={l} className="bg-obsidian-950 text-sky-100">
                        {l}环
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => triggerReactionSpell(kind, availLevel)}
                  className="rounded-lg bg-gradient-to-r from-sky-400 to-gold-400 px-3 py-1.5 font-extrabold text-obsidian-950 shadow hover:brightness-110"
                >
                  ✨ 施放{spell.name} [反应 · {availLevel}环]
                  {willDeflect ? ' · 可挡下！' : ''}
                  {kind === 'counterspell' && reactionWindow.spellLevel
                    ? availLevel >= reactionWindow.spellLevel
                      ? ' · 直接打断'
                      : ` · 检定 DC ${10 + reactionWindow.spellLevel}`
                    : ''}
                  {kind === 'hellish_rebuke' ? ` · ${1 + availLevel}d10` : ''}
                  {kind === 'absorb_elements' && reactionWindow.damageAmount
                    ? ` · 退血+${Math.floor(reactionWindow.damageAmount / 2)}`
                    : ''}
                </button>
              </div>
            );
          })}
          {shieldScrollItem && (
            <button
              type="button"
              onClick={() => triggerReactionSpell('shield', 1, shieldScrollItem)}
              className="rounded-lg bg-gradient-to-r from-purple-400 to-gold-400 px-3 py-1.5 font-extrabold text-obsidian-950 shadow hover:brightness-110"
            >
              📜 使用护盾术卷轴 [反应 · 不耗法术位]
            </button>
          )}
          {classMatches.map((kind) => {
            const lbl =
              kind === 'uncanny_dodge'
                ? `💨 直觉闪避 [反应] · 退血+${Math.floor((reactionWindow.damageAmount || 0) / 2)}`
                : kind === 'deflect_missiles'
                  ? `🥋 拨挡飞箭 [反应] · 1d10+${calcAbilityMod(character.abilities.dex) + character.level}`
                  : kind === 'bm_parry'
                    ? `⚔️ 战技招架 [反应] · 1d${getSuperiorityDie(character.level)}+${calcAbilityMod(character.abilities.dex)}`
                    : kind === 'protection'
                      ? `🛡️ 护卫举盾 [反应 · 施加劣势]`
                      : kind === 'sentinel_strike'
                        ? `⚔️ 哨兵反击 [反应]`
                        : kind === 'shield_master_evade'
                          ? `🛡️ 盾牌大师免伤 [反应 · 退血+${reactionWindow.damageAmount || 0} → 0伤]`
                          : `⚔️ 战技反击 [反应]`;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => triggerClassReaction(kind)}
                className="rounded-lg bg-gradient-to-r from-amber-400 to-gold-400 px-3 py-1.5 font-extrabold text-obsidian-950 shadow hover:brightness-110"
              >
                {lbl}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setReactionWindow(null)}
            title="放弃本次反应"
            className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-1.5 text-slate-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
