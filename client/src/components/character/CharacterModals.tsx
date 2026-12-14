import React, { useState } from 'react';
import { ArrowUpCircle, Coffee, Dices, Heart, Sparkles, X } from 'lucide-react';
import {
  calcAbilityMod,
  calcHitDieAverage,
  calcProficiencyBonus,
  formatSigned,
  type CharacterSheet,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const LevelUpModal: React.FC<{
  open: boolean;
  onClose: () => void;
  character: CharacterSheet;
}> = ({ open, onClose, character }) => {
  const { updateCharacter, rollDice, pushToast } = useVttStore();
  const [rolling, setRolling] = useState(false);

  if (!open) return null;

  const nextLevel = Math.min(20, character.level + 1);
  const oldPb = calcProficiencyBonus(character.level);
  const nextPb = calcProficiencyBonus(nextLevel);
  const conMod = calcAbilityMod(character.abilities.con);
  const avgGain = Math.max(1, calcHitDieAverage(character.hitDie) + conMod);

  const applyLevelUp = (hpGain: number, methodLabel: string) => {
    updateCharacter((prev) => ({
      ...prev,
      level: nextLevel,
      hp: {
        ...prev.hp,
        max: prev.hp.max + hpGain,
        current: prev.hp.current + hpGain,
      },
      hitDice: {
        current: prev.hitDice.current + 1,
        max: nextLevel,
      },
    }));
    getSocket().emit('log:system-note', {
      title: '角色升级',
      content: `${character.name} 升至 Lv.${nextLevel}！通过【${methodLabel}】增加了 ${hpGain} 点最大生命值（当前熟练加值 +${nextPb}）。`,
    });
    pushToast(`已升级至 Lv.${nextLevel}，最大 HP +${hpGain}！`, 'gold');
    onClose();
  };

  const handleRollHitDie = async () => {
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
      const gain = Math.max(1, entry.roll.total);
      applyLevelUp(gain, `掷生命骰 ${expr}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="fantasy-panel w-full max-w-md rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-gold-500/30 pb-3">
          <div className="flex items-center gap-2 text-gold-300">
            <ArrowUpCircle className="h-5 w-5" />
            <h3 className="font-fantasy text-base font-bold">5e 升级助手</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs text-slate-300">
          <div className="flex items-center justify-between rounded-xl bg-obsidian-950 p-3 border border-obsidian-700">
            <span>等级提升</span>
            <span className="font-mono text-base font-bold text-gold-300">
              Lv.{character.level} → Lv.{nextLevel}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-obsidian-950 p-3 border border-obsidian-700">
            <span>熟练加值 (PB)</span>
            <span className="font-mono text-sm font-bold text-emerald-300">
              +{oldPb} → +{nextPb} {nextPb > oldPb && '（已提升！）'}
            </span>
          </div>

          <div className="rounded-xl bg-obsidian-950 p-3 border border-obsidian-700 space-y-1">
            <div className="text-slate-400">选择本次升级增加最大 HP 的方式（生命骰 d{character.hitDie}，体质修正 {formatSigned(conMod)}，保底 +1）：</div>
            <div className="mt-2 grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => applyLevelUp(avgGain, '取平均值')}
                className="flex flex-col items-center rounded-xl border border-emerald-500/50 bg-emerald-500/15 p-3 text-emerald-200 hover:bg-emerald-500/25"
              >
                <span className="font-bold">取 5e 平均值</span>
                <span className="mt-1 font-mono text-lg font-extrabold text-emerald-300">
                  +{avgGain} HP
                </span>
                <span className="text-[10px] text-emerald-200/70">
                  ({calcHitDieAverage(character.hitDie)} {formatSigned(conMod)})
                </span>
              </button>

              <button
                type="button"
                disabled={rolling}
                onClick={handleRollHitDie}
                className="flex flex-col items-center rounded-xl border border-gold-500/50 bg-gold-500/15 p-3 text-gold-200 hover:bg-gold-500/25 disabled:opacity-50"
              >
                <span className="flex items-center gap-1 font-bold">
                  <Dices className="h-3.5 w-3.5" />
                  掷生命骰
                </span>
                <span className="mt-1 font-mono text-lg font-extrabold text-gold-300">
                  1d{character.hitDie}{formatSigned(conMod)}
                </span>
                <span className="text-[10px] text-gold-200/70">公开掷骰结算</span>
              </button>
            </div>
          </div>
        </div>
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

  if (!open) return null;

  const conMod = calcAbilityMod(character.abilities.con);
  const shortRestResources = character.resources.filter((r) => r.resetOn === 'short');

  const handleSpendHitDie = async () => {
    if (character.hitDice.current <= 0) {
      pushToast('已无剩余生命骰可用', 'warn');
      return;
    }
    const expr = `1d${character.hitDie}${formatSigned(conMod)}`;
    const entry = await rollDice({
      expression: expr,
      label: '短休消耗生命骰回血',
      advantage: 'normal',
      senderOverride: character.name,
      consumeInspiration: false,
    });
    if (!entry?.roll) return;
    const heal = Math.max(1, entry.roll.total);
    updateCharacter((prev) => ({
      ...prev,
      hp: {
        ...prev.hp,
        current: Math.min(prev.hp.max, prev.hp.current + heal),
      },
      hitDice: {
        ...prev.hitDice,
        current: Math.max(0, prev.hitDice.current - 1),
      },
    }));
    setTotalHealed((h) => h + heal);
    setDiceSpent((d) => d + 1);
  };

  const handleCompleteShortRest = () => {
    updateCharacter((prev) => ({
      ...prev,
      pactSlots: { ...prev.pactSlots, used: 0 },
      resources: prev.resources.map((r) =>
        r.resetOn === 'short' ? { ...r, current: r.max } : r
      ),
    }));
    getSocket().emit('log:system-note', {
      title: '短休完成',
      content: `${character.name} 完成了一次短休（消耗 ${diceSpent} 枚生命骰，共恢复 ${totalHealed} HP），并恢复了所有短休职业资源与契约法术位。`,
    });
    pushToast('短休完成，短休资源已恢复！', 'gold');
    setTotalHealed(0);
    setDiceSpent(0);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="fantasy-panel w-full max-w-md rounded-2xl p-5 shadow-2xl">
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

          <button
            type="button"
            disabled={character.hitDice.current <= 0 || character.hp.current >= character.hp.max}
            onClick={handleSpendHitDie}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 py-2.5 font-bold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Dices className="h-4 w-4" />
            消耗 1 枚生命骰掷骰回血（1d{character.hitDie}{formatSigned(conMod)}）
          </button>

          {/* Short Rest Recoverable Resources */}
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
