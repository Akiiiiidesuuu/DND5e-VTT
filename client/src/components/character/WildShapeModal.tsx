import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Footprints, Heart, Shield, Sparkles, Swords, X } from 'lucide-react';
import {
  canDruidPickBeast5e,
  createWildShapeFormFromPreset,
  getWildShapeEligibility5e,
  SRD_WILD_SHAPE_BEASTS,
  type WildShapeBeastPreset,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const WildShapeModal: React.FC = () => {
  const {
    wildShapeModalOpen,
    setWildShapeModalOpen,
    character,
    updateCharacter,
    tryConsumeMyAction,
    findMyPcCombatantId,
    revertWildShape,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      wildShapeModalOpen: s.wildShapeModalOpen,
      setWildShapeModalOpen: s.setWildShapeModalOpen,
      character: s.character,
      updateCharacter: s.updateCharacter,
      tryConsumeMyAction: s.tryConsumeMyAction,
      findMyPcCombatantId: s.findMyPcCombatantId,
      revertWildShape: s.revertWildShape,
      pushToast: s.pushToast,
    }))
  );

  if (!wildShapeModalOpen) return null;

  const elig = getWildShapeEligibility5e(character.className, character.level, character.subclass);
  const wsRes = (character.resources || []).find(
    (r) => r.effectKind === 'wildShape' || r.name.includes('荒野形态')
  );
  const activeForm = character.wildShapeForm || null;

  const handleTransform = (preset: WildShapeBeastPreset) => {
    const check = canDruidPickBeast5e(preset, elig);
    if (!check.allowed) {
      pushToast(`🚫 无法变身为【${preset.name}】：${check.reason}`, 'error');
      return;
    }
    if (!wsRes || wsRes.current <= 0) {
      pushToast('🚫 【荒野形态】次数已用尽，请先短休或长休恢复！', 'error');
      return;
    }
    if (!tryConsumeMyAction(elig.actionCost)) return;

    const form = createWildShapeFormFromPreset(preset);
    updateCharacter((prev) => ({
      ...prev,
      wildShapeForm: form,
      resources: prev.resources.map((r) =>
        r.id === wsRes.id ? { ...r, current: Math.max(0, r.current - 1) } : r
      ),
    }));

    const myId = findMyPcCombatantId();
    getSocket().emit('combat:wild-shape', {
      action: 'enter',
      combatantId: myId,
      form,
    });
    pushToast(
      `🐺 已变身为【${form.name}】（野兽 HP ${form.hp}/${form.maxHp} · AC ${form.ac} · 移速 ${form.speed} 尺）！`,
      'gold'
    );
    setWildShapeModalOpen(false);
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setWildShapeModalOpen(false)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-emerald-500/45 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700/80 bg-obsidian-900/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <h2 className="font-fantasy text-base font-bold text-emerald-200">
              德鲁伊 · 荒野形态（Wild Shape）
            </h2>
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
              {elig.isMoonDruid ? '月亮结社 · 附赠动作' : '标准德鲁伊 · 标准动作'} · CR ≤{' '}
              {elig.maxCr === 0.25 ? '1/4' : elig.maxCr === 0.5 ? '1/2' : elig.maxCr}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {wsRes && (
              <span className="rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                剩余次数：{wsRes.current}/{wsRes.max}
              </span>
            )}
            <button
              type="button"
              onClick={() => setWildShapeModalOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Active Wild Shape Banner */}
        {activeForm && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs">
            <div className="text-emerald-200">
              当前形态：<strong className="text-gold-300">🐺 {activeForm.name}</strong> · 野兽 HP{' '}
              <span className="font-mono font-bold">
                {activeForm.hp}/{activeForm.maxHp}
              </span>{' '}
              · AC {activeForm.ac} · 移速 {activeForm.speed} 尺
            </div>
            <button
              type="button"
              onClick={() => {
                revertWildShape();
                setWildShapeModalOpen(false);
              }}
              className="rounded-lg border border-amber-500/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/35"
            >
              🌿 附赠动作解除变身
            </button>
          </div>
        )}

        {/* Rule Hint */}
        <div className="border-b border-obsidian-800 bg-obsidian-950 px-4 py-2 text-[11px] text-slate-400">
          变身后将启用独立野兽生命池（归 0 时强制解除变身并将溢出伤害转扣本体 HP）、切换为野兽 AC / 移速 / 体型与野兽攻击；期间保留已维持的专注法术，但无法施放新法术。
        </div>

        {/* Beast Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SRD_WILD_SHAPE_BEASTS.map((beast) => {
              const check = canDruidPickBeast5e(beast, elig);
              const canUseNow = check.allowed && Boolean(wsRes && wsRes.current > 0);
              return (
                <div
                  key={beast.id}
                  className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                    check.allowed
                      ? 'border-emerald-500/35 bg-obsidian-900/90 hover:border-emerald-400/70'
                      : 'border-obsidian-800 bg-obsidian-950/60 opacity-55'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-fantasy text-sm font-bold text-slate-100">
                          {beast.name}
                        </span>
                        <span className="rounded bg-obsidian-800 px-1.5 py-0.5 font-mono text-[10px] text-gold-300">
                          CR {beast.cr}
                        </span>
                        <span className="rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          {beast.sizeLabel} ({beast.sizeInCells}×{beast.sizeInCells})
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px]">
                        {beast.hasSwim && (
                          <span className="rounded bg-sky-950 px-1.5 py-0.5 text-sky-300">游泳</span>
                        )}
                        {beast.hasFly && (
                          <span className="rounded bg-indigo-950 px-1.5 py-0.5 text-indigo-300">飞行</span>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300">
                      <span className="inline-flex items-center gap-1 text-rose-300">
                        <Heart className="h-3 w-3" /> HP {beast.maxHp}
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300">
                        <Shield className="h-3 w-3" /> AC {beast.ac}
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Footprints className="h-3 w-3" /> {beast.speed} 尺
                      </span>
                    </div>

                    <p className="mt-1.5 text-[11px] text-slate-400">{beast.summary}</p>

                    <div className="mt-2 space-y-1">
                      {beast.actions.map((act) => (
                        <div
                          key={act.id}
                          className="flex items-center justify-between rounded bg-obsidian-950/90 px-2 py-1 text-[10px]"
                        >
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-200">
                            <Swords className="h-2.5 w-2.5" />
                            {act.name}
                          </span>
                          <span className="font-mono text-slate-400">
                            {act.attackBonus !== undefined ? `命中+${act.attackBonus}` : ''}{' '}
                            {act.damageExpr ? `${act.damageExpr} ${act.damageType || ''}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-obsidian-800 pt-2">
                    {!check.allowed ? (
                      <span className="text-[10px] font-semibold text-rose-300">
                        🔒 {check.reason}
                      </span>
                    ) : (
                      <span className="text-[10px] text-emerald-300">
                        {beast.traits.map((t) => t.name).join(' · ') || '可立即变身'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!canUseNow}
                      onClick={() => handleTransform(beast)}
                      className="rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-extrabold text-obsidian-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      变身为{beast.name}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
