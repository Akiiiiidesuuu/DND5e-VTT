import React, { useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Coffee,
  Dices,
  Download,
  Flame,
  Heart,
  Moon,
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
  calcAbilityMod,
  calcProficiencyBonus,
  computeConcentrationDc,
  doubleDamageDiceExpression,
  formatSigned,
  SKILL_LIST,
  type AbilityKey,
  type CharacterAttack,
  type CharacterSheet,
  type ProficiencyLevel,
  type SpellLevel,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { downloadJsonFile } from '../../utils/imageCompress';
import { CharacterBuilderModal } from './CharacterBuilderModal';
import { LevelUpModal, ShortRestModal } from './CharacterModals';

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
    character,
    updateCharacter,
    replaceCharacter,
    rollDice,
    inspirationArmed,
    setInspirationArmed,
    critAttackIds,
    setCritAttack,
    setConcentrationPrompt,
    pushToast,
    clientId,
  } = useVttStore();

  const [builderOpen, setBuilderOpen] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [showAddAttack, setShowAddAttack] = useState(false);
  const [showAddResource, setShowAddResource] = useState(false);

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

  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const dexMod = calcAbilityMod(character.abilities.dex);
  const initBonus = character.initBonusOverride ?? dexMod;

  const perceptionMod =
    calcAbilityMod(character.abilities.wis) + (character.skills.perception || 0) * pb;
  const passivePerception = 10 + perceptionMod;

  const spellMod = character.spellcastingAbility
    ? calcAbilityMod(character.abilities[character.spellcastingAbility])
    : null;
  const spellSaveDc = spellMod !== null ? 8 + pb + spellMod : null;
  const spellAtkBonus = spellMod !== null ? pb + spellMod : null;

  // HP adjustment with Concentration Check & Death Save auto-handling!
  const adjustHp = (delta: number) => {
    const prevHp = character.hp.current;
    const prevTemp = character.hp.temp;
    let nextHp = prevHp;
    let nextTemp = prevTemp;

    if (delta < 0) {
      let remainingDamage = Math.abs(delta);
      if (nextTemp > 0) {
        const absorbed = Math.min(nextTemp, remainingDamage);
        nextTemp -= absorbed;
        remainingDamage -= absorbed;
      }
      nextHp = Math.max(0, nextHp - remainingDamage);

      // 5e Concentration check auto-prompt when taking damage while concentrating
      if (character.concentrating && Math.abs(delta) > 0) {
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
    }

    updateCharacter((prev) => ({
      ...prev,
      hp: { ...prev.hp, current: nextHp, temp: nextTemp },
      deathSaves:
        nextHp > 0 ? { successes: 0, failures: 0, stable: false } : prev.deathSaves,
    }));
  };

  // Death Save Roll (5e exact rules: 1 = 2 fails, 20 = restore 1 HP, >=10 = 1 success, <10 = 1 fail)
  const handleRollDeathSave = async () => {
    const entry = await rollDice({
      expression: '1d20',
      label: '死亡豁免检定',
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
    });
    if (!entry?.roll) return;
    const val = entry.roll.total;

    if (val === 20) {
      updateCharacter((prev) => ({
        ...prev,
        hp: { ...prev.hp, current: 1 },
        deathSaves: { successes: 0, failures: 0, stable: false },
      }));
      pushToast('大成功 NAT 20！立即恢复 1 点生命值并恢复意识！', 'gold');
    } else if (val === 1) {
      const nextFails = Math.min(3, character.deathSaves.failures + 2);
      updateCharacter((prev) => ({
        ...prev,
        deathSaves: { ...prev.deathSaves, failures: nextFails },
      }));
      pushToast(nextFails >= 3 ? '大失败！累计 3 次失败，角色阵亡...' : '大失败 NAT 1！记 2 次死亡豁免失败！', 'error');
    } else if (val >= 10) {
      const nextSucc = Math.min(3, character.deathSaves.successes + 1);
      updateCharacter((prev) => ({
        ...prev,
        deathSaves: {
          ...prev.deathSaves,
          successes: nextSucc,
          stable: nextSucc >= 3,
        },
      }));
      if (nextSucc >= 3) pushToast('累计 3 次成功，伤势已稳定！', 'gold');
    } else {
      const nextFails = Math.min(3, character.deathSaves.failures + 1);
      updateCharacter((prev) => ({
        ...prev,
        deathSaves: { ...prev.deathSaves, failures: nextFails },
      }));
      if (nextFails >= 3) pushToast('累计 3 次失败，角色阵亡...', 'error');
    }
  };

  // Long Rest (5e exact rules)
  const handleLongRest = () => {
    const recoverDice = Math.max(1, Math.ceil(character.hitDice.max / 2));
    const nextHitDice = Math.min(character.hitDice.max, character.hitDice.current + recoverDice);

    updateCharacter((prev) => {
      const resetSlots = { ...prev.spellSlots };
      for (const lvl of SPELL_LEVELS) {
        resetSlots[lvl] = { ...resetSlots[lvl], used: 0 };
      }
      return {
        ...prev,
        hp: { current: prev.hp.max, max: prev.hp.max, temp: 0 },
        hitDice: { ...prev.hitDice, current: nextHitDice },
        spellSlots: resetSlots,
        pactSlots: { ...prev.pactSlots, used: 0 },
        resources: prev.resources.map((r) => ({ ...r, current: r.max })),
        deathSaves: { successes: 0, failures: 0, stable: false },
        concentrating: false,
      };
    });

    getSocket().emit('log:system-note', {
      title: '长休完成',
      content: `${character.name} 完成了一次长休：HP 回满、临时 HP 清空、全部法术位与资源恢复，生命骰恢复至 ${nextHitDice}/${character.hitDice.max}。`,
    });
    pushToast(`长休完成！HP 与法术位已回满，恢复 ${recoverDice} 枚生命骰。`, 'gold');
  };

  // Attack Hit & Crit-Double-Damage Helpers
  const getAttackBonus = (atk: CharacterAttack): number => {
    const abilityMod =
      atk.ability === 'spell'
        ? spellMod ?? 0
        : calcAbilityMod(character.abilities[atk.ability]);
    return abilityMod + (atk.proficient ? pb : 0) + (atk.extraAtkBonus || 0);
  };

  const getDamageFormula = (atk: CharacterAttack, isCrit: boolean): string => {
    const baseDice = isCrit ? doubleDamageDiceExpression(atk.damageExpr) : atk.damageExpr;
    if (!atk.addAbilityToDamage) return baseDice;
    const mod =
      atk.ability === 'spell'
        ? spellMod ?? 0
        : calcAbilityMod(character.abilities[atk.ability]);
    return mod === 0 ? baseDice : `${baseDice}${formatSigned(mod)}`;
  };

  const handleRollAttackHit = async (atk: CharacterAttack) => {
    const bonus = getAttackBonus(atk);
    const entry = await rollDice({
      expression: `1d20${formatSigned(bonus)}`,
      label: `${atk.name} · 命中检定`,
      senderOverride: character.name,
      meta: { isAttack: true, attackId: atk.id },
    });
    if (entry?.roll?.isCritSuccess) {
      setCritAttack(atk.id, true);
      pushToast(`🔥 ${atk.name} 命中大成功 NAT 20！点击“掷伤害”将自动双倍伤害骰！`, 'gold');
    } else {
      setCritAttack(atk.id, false);
    }
  };

  const handleRollAttackDamage = async (atk: CharacterAttack) => {
    const isCrit = Boolean(critAttackIds[atk.id]);
    const expr = getDamageFormula(atk, isCrit);
    await rollDice({
      expression: expr,
      label: `${atk.name} · ${isCrit ? '重击' : ''}${atk.damageType}伤害`,
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
      meta: { isCritDamage: isCrit },
    });
    if (isCrit) {
      setCritAttack(atk.id, false);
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
    try {
      const parsed = JSON.parse(await file.text()) as CharacterSheet;
      if (!parsed.abilities || !parsed.hp) throw new Error('缺少人物卡关键字段');
      replaceCharacter(parsed);
      pushToast(`已导入人物卡：${parsed.name}`, 'gold');
    } catch {
      pushToast('人物卡 JSON 解析失败', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-obsidian-950 p-4 text-xs">
      <div className={`mx-auto space-y-4 ${compact ? 'max-w-full' : 'max-w-5xl'}`}>
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold-500/30 bg-obsidian-900/95 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBuilderOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-3 py-1.5 font-bold text-obsidian-950 shadow-gold hover:brightness-110"
            >
              <Wand2 className="h-3.5 w-3.5" />
              引导车卡向导
            </button>

            {/* Inspiration Toggle & Arm */}
            <div className="inline-flex items-center overflow-hidden rounded-xl border border-gold-500/40 bg-obsidian-950">
              <button
                type="button"
                onClick={() => {
                  const next = !character.inspiration;
                  updateCharacter((p) => ({ ...p, inspiration: next }));
                  if (!next) setInspirationArmed(false);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-bold transition ${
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

            {/* Concentration Toggle */}
            <button
              type="button"
              onClick={() => updateCharacter((p) => ({ ...p, concentrating: !p.concentrating }))}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-bold transition ${
                character.concentrating
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400 hover:text-slate-200'
              }`}
              title="开启后若 HP 扣血将自动触发 5e 专注检定 DC 计算与提醒"
            >
              <Flame className="h-3.5 w-3.5" />
              {character.concentrating ? '专注维持中' : '未专注'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShortRestOpen(true)}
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
              onClick={() => downloadJsonFile(character, `${character.name || 'character'}-5e.json`)}
              className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-1.5 text-slate-300 hover:text-gold-300"
            >
              <Download className="h-3.5 w-3.5" />
              导出
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-1.5 text-slate-300 hover:text-gold-300"
            >
              <Upload className="h-3.5 w-3.5" />
              导入
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportSheet}
              className="hidden"
            />
          </div>
        </div>

        {/* Death Saves Auto Panel (shown whenever HP === 0) */}
        {character.hp.current <= 0 && (
          <div className="rounded-2xl border-2 border-crimson-500 bg-gradient-to-r from-crimson-900/70 via-obsidian-900 to-crimson-900/60 p-4 shadow-fumble">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Skull className="h-6 w-6 text-rose-400 animate-pulse" />
                <div>
                  <div className="font-fantasy text-sm font-bold text-rose-200">
                    濒死状态 · 死亡豁免检定（Death Saves）
                  </div>
                  <div className="text-[11px] text-rose-200/80">
                    规则：≥10 成功 / ≤9 失败 / NAT 1 记 2 次失败 / NAT 20 立即恢复 1 HP
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRollDeathSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 font-bold text-white shadow hover:bg-rose-400"
              >
                <Dices className="h-4 w-4" />
                投掷死亡豁免 (1d20)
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
                      onClick={() =>
                        updateCharacter((p) => ({
                          ...p,
                          deathSaves: {
                            ...p.deathSaves,
                            successes: p.deathSaves.successes === n ? n - 1 : n,
                          },
                        }))
                      }
                      className={`h-5 w-5 rounded-full border-2 ${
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
                      onClick={() =>
                        updateCharacter((p) => ({
                          ...p,
                          deathSaves: {
                            ...p.deathSaves,
                            failures: p.deathSaves.failures === n ? n - 1 : n,
                          },
                        }))
                      }
                      className={`h-5 w-5 rounded-full border-2 ${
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
                    value={character.level}
                    onChange={(e) => {
                      const nextLvl = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                      updateCharacter((p) => ({
                        ...p,
                        level: nextLvl,
                        hitDice: { ...p.hitDice, max: nextLvl },
                      }));
                    }}
                    className="w-14 rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1.5 text-center font-mono text-base font-bold text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setLevelUpOpen(true)}
                    disabled={character.level >= 20}
                    title="打开 5e 升级助手（自动计算熟练加值与生命骰加血）"
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    升级
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">种族</label>
                <input
                  type="text"
                  value={character.race}
                  onChange={(e) => updateCharacter((p) => ({ ...p, race: e.target.value }))}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">职业</label>
                <input
                  type="text"
                  value={character.className}
                  onChange={(e) => updateCharacter((p) => ({ ...p, className: e.target.value }))}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">背景 / 阵营</label>
                <input
                  type="text"
                  value={character.background}
                  onChange={(e) => updateCharacter((p) => ({ ...p, background: e.target.value }))}
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-200"
                />
              </div>
            </div>

            {/* Auto-Derived 5e Stats Panel */}
            <div className="grid grid-cols-4 gap-2 pt-1">
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">熟练加值 PB</div>
                <div className="font-mono text-base font-extrabold text-gold-300">+{pb}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  rollDice({
                    expression: `1d20${formatSigned(initBonus)}`,
                    label: '先攻检定',
                    senderOverride: character.name,
                  })
                }
                className="rounded-xl border border-gold-500/40 bg-gold-500/10 p-2 text-center hover:bg-gold-500/20"
              >
                <div className="text-[10px] text-gold-300">先攻加值 🎲</div>
                <div className="font-mono text-base font-extrabold text-white">
                  {formatSigned(initBonus)}
                </div>
              </button>
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">被动察觉</div>
                <div className="font-mono text-base font-extrabold text-sky-300">
                  {passivePerception}
                </div>
              </div>
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950/80 p-2 text-center">
                <div className="text-[10px] text-slate-400">生命骰 (d{character.hitDie})</div>
                <div className="font-mono text-base font-extrabold text-rose-300">
                  {character.hitDice.current}/{character.hitDice.max}
                </div>
              </div>
            </div>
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
                  {[-5, -1, 1, 5].map((d) => (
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
                    value={character.hp.current}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      adjustHp(val - character.hp.current);
                    }}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-emerald-400"
                  />
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">上限</div>
                  <input
                    type="number"
                    min={1}
                    value={character.hp.max}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        hp: { ...p.hp, max: Math.max(1, Number(e.target.value) || 1) },
                      }))
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-slate-200"
                  />
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">临时 HP</div>
                  <input
                    type="number"
                    min={0}
                    value={character.hp.temp}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        hp: { ...p.hp, temp: Math.max(0, Number(e.target.value) || 0) },
                      }))
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 py-1 text-center font-mono text-lg font-extrabold text-sky-300"
                  />
                </div>
              </div>
            </div>

            {/* AC, Speed, Spell DC & Spell Attack */}
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-1.5">
                <div className="flex items-center justify-center gap-0.5 text-[10px] text-sky-300">
                  <Shield className="h-3 w-3" /> AC
                </div>
                <input
                  type="number"
                  value={character.ac}
                  onChange={(e) =>
                    updateCharacter((p) => ({ ...p, ac: Number(e.target.value) || 10 }))
                  }
                  className="mt-0.5 w-full bg-transparent text-center font-mono text-base font-extrabold text-white focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-obsidian-700 bg-obsidian-950 p-1.5">
                <div className="text-[10px] text-slate-400">速度(尺)</div>
                <input
                  type="number"
                  value={character.speed}
                  onChange={(e) =>
                    updateCharacter((p) => ({ ...p, speed: Number(e.target.value) || 30 }))
                  }
                  className="mt-0.5 w-full bg-transparent text-center font-mono text-base font-extrabold text-white focus:outline-none"
                />
              </div>

              <div className="col-span-2 rounded-xl border border-purple-500/30 bg-purple-950/25 p-1.5">
                <div className="flex items-center justify-between px-1 text-[10px] text-purple-300">
                  <span>施法推导</span>
                  <select
                    value={character.spellcastingAbility || ''}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        spellcastingAbility: (e.target.value || null) as AbilityKey | null,
                      }))
                    }
                    className="rounded bg-obsidian-950 px-1 text-[10px] text-purple-200"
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
                  onClick={() =>
                    rollDice({
                      expression: `1d20${formatSigned(mod)}`,
                      label: `${ab.label}属性检定`,
                      senderOverride: character.name,
                    })
                  }
                  className="text-xs font-bold text-gold-300 hover:underline"
                  title={`点击进行${ab.label}检定`}
                >
                  {ab.label} ({ab.short})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    rollDice({
                      expression: `1d20${formatSigned(mod)}`,
                      label: `${ab.label}属性检定`,
                      senderOverride: character.name,
                    })
                  }
                  className="my-1 font-mono text-xl font-extrabold text-white hover:text-gold-300"
                >
                  {formatSigned(mod)}
                </button>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={score}
                  onChange={(e) =>
                    updateCharacter((p) => ({
                      ...p,
                      abilities: { ...p.abilities, [ab.key]: Number(e.target.value) || 10 },
                    }))
                  }
                  className="w-12 rounded-md border border-obsidian-700 bg-obsidian-950 py-0.5 text-center font-mono text-xs text-slate-300"
                />
              </div>
            );
          })}
        </div>

        {/* Main 3-Column Body: Saves & Skills | Attacks & Resources | Spell Slots & Gear */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Column 1: Saving Throws & 18 Skills (3-state Prof/Expertise) */}
          <div className="space-y-3 lg:col-span-5">
            {/* Saving Throws */}
            <div className="fantasy-panel rounded-2xl p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-gold-300">六维豁免检定</span>
                <span className="text-[10px] text-slate-500">点徽章切 未/熟/专 · 点名称掷骰</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ABILITY_LIST.map((ab) => {
                  const prof = character.savingThrows[ab.key] || 0;
                  const bonus = calcAbilityMod(character.abilities[ab.key]) + prof * pb;
                  const badge = profBadge(prof);
                  return (
                    <div
                      key={ab.key}
                      className="flex items-center justify-between rounded-lg bg-obsidian-950/75 px-2 py-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              savingThrows: { ...p.savingThrows, [ab.key]: cycleProf(prof) },
                            }))
                          }
                          className={`flex h-5 w-5 items-center justify-center rounded text-[10px] ${badge.cls}`}
                        >
                          {badge.text}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            rollDice({
                              expression: `1d20${formatSigned(bonus)}`,
                              label: `${ab.label}豁免`,
                              senderOverride: character.name,
                            })
                          }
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
                <span className="font-bold text-gold-300">18 项标准技能检定</span>
                <span className="text-[10px] text-slate-500">专精自动 +2×PB</span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {SKILL_LIST.map((sk) => {
                  const prof = character.skills[sk.key] || 0;
                  const bonus = calcAbilityMod(character.abilities[sk.ability]) + prof * pb;
                  const badge = profBadge(prof);
                  return (
                    <div
                      key={sk.key}
                      className="flex items-center justify-between rounded-lg bg-obsidian-950/65 px-2 py-1 hover:bg-obsidian-850"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateCharacter((p) => ({
                              ...p,
                              skills: { ...p.skills, [sk.key]: cycleProf(prof) },
                            }))
                          }
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] ${badge.cls}`}
                        >
                          {badge.text}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            rollDice({
                              expression: `1d20${formatSigned(bonus)}`,
                              label: `${sk.label}检定`,
                              senderOverride: character.name,
                            })
                          }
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
          <div className="space-y-3 lg:col-span-7">
            {/* Weapon & Spell Quick Actions */}
            <div className="fantasy-panel rounded-2xl p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-gold-300">
                  <Swords className="h-4 w-4" />
                  武器与法术快捷动作栏（重击自动双倍伤害骰）
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddAttack((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-1 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
                >
                  <Plus className="h-3 w-3" />
                  新增动作
                </button>
              </div>

              {showAddAttack && (
                <form
                  onSubmit={handleAddAttack}
                  className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-gold-500/30 bg-obsidian-950 p-2.5"
                >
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
                          onClick={() => handleRollAttackHit(atk)}
                          className="rounded-lg border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 font-mono font-bold text-sky-200 hover:bg-sky-500/30"
                        >
                          命中 {formatSigned(hitBonus)}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRollAttackDamage(atk)}
                          className={`rounded-lg border px-2.5 py-1 font-mono font-bold transition ${
                            isCrit
                              ? 'border-gold-300 bg-gold-400 text-obsidian-950 hover:bg-gold-300'
                              : 'border-rose-500/50 bg-crimson-900/50 text-rose-200 hover:bg-crimson-700/70'
                          }`}
                        >
                          {isCrit ? '重击伤害 ' : '伤害 '}
                          {dmgPreview}
                        </button>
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
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Class Resources (Short/Long Rest) */}
            <div className="fantasy-panel rounded-2xl p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-gold-300">职业资源与特性次数</span>
                <button
                  type="button"
                  onClick={() => setShowAddResource((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-300 hover:text-gold-300"
                >
                  <Plus className="h-3 w-3" />
                  添加资源
                </button>
              </div>

              {showAddResource && (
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
                {character.resources.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-xl border border-obsidian-700 bg-obsidian-950/75 px-2.5 py-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-200">{r.name}</div>
                      <span
                        className={`text-[10px] ${
                          r.resetOn === 'short' ? 'text-amber-300' : 'text-indigo-300'
                        }`}
                      >
                        {r.resetOn === 'short' ? '短休恢复' : '长休恢复'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateCharacter((p) => ({
                            ...p,
                            resources: p.resources.map((x) =>
                              x.id === r.id ? { ...x, current: Math.max(0, x.current - 1) } : x
                            ),
                          }))
                        }
                        className="h-6 w-6 rounded bg-obsidian-800 font-bold text-slate-200 hover:bg-obsidian-700"
                      >
                        -
                      </button>
                      <span className="min-w-[38px] text-center font-mono font-bold text-gold-300">
                        {r.current}/{r.max}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateCharacter((p) => ({
                            ...p,
                            resources: p.resources.map((x) =>
                              x.id === r.id ? { ...x, current: Math.min(x.max, x.current + 1) } : x
                            ),
                          }))
                        }
                        className="h-6 w-6 rounded bg-obsidian-800 font-bold text-slate-200 hover:bg-obsidian-700"
                      >
                        +
                      </button>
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
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 1-9 Spell Slots & Warlock Pact Slots */}
            <div className="fantasy-panel rounded-2xl p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-gold-300">1–9 环法术位（勾选消耗）</span>
                <div className="flex items-center gap-1.5 text-[11px] text-purple-300">
                  <span>邪术师契约位(短休):</span>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={character.pactSlots.max}
                    onChange={(e) =>
                      updateCharacter((p) => ({
                        ...p,
                        pactSlots: { ...p.pactSlots, max: Math.max(0, Math.min(4, Number(e.target.value) || 0)) },
                      }))
                    }
                    className="w-10 rounded border border-purple-500/40 bg-obsidian-950 px-1 text-center font-mono"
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
                          className="w-9 rounded border border-obsidian-700 bg-obsidian-900 text-center font-mono text-[11px] text-gold-300"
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
            </div>

            {/* Currency + Equipment & Notes */}
            <div className="fantasy-panel rounded-2xl p-3.5 space-y-3">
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

      {/* Modals */}
      <CharacterBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onComplete={(sheet) => {
          replaceCharacter(sheet);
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
