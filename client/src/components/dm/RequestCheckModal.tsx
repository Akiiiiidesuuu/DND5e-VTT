import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BellRing, Check, Dices, EyeOff, Users, X } from 'lucide-react';
import {
  ABILITY_LIST,
  CONDITION_TAGS,
  SKILL_LIST,
  type AbilityKey,
  type CheckKind,
  type ConditionTag,
  type SkillKey,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const RequestCheckModal: React.FC = () => {
  const { requestCheckModalOpen, setRequestCheckModalOpen, members, role, pushToast } =
    useVttStore(
      useShallow((s) => ({
        requestCheckModalOpen: s.requestCheckModalOpen,
        setRequestCheckModalOpen: s.setRequestCheckModalOpen,
        members: s.members,
        role: s.role,
        pushToast: s.pushToast,
      }))
    );

  const [targetMode, setTargetMode] = useState<'all' | 'specific'>('all');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);
  const [checkKind, setCheckKind] = useState<CheckKind>('skill');
  const [skillKey, setSkillKey] = useState<SkillKey>('perception');
  const [abilityKey, setAbilityKey] = useState<AbilityKey>('dex');
  const [dcText, setDcText] = useState('12');
  const [hideDc, setHideDc] = useState(false);
  const [reason, setReason] = useState('');
  const [onFailCondition, setOnFailCondition] = useState<ConditionTag | ''>('');
  const [onSuccessRemoveCondition, setOnSuccessRemoveCondition] = useState<ConditionTag | ''>('');

  if (!requestCheckModalOpen || role !== 'DM') return null;

  const plMembers = members.filter((m) => m.role === 'PL');

  const toggleTarget = (cid: string) => {
    setSelectedClientIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
    );
  };

  const computeLabel = (): string => {
    if (checkKind === 'skill') {
      const sk = SKILL_LIST.find((s) => s.key === skillKey);
      return `${sk?.label || '技能'}检定`;
    }
    const ab = ABILITY_LIST.find((a) => a.key === abilityKey);
    return checkKind === 'save' ? `${ab?.label || '属性'}豁免` : `${ab?.label || '属性'}检定`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (targetMode === 'specific' && selectedClientIds.length === 0) {
      pushToast('请至少选择一名目标玩家', 'warn');
      return;
    }

    const parsedDc = dcText.trim() ? parseInt(dcText.trim(), 10) : undefined;
    getSocket().emit('dm:request-check', {
      targetClientIds: targetMode === 'all' ? 'all' : selectedClientIds,
      checkKind,
      skillKey: checkKind === 'skill' ? skillKey : undefined,
      abilityKey: checkKind !== 'skill' ? abilityKey : undefined,
      label: computeLabel(),
      dc: Number.isFinite(parsedDc) ? parsedDc : undefined,
      hideDc,
      reason: reason.trim() || undefined,
      onFailCondition: onFailCondition || undefined,
      onSuccessRemoveCondition: onSuccessRemoveCondition || undefined,
    });

    pushToast(`已向玩家发起【${computeLabel()}】点名检定！`, 'gold');
    setRequestCheckModalOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => setRequestCheckModalOpen(false)}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="fantasy-panel w-full max-w-lg rounded-2xl p-5 shadow-2xl space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-gold-500/30 pb-3">
          <div className="flex items-center gap-2 text-gold-300">
            <BellRing className="h-5 w-5" />
            <h3 className="font-fantasy text-base font-bold">
              DM 发起点名检定（PL 自动按人物卡算加值）
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setRequestCheckModalOpen(false)}
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Target Players */}
        <div className="space-y-2">
          <label className="block font-bold text-slate-300">1. 选择点名对象</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTargetMode('all')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 font-semibold transition ${
                targetMode === 'all'
                  ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              全体玩家（PL）
            </button>
            <button
              type="button"
              onClick={() => setTargetMode('specific')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 font-semibold transition ${
                targetMode === 'specific'
                  ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400'
              }`}
            >
              指定单个或多个玩家
            </button>
          </div>

          {targetMode === 'specific' && (
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-obsidian-700 bg-obsidian-950 p-2.5">
              {plMembers.length === 0 ? (
                <span className="text-slate-500">当前房间内暂无 PL 玩家加入</span>
              ) : (
                plMembers.map((m) => {
                  const selected = selectedClientIds.includes(m.clientId);
                  return (
                    <button
                      key={m.clientId}
                      type="button"
                      onClick={() => toggleTarget(m.clientId)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition ${
                        selected
                          ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                          : 'border-obsidian-700 bg-obsidian-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                      {m.characterSummary?.name || m.nickname}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Check Type */}
        <div className="space-y-2">
          <label className="block font-bold text-slate-300">2. 选择检定项目（PL 端自动算熟练/专精）</label>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-obsidian-700 bg-obsidian-950 p-1">
            {(
              [
                ['skill', '18 项技能检定'],
                ['save', '6 项豁免检定'],
                ['ability', '6 项属性检定'],
              ] as const
            ).map(([k, text]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCheckKind(k)}
                className={`rounded-lg py-1.5 font-semibold transition ${
                  checkKind === k
                    ? 'bg-gold-500/20 text-gold-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {text}
              </button>
            ))}
          </div>

          {checkKind === 'skill' ? (
            <select
              value={skillKey}
              onChange={(e) => setSkillKey(e.target.value as SkillKey)}
              className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100 focus:border-gold-500 focus:outline-none"
            >
              {SKILL_LIST.map((sk) => (
                <option key={sk.key} value={sk.key}>
                  {sk.label}（关联属性：{ABILITY_LIST.find((a) => a.key === sk.ability)?.label}）
                </option>
              ))}
            </select>
          ) : (
            <select
              value={abilityKey}
              onChange={(e) => setAbilityKey(e.target.value as AbilityKey)}
              className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-sm text-slate-100 focus:border-gold-500 focus:outline-none"
            >
              {ABILITY_LIST.map((ab) => (
                <option key={ab.key} value={ab.key}>
                  {ab.label} ({ab.short}) {checkKind === 'save' ? '豁免' : '检定'}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* DC & Reason */}
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-slate-400">难度 DC（可留空）</label>
            <input
              type="number"
              min={1}
              max={35}
              value={dcText}
              onChange={(e) => setDcText(e.target.value)}
              placeholder="如 12"
              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-2 font-mono text-sm text-gold-300"
            />
          </div>
          <div className="col-span-2">
            <label className="mb-1 block text-slate-400">检定说明 / 剧情触发原因（可选）</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：察觉灌木丛中的伏兵 / 躲避洞口套索陷阱"
              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-2.5 py-2 text-slate-100"
            />
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-slate-300">
          <input
            type="checkbox"
            checked={hideDc}
            onChange={(e) => setHideDc(e.target.checked)}
            className="accent-gold-400"
          />
          <EyeOff className="h-3.5 w-3.5 text-purple-300" />
          向玩家隐藏具体 DC 数值（仅自动判定成功 / 失败）
        </label>

        {/* Optional Auto-Condition Hook */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-obsidian-700 bg-obsidian-950/70 p-3">
          <div>
            <label className="mb-1 block text-[11px] text-rose-300">失败时自动挂载状态（可选）</label>
            <select
              value={onFailCondition}
              onChange={(e) => setOnFailCondition(e.target.value as ConditionTag | '')}
              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-200"
            >
              <option value="">不自动挂载</option>
              {CONDITION_TAGS.map((t) => (
                <option key={t} value={t}>
                  陷入【{t}】
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-emerald-300">成功时自动解除状态（可选）</label>
            <select
              value={onSuccessRemoveCondition}
              onChange={(e) => setOnSuccessRemoveCondition(e.target.value as ConditionTag | '')}
              className="w-full rounded-lg border border-obsidian-700 bg-obsidian-900 px-2 py-1.5 text-slate-200"
            >
              <option value="">不自动解除</option>
              {CONDITION_TAGS.map((t) => (
                <option key={t} value={t}>
                  解除【{t}】
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setRequestCheckModalOpen(false)}
            className="rounded-lg px-3 py-2 text-slate-400 hover:text-white"
          >
            取消
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-gold-600 to-gold-500 px-4 py-2 font-bold text-obsidian-950 shadow-gold hover:brightness-110"
          >
            <Dices className="h-4 w-4" />
            发送点名检定
          </button>
        </div>
      </form>
    </div>
  );
};
