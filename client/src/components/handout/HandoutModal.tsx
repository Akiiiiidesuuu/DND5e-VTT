import React from 'react';
import { AlertTriangle, Dices, ScrollText, X } from 'lucide-react';
import { calcAbilityMod, calcProficiencyBonus, formatSigned } from '@dnd-vtt/shared';
import { useVttStore } from '../../stores/useVttStore';

export const HandoutAndOverlays: React.FC = () => {
  const {
    activeHandout,
    setActiveHandout,
    handoutHistoryOpen,
    setHandoutHistoryOpen,
    publishedHandouts,
    concentrationPrompt,
    setConcentrationPrompt,
    character,
    rollDice,
    toasts,
    dismissToast,
  } = useVttStore();

  const handleRollConcentration = () => {
    if (!concentrationPrompt) return;
    const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
    const conMod = calcAbilityMod(character.abilities.con);
    const profMult = character.savingThrows.con || 0;
    const bonus = conMod + profMult * pb;

    rollDice({
      expression: `1d20${formatSigned(bonus)}`,
      label: `专注体质豁免 (DC ${concentrationPrompt.dc})`,
      senderOverride: character.name,
      meta: { dcTarget: concentrationPrompt.dc },
    });
    setConcentrationPrompt(null);
  };

  return (
    <>
      {/* Concentration Check Floating Alert */}
      {concentrationPrompt && (
        <div className="fixed left-1/2 top-4 z-50 w-full max-w-md -translate-x-1/2 px-4">
          <div className="rounded-2xl border-2 border-amber-400 bg-obsidian-900/95 p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <span className="font-bold text-sm">专注检定自动提醒（5e 规则）</span>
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
                  <p className="mt-1 line-clamp-3 text-xs text-amber-950/80">{h.content}</p>
                </button>
              ))}
            </div>
          </div>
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
