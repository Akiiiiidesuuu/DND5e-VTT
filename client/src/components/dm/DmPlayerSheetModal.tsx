import React from 'react';
import { ArrowUpCircle, Backpack, Eye, Flame, Heart, Shield, Sliders, Sparkles, Swords, X } from 'lucide-react';
import {
  ABILITY_LIST,
  calcAbilityMod,
  calcProficiencyBonus,
  formatSigned,
  getCharacterSaveBonus5e,
  getCharacterSkillBonus5e,
  getRacialPassives5e,
  SKILL_LIST,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

const SPELL_LEVELS: SpellLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const DmPlayerSheetModal: React.FC = () => {
  const {
    role,
    members,
    combat,
    inspectedPlayerClientId,
    setInspectedPlayerClientId,
    setDmOverrideTargetId,
    pushToast,
  } = useVttStore();

  if (role !== 'DM' || !inspectedPlayerClientId) return null;

  const member = members.find((m) => m.clientId === inspectedPlayerClientId);
  if (!member) return null;

  const sheet = member.characterSheet;
  const pcCombatant = combat.combatants.find(
    (c) => c.type === 'pc' && c.ownerClientId === member.clientId
  );

  const handleGrantLevel = () => {
    getSocket().emit(
      'dm:grant-level-up',
      { targetClientId: member.clientId, delta: 1 },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`⬆️ 已向【${sheet?.name || member.nickname}】授予 +1 次升级机会！`, 'gold');
        } else {
          pushToast(res?.error || '发放失败', 'error');
        }
      }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in"
      onClick={() => setInspectedPlayerClientId(null)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-gold-500/50 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-sky-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              DM 查阅角色卡 · {sheet?.name || member.characterSummary?.name || member.nickname}
            </h2>
            <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-300">
              玩家：{member.nickname}
            </span>
            {(member.levelUpQuota || 0) > 0 && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                可升级 ×{member.levelUpQuota}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleGrantLevel}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              +1 升级次数
            </button>
            {pcCombatant && (
              <button
                type="button"
                onClick={() => {
                  setInspectedPlayerClientId(null);
                  setDmOverrideTargetId(pcCombatant.id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-500/45 bg-gold-500/15 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-500/30"
              >
                <Sliders className="h-3.5 w-3.5" />
                裁决/改数
              </button>
            )}
            <button
              type="button"
              onClick={() => setInspectedPlayerClientId(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!sheet ? (
          <div className="p-8 text-center text-xs text-slate-400">
            该玩家尚未同步完整角色卡数据（等待玩家刷新或变更人物卡后自动实时同步）。
          </div>
        ) : (
          (() => {
            const pb = sheet.proficiencyBonusOverride ?? calcProficiencyBonus(sheet.level);
            const passivePerc = 10 + getCharacterSkillBonus5e(sheet, 'perception').bonus;
            const racial = getRacialPassives5e(sheet.race);
            const inv = sheet.inventory || [];
            const gear = inv.filter((i) => ['armor', 'shield', 'weapon', 'wondrous'].includes(i.kind));
            const items = inv.filter((i) => !['armor', 'shield', 'weapon', 'wondrous'].includes(i.kind));

            return (
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                {/* Identity & Core Vitals */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-fantasy text-lg font-bold text-gold-300">{sheet.name}</span>
                      <span className="rounded bg-obsidian-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                        Lv.{sheet.level} {sheet.race} · {sheet.className}
                        {sheet.subclass ? ` (${sheet.subclass})` : ''}
                      </span>
                      <span className="text-slate-400">{sheet.background} · {sheet.alignment}</span>
                    </div>
                    {racial.badges.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {racial.badges.map((b) => (
                          <span
                            key={b}
                            className="rounded bg-gold-500/15 px-1.5 py-0.5 text-[10px] text-gold-200"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <div className="rounded-lg border border-rose-500/35 bg-obsidian-950 px-2.5 py-1.5 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] text-rose-300">
                        <Heart className="h-3 w-3" /> HP
                      </div>
                      <div className="text-sm font-extrabold text-emerald-300">
                        {sheet.hp.current}/{sheet.hp.max}
                        {sheet.hp.temp > 0 ? <span className="text-sky-300"> +{sheet.hp.temp}</span> : null}
                      </div>
                    </div>
                    <div className="rounded-lg border border-sky-500/35 bg-obsidian-950 px-2.5 py-1.5 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] text-sky-300">
                        <Shield className="h-3 w-3" /> AC
                      </div>
                      <div className="text-sm font-extrabold text-white">
                        {sheet.ac + (sheet.tempAcBonus || 0)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1.5 text-center">
                      <div className="text-[10px] text-slate-400">速度 / 熟练 / 察觉</div>
                      <div className="text-sm font-bold text-slate-100">
                        {sheet.speed}尺 · +{pb} · PP {passivePerc}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 6 Abilities & Saves */}
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {ABILITY_LIST.map((ab) => {
                    const score = sheet.abilities[ab.key];
                    const mod = calcAbilityMod(score);
                    const saveVal = getCharacterSaveBonus5e(sheet, ab.key).bonus;
                    return (
                      <div
                        key={ab.key}
                        className="rounded-xl border border-obsidian-800 bg-obsidian-900/70 p-2 text-center"
                      >
                        <div className="text-[10px] font-bold text-gold-300">
                          {ab.label} ({ab.short})
                        </div>
                        <div className="font-mono text-lg font-extrabold text-white">
                          {formatSigned(mod)}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          值 {score} · 豁免 {formatSigned(saveVal)}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Skills + Attacks / Spells */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  {/* 18 Skills */}
                  <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 lg:col-span-5">
                    <div className="mb-2 font-bold text-gold-300">技能检定</div>
                    <div className="grid grid-cols-2 gap-1">
                      {SKILL_LIST.map((sk) => {
                        const lv = sheet.skills[sk.key] || 0;
                        const bonus = getCharacterSkillBonus5e(sheet, sk.key).bonus;
                        return (
                          <div
                            key={sk.key}
                            className={`flex items-center justify-between rounded px-2 py-1 text-[11px] ${
                              lv === 2
                                ? 'bg-gold-500/15 text-gold-200 font-bold'
                                : lv === 1
                                  ? 'bg-sky-950/50 text-sky-200'
                                  : 'bg-obsidian-950/60 text-slate-400'
                            }`}
                          >
                            <span>
                              {lv === 2 ? '★' : lv === 1 ? '●' : '○'} {sk.label}
                            </span>
                            <span className="font-mono font-bold">{formatSigned(bonus)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Attacks, Spells & Resources */}
                  <div className="space-y-3 lg:col-span-7">
                    {/* Attacks */}
                    <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3">
                      <div className="mb-1.5 flex items-center gap-1.5 font-bold text-amber-200">
                        <Swords className="h-3.5 w-3.5" /> 快捷攻击 ({sheet.attacks.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sheet.attacks.map((a) => (
                          <span
                            key={a.id}
                            className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-[11px] text-slate-200"
                          >
                            <strong>{a.name}</strong> · {a.damageExpr} {a.damageType}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Spell Slots & Known Spells */}
                    {((sheet.knownSpells || []).length > 0 ||
                      SPELL_LEVELS.some((l) => sheet.spellSlots[l].max > 0) ||
                      sheet.pactSlots.max > 0) && (
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 font-bold text-purple-200">
                          <Sparkles className="h-3.5 w-3.5" /> 法术位与已知法术
                        </div>
                        <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                          {SPELL_LEVELS.filter((l) => sheet.spellSlots[l].max > 0).map((l) => (
                            <span
                              key={l}
                              className="rounded border border-sky-500/40 bg-sky-950/50 px-2 py-0.5 text-sky-200"
                            >
                              {l}环：{sheet.spellSlots[l].max - sheet.spellSlots[l].used}/
                              {sheet.spellSlots[l].max}
                            </span>
                          ))}
                          {sheet.pactSlots.max > 0 && (
                            <span className="rounded border border-purple-500/40 bg-purple-950/50 px-2 py-0.5 text-purple-200">
                              契约({sheet.pactSlots.level}环)：
                              {sheet.pactSlots.max - sheet.pactSlots.used}/{sheet.pactSlots.max}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(sheet.knownSpells || []).map((sp) => (
                            <span
                              key={sp.id}
                              className="rounded bg-obsidian-950 px-1.5 py-0.5 text-[10px] text-purple-200"
                            >
                              {sp.level === 0 ? '戏法' : `${sp.level}环`}·{sp.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Class Resources */}
                    {sheet.resources.length > 0 && (
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-3">
                        <div className="mb-1.5 flex items-center gap-1.5 font-bold text-gold-300">
                          <Flame className="h-3.5 w-3.5" /> 职业与种族资源
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {sheet.resources.map((r) => (
                            <span
                              key={r.id}
                              className="rounded-lg border border-gold-500/30 bg-obsidian-950 px-2 py-1 font-mono text-[11px] text-gold-200"
                            >
                              {r.name}：{r.current}/{r.max}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Split Equipment & Backpack */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-2.5">
                        <div className="mb-1 flex items-center gap-1 font-bold text-sky-300">
                          <Shield className="h-3.5 w-3.5" /> 装备栏 ({gear.length})
                        </div>
                        <div className="space-y-1 text-[11px]">
                          {gear.length === 0 && <span className="text-slate-500">无</span>}
                          {gear.map((i) => (
                            <div key={i.id} className="flex items-center justify-between text-slate-200">
                              <span>{i.name}</span>
                              {i.equipped && (
                                <span className="rounded bg-gold-500/20 px-1 text-[9px] text-gold-300">
                                  已穿戴
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-obsidian-800 bg-obsidian-900/60 p-2.5">
                        <div className="mb-1 flex items-center gap-1 font-bold text-emerald-300">
                          <Backpack className="h-3.5 w-3.5" /> 物品背包 ({items.length})
                        </div>
                        <div className="space-y-1 text-[11px]">
                          {items.length === 0 && <span className="text-slate-500">无</span>}
                          {items.map((i) => (
                            <div key={i.id} className="flex items-center justify-between text-slate-200">
                              <span>{i.name}</span>
                              <span className="font-mono text-gold-300">×{i.quantity}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
};
