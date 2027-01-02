import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Clock, Plus, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { DM_BUFF_PRESETS, type CustomBuff } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const DmBuffModal: React.FC = () => {
  const { role, combat, members, dmBuffTarget, setDmBuffTarget, pushToast } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      combat: s.combat,
      members: s.members,
      dmBuffTarget: s.dmBuffTarget,
      setDmBuffTarget: s.setDmBuffTarget,
      pushToast: s.pushToast,
    }))
  );

  const [tab, setTab] = useState<'presets' | 'custom'>('presets');
  const [name, setName] = useState('');
  const [polarity, setPolarity] = useState<'buff' | 'debuff'>('buff');
  const [attackBonusExpr, setAttackBonusExpr] = useState('');
  const [saveBonusExpr, setSaveBonusExpr] = useState('');
  const [checkBonusExpr, setCheckBonusExpr] = useState('');
  const [acBonus, setAcBonus] = useState(0);
  const [resistText, setResistText] = useState('');
  const [vulnText, setVulnText] = useState('');
  const [attackAdvantage, setAttackAdvantage] = useState<'' | 'advantage' | 'disadvantage'>('');
  const [saveAdvantage, setSaveAdvantage] = useState<'' | 'advantage' | 'disadvantage'>('');
  const [durationMode, setDurationMode] = useState<'rounds' | 'permanent' | 'concentration'>('rounds');
  const [durationRounds, setDurationRounds] = useState(10);
  const [note, setNote] = useState('');

  const liveBuffs: CustomBuff[] = useMemo(() => {
    if (!dmBuffTarget) return [];
    if (dmBuffTarget.combatantId) {
      const c = combat.combatants.find((x) => x.id === dmBuffTarget.combatantId);
      if (c) return c.customBuffs || [];
    }
    if (dmBuffTarget.targetClientId) {
      const c = combat.combatants.find(
        (x) => x.type === 'pc' && x.ownerClientId === dmBuffTarget.targetClientId
      );
      if (c) return c.customBuffs || [];
      const m = members.find((x) => x.clientId === dmBuffTarget.targetClientId);
      return m?.characterSummary?.customBuffs || m?.characterSheet?.customBuffs || [];
    }
    return [];
  }, [dmBuffTarget, combat.combatants, members]);

  if (role !== 'DM' || !dmBuffTarget) return null;

  const applyBuffToServer = (buff: Omit<CustomBuff, 'id'>) => {
    getSocket().emit(
      'combat:manage-buff',
      {
        action: 'add',
        combatantId: dmBuffTarget.combatantId,
        targetClientId: dmBuffTarget.targetClientId,
        buff,
      },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast(`✨ 已为【${dmBuffTarget.name}】施加【${buff.name}】！`, 'gold');
        } else {
          pushToast(res?.error || '施加 Buff 失败', 'error');
        }
      }
    );
  };

  const handleRemoveBuff = (buffId: string) => {
    getSocket().emit(
      'combat:manage-buff',
      {
        action: 'remove',
        combatantId: dmBuffTarget.combatantId,
        targetClientId: dmBuffTarget.targetClientId,
        buffId,
      },
      (res: { ok: boolean }) => {
        if (res?.ok) {
          pushToast('🧹 已移除该增益/减益', 'info');
        }
      }
    );
  };

  const handleLoadPresetIntoCustom = (preset: Omit<CustomBuff, 'id' | 'sourceName'>) => {
    setName(preset.name);
    setPolarity(preset.polarity || 'buff');
    setAttackBonusExpr(preset.attackBonusExpr || '');
    setSaveBonusExpr(preset.saveBonusExpr || '');
    setCheckBonusExpr(preset.checkBonusExpr || '');
    setAcBonus(preset.acBonus || 0);
    setResistText((preset.resistances || []).join('、'));
    setVulnText((preset.vulnerabilities || []).join('、'));
    setAttackAdvantage(preset.attackAdvantage || '');
    setSaveAdvantage(preset.saveAdvantage || '');
    setDurationMode(preset.durationMode || 'rounds');
    setDurationRounds(preset.durationRounds || 10);
    setNote(preset.note || '');
    setTab('custom');
  };

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      pushToast('请输入自定义 Buff 名称', 'warn');
      return;
    }
    const resistances = resistText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const vulnerabilities = vulnText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    applyBuffToServer({
      name: cleanName,
      polarity,
      attackBonusExpr: attackBonusExpr.trim() || undefined,
      saveBonusExpr: saveBonusExpr.trim() || undefined,
      checkBonusExpr: checkBonusExpr.trim() || undefined,
      acBonus: acBonus !== 0 ? acBonus : undefined,
      resistances: resistances.length > 0 ? resistances : undefined,
      vulnerabilities: vulnerabilities.length > 0 ? vulnerabilities : undefined,
      attackAdvantage: attackAdvantage || undefined,
      saveAdvantage: saveAdvantage || undefined,
      durationMode,
      durationRounds: durationMode === 'rounds' ? Math.max(1, durationRounds) : null,
      note: note.trim() || undefined,
      sourceName: 'DM',
    });
    setName('');
    setAttackBonusExpr('');
    setSaveBonusExpr('');
    setCheckBonusExpr('');
    setAcBonus(0);
    setResistText('');
    setVulnText('');
    setAttackAdvantage('');
    setSaveAdvantage('');
    setNote('');
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setDmBuffTarget(null)}
    >
      <div
        className="fantasy-panel animate-modal-pop flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gold-500/50 bg-obsidian-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700/80 bg-obsidian-900/95 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-gold-400" />
            <h2 className="font-fantasy text-base font-bold text-gold-300">
              DM 增益 / DIY Buff 控制台 · {dmBuffTarget.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setDmBuffTarget(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-2 border-b border-obsidian-800 bg-obsidian-900/60 px-4 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('presets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'presets'
                ? 'bg-gold-500 text-obsidian-950'
                : 'border border-obsidian-700 bg-obsidian-950 text-slate-300 hover:text-gold-300'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            5e 预设 Buff（一键套用）
          </button>
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'custom'
                ? 'bg-purple-500 text-white'
                : 'border border-obsidian-700 bg-obsidian-950 text-slate-300 hover:text-purple-300'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            自定义 DIY Buff（自由配数与轮数）
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Active Buffs Bar */}
          <div className="rounded-xl border border-obsidian-700/80 bg-obsidian-900/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-slate-200">
                当前生效中的增益/减益（{liveBuffs.length}）
              </span>
              {liveBuffs.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await useVttStore.getState().requestConfirm({
                      title: '清空全部 Buff / Debuff？',
                      message: `确定要清除【${dmBuffTarget.name}】身上全部 ${liveBuffs.length} 项增益与减益吗？`,
                      confirmLabel: '确认清空',
                      tone: 'danger',
                    });
                    if (!ok) return;
                    getSocket().emit('combat:manage-buff', {
                      action: 'clear',
                      combatantId: dmBuffTarget.combatantId,
                      targetClientId: dmBuffTarget.targetClientId,
                    });
                    useVttStore.getState().pushToast(`已清空【${dmBuffTarget.name}】的全部增益/减益`, 'info');
                  }}
                  className="text-[11px] text-rose-400 hover:underline"
                >
                  全部清空
                </button>
              )}
            </div>
            {liveBuffs.length === 0 ? (
              <div className="text-[11px] text-slate-500">当前无生效中的自定义 Buff。</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {liveBuffs.map((b) => (
                  <div
                    key={b.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                      b.polarity === 'debuff'
                        ? 'border-purple-500/50 bg-purple-950/50 text-purple-200'
                        : 'border-emerald-500/50 bg-emerald-950/45 text-emerald-200'
                    }`}
                  >
                    <span className="font-bold">{b.name}</span>
                    {b.vulnerabilities && b.vulnerabilities.length > 0 && (
                      <span className="rounded bg-rose-950/70 px-1 py-0.5 text-[10px] text-rose-200">
                        易伤:{b.vulnerabilities.join('/')}
                      </span>
                    )}
                    {b.durationMode === 'rounds' && b.durationRounds ? (
                      <span className="rounded bg-black/40 px-1 py-0.5 font-mono text-[10px] text-gold-300">
                        {b.durationRounds}轮
                      </span>
                    ) : (
                      <span className="rounded bg-black/40 px-1 py-0.5 text-[10px] text-slate-300">
                        {b.durationMode === 'concentration' ? '专注' : '永久'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveBuff(b.id)}
                      title="移除"
                      className="rounded p-0.5 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {tab === 'presets' ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DM_BUFF_PRESETS.map((preset) => (
                <div
                  key={preset.name}
                  className={`flex flex-col justify-between rounded-xl border p-3 ${
                    preset.polarity === 'debuff'
                      ? 'border-purple-500/35 bg-purple-950/20'
                      : 'border-obsidian-700 bg-obsidian-900/85'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-100">{preset.name}</span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] text-gold-300">
                        <Clock className="h-2.5 w-2.5" />
                        {preset.durationRounds} 轮
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{preset.note}</p>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyBuffToServer({ ...preset, sourceName: 'DM' })}
                      className="flex-1 rounded-lg bg-gold-500/90 py-1 font-bold text-obsidian-950 hover:bg-gold-400"
                    >
                      立即施加
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLoadPresetIntoCustom(preset)}
                      className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-slate-300 hover:border-gold-500/50 hover:text-gold-200"
                    >
                      微调参数
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <form onSubmit={handleSubmitCustom} className="space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="sm:col-span-2 space-y-1">
                  <span className="text-[11px] text-slate-400">Buff / 效果名称 *</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="如：女神祝福、狂战魔药、龙威震慑..."
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-100 focus:border-gold-400 focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">性质</span>
                  <select
                    value={polarity}
                    onChange={(e) => setPolarity(e.target.value as 'buff' | 'debuff')}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="buff">✨ 增益 Buff</option>
                    <option value="debuff">🟣 减益 Debuff</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">攻击加骰/加值</span>
                  <input
                    type="text"
                    value={attackBonusExpr}
                    onChange={(e) => setAttackBonusExpr(e.target.value)}
                    placeholder="+1d4 或 +2"
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">豁免加骰/加值</span>
                  <input
                    type="text"
                    value={saveBonusExpr}
                    onChange={(e) => setSaveBonusExpr(e.target.value)}
                    placeholder="+1d4 或 +2"
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">技能/属性检定</span>
                  <input
                    type="text"
                    value={checkBonusExpr}
                    onChange={(e) => setCheckBonusExpr(e.target.value)}
                    placeholder="+1d4 或 +3"
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">临时 AC 加值</span>
                  <input
                    type="number"
                    value={acBonus}
                    onChange={(e) => setAcBonus(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-sky-300"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">攻击优势 / 劣势</span>
                  <select
                    value={attackAdvantage}
                    onChange={(e) =>
                      setAttackAdvantage(e.target.value as '' | 'advantage' | 'disadvantage')
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  >
                    <option value="">不改变</option>
                    <option value="advantage">攻击优势</option>
                    <option value="disadvantage">攻击劣势</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">豁免优势 / 劣势</span>
                  <select
                    value={saveAdvantage}
                    onChange={(e) =>
                      setSaveAdvantage(e.target.value as '' | 'advantage' | 'disadvantage')
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  >
                    <option value="">不改变</option>
                    <option value="advantage">豁免优势</option>
                    <option value="disadvantage">豁免劣势</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">赋予伤害抗性（顿号分隔）</span>
                  <input
                    type="text"
                    value={resistText}
                    onChange={(e) => setResistText(e.target.value)}
                    placeholder="如：火焰、钝击、穿刺"
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-rose-300">赋予伤害易伤（顿号分隔，可与抗性叠加结算）</span>
                  <input
                    type="text"
                    value={vulnText}
                    onChange={(e) => setVulnText(e.target.value)}
                    placeholder="如：雷鸣、冷冻、火焰"
                    className="w-full rounded-lg border border-rose-500/40 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">持续时间模式</span>
                  <select
                    value={durationMode}
                    onChange={(e) =>
                      setDurationMode(e.target.value as 'rounds' | 'permanent' | 'concentration')
                    }
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  >
                    <option value="rounds">⏳ 按战斗轮数自动倒计时</option>
                    <option value="permanent">♾️ 永久（DM 手动移除）</option>
                    <option value="concentration">🔮 专注维持（手动移除）</option>
                  </select>
                </label>
                {durationMode === 'rounds' && (
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">持续轮数（每轮回合开始 -1）</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={durationRounds}
                        onChange={(e) => setDurationRounds(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 font-mono text-gold-300"
                      />
                      {[1, 3, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setDurationRounds(n)}
                          className="rounded border border-obsidian-700 bg-obsidian-900 px-1.5 py-1 text-[10px] text-slate-300 hover:border-gold-400"
                        >
                          {n}轮
                        </button>
                      ))}
                    </div>
                  </label>
                )}
                <label className={durationMode === 'rounds' ? 'space-y-1' : 'sm:col-span-2 space-y-1'}>
                  <span className="text-[11px] text-slate-400">效果备注（可选）</span>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="如：月神祭坛赐福，直至下次长休"
                    className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-100"
                  />
                </label>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-5 py-2 font-bold text-obsidian-950 shadow-gold hover:brightness-110"
                >
                  <Plus className="h-4 w-4" />
                  立即施加自定义 Buff
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
