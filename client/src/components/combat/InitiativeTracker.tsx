import React, { useState } from 'react';
import {
  Dices,
  Heart,
  Plus,
  RotateCcw,
  Shield,
  SkipForward,
  Skull,
  Swords,
  Tag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  calcAbilityMod,
  CONDITION_TAGS,
  HEALTH_TIER_META,
  type Combatant,
  type ConditionTag,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const InitiativeTracker: React.FC = () => {
  const { combat, role, clientId, character } = useVttStore();
  const [showAddMonster, setShowAddMonster] = useState(false);
  const [monsterName, setMonsterName] = useState('哥布林');
  const [monsterHp, setMonsterHp] = useState(7);
  const [monsterAc, setMonsterAc] = useState(15);
  const [monsterInitBonus, setMonsterInitBonus] = useState(2);
  const [conditionMenuId, setConditionMenuId] = useState<string | null>(null);

  const socket = getSocket();

  const handleJoinAsPc = () => {
    const initBonus =
      character.initBonusOverride !== null
        ? character.initBonusOverride
        : calcAbilityMod(character.abilities.dex);
    socket.emit('combat:add-combatant', {
      name: character.name,
      type: 'pc',
      initBonus,
      hp: character.hp.current,
      maxHp: character.hp.max,
      ac: character.ac,
      rollNow: true,
    });
  };

  const handleAddMonster = (e: React.FormEvent) => {
    e.preventDefault();
    if (!monsterName.trim()) return;
    socket.emit('combat:add-combatant', {
      name: monsterName.trim(),
      type: 'monster',
      initBonus: monsterInitBonus,
      hp: monsterHp,
      maxHp: monsterHp,
      ac: monsterAc,
      rollNow: true,
    });
    setShowAddMonster(false);
  };

  const handleToggleCondition = (c: Combatant, tag: ConditionTag) => {
    const exists = c.conditions.includes(tag);
    const next = exists ? c.conditions.filter((t) => t !== tag) : [...c.conditions, tag];
    socket.emit('combat:update-combatant', {
      combatantId: c.id,
      patch: { conditions: next },
    });
  };

  const handleAdjustHp = (c: Combatant, delta: number) => {
    if (c.hp === undefined) return;
    const maxHp = c.maxHp ?? c.hp;
    const nextHp = Math.max(0, Math.min(maxHp + 50, c.hp + delta));
    socket.emit('combat:update-combatant', {
      combatantId: c.id,
      patch: { hp: nextHp },
    });
  };

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Header & Controls */}
      <div className="flex items-center justify-between border-b border-obsidian-700/70 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Swords className="h-4 w-4 text-gold-400" />
          <span className="text-xs font-bold tracking-wide text-gold-300">先攻追踪器</span>
          <span className="rounded bg-obsidian-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            第 {combat.round} 轮
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => socket.emit('combat:roll-initiative', {})}
            title={role === 'DM' ? '全员一键投掷先攻并排序' : '投掷己方先攻'}
            className="rounded-md border border-gold-500/40 bg-gold-500/15 p-1 text-gold-300 hover:bg-gold-500/25"
          >
            <Dices className="h-3.5 w-3.5" />
          </button>
          {role === 'DM' && (
            <>
              <button
                type="button"
                onClick={() => setShowAddMonster((v) => !v)}
                title="添加怪物"
                className="rounded-md border border-crimson-500/50 bg-crimson-900/40 p-1 text-rose-300 hover:bg-crimson-700/50"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => socket.emit('combat:reset', { clearAll: true })}
                title="清空战斗列表"
                className="rounded-md border border-obsidian-700 bg-obsidian-850 p-1 text-slate-400 hover:text-rose-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Action Buttons Row */}
      <div className="flex items-center gap-1.5 border-b border-obsidian-700/50 bg-obsidian-950/60 px-3 py-2">
        <button
          type="button"
          onClick={handleJoinAsPc}
          className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
        >
          <UserPlus className="h-3.5 w-3.5" />
          己方入战并投先攻
        </button>

        {role === 'DM' && (
          <button
            type="button"
            onClick={() => socket.emit('combat:next-turn')}
            disabled={combat.combatants.length === 0}
            className="flex items-center gap-1 rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-bold text-obsidian-950 transition hover:bg-gold-400 disabled:opacity-40"
          >
            <SkipForward className="h-3.5 w-3.5" />
            下一回合
          </button>
        )}
      </div>

      {/* Add Monster Inline Form (DM Only) */}
      {role === 'DM' && showAddMonster && (
        <form
          onSubmit={handleAddMonster}
          className="space-y-2 border-b border-gold-500/30 bg-obsidian-850 p-3 text-xs"
        >
          <div className="font-semibold text-rose-300">添加怪物到先攻</div>
          <input
            type="text"
            value={monsterName}
            onChange={(e) => setMonsterName(e.target.value)}
            placeholder="怪物名称"
            className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-2 py-1 text-slate-100"
          />
          <div className="grid grid-cols-3 gap-1.5">
            <label className="block">
              <span className="text-[10px] text-slate-400">HP</span>
              <input
                type="number"
                value={monsterHp}
                onChange={(e) => setMonsterHp(Number(e.target.value) || 1)}
                className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">AC</span>
              <input
                type="number"
                value={monsterAc}
                onChange={(e) => setMonsterAc(Number(e.target.value) || 10)}
                className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">先攻加值</span>
              <input
                type="number"
                value={monsterInitBonus}
                onChange={(e) => setMonsterInitBonus(Number(e.target.value) || 0)}
                className="w-full rounded border border-obsidian-700 bg-obsidian-950 px-1.5 py-1 font-mono text-slate-100"
              />
            </label>
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowAddMonster(false)}
              className="rounded px-2 py-1 text-slate-400 hover:text-slate-200"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded bg-crimson-500 px-3 py-1 font-semibold text-white hover:bg-rose-500"
            >
              加入并投先攻
            </button>
          </div>
        </form>
      )}

      {/* Combatants List */}
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
        {combat.combatants.length === 0 && (
          <div className="rounded-xl border border-dashed border-obsidian-700 py-8 text-center text-xs text-slate-500">
            尚未进入战斗。
            <br />
            点击上方“己方入战”或从 DM 控制台一键拉入怪物。
          </div>
        )}

        {combat.combatants.map((c, idx) => {
          const isActive = idx === combat.activeTurnIndex;
          const canEdit = role === 'DM' || c.ownerClientId === clientId;
          const isMaskedMonster = role !== 'DM' && c.type === 'monster';
          const tierMeta = HEALTH_TIER_META[c.healthTier] || HEALTH_TIER_META.healthy;

          return (
            <div
              key={c.id}
              className={`rounded-xl border p-2.5 transition ${
                isActive
                  ? 'border-gold-400 bg-gold-500/15 shadow-gold'
                  : 'border-obsidian-700/80 bg-obsidian-850/90'
              }`}
            >
              {/* Top line: Initiative + Name + AC + Delete */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                      isActive
                        ? 'bg-gold-400 text-obsidian-950'
                        : 'bg-obsidian-950 text-gold-300 border border-obsidian-700'
                    }`}
                  >
                    {c.initiative ?? '--'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      {c.type === 'monster' && <Skull className="h-3 w-3 shrink-0 text-rose-400" />}
                      <span className="truncate text-xs font-bold text-slate-100">{c.name}</span>
                    </div>
                    {isActive && (
                      <span className="text-[10px] font-semibold text-gold-300">▶ 当前行动回合</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {!isMaskedMonster && c.ac !== undefined && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      <Shield className="h-2.5 w-2.5 text-sky-400" />
                      {c.ac}
                    </span>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setConditionMenuId(conditionMenuId === c.id ? null : c.id)
                      }
                      title="挂载状态标签"
                      className="rounded p-1 text-slate-400 hover:bg-obsidian-700 hover:text-gold-300"
                    >
                      <Tag className="h-3 w-3" />
                    </button>
                  )}
                  {role === 'DM' && (
                    <button
                      type="button"
                      onClick={() => socket.emit('combat:remove-combatant', { combatantId: c.id })}
                      title="移除"
                      className="rounded p-1 text-slate-500 hover:bg-obsidian-700 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* HP / Masked Health Tier Bar */}
              <div className="mt-2">
                {isMaskedMonster ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">伤势状态</span>
                      <span className={`font-bold ${tierMeta.colorClass}`}>{tierMeta.label}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-obsidian-950">
                      <div
                        className={`h-full transition-all ${tierMeta.barClass}`}
                        style={{ width: `${tierMeta.barPercent}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1 font-mono font-bold text-slate-200">
                        <Heart className="h-3 w-3 text-rose-400" />
                        {c.hp ?? 0} / {c.maxHp ?? 0}
                        {c.tempHp ? <span className="text-sky-300">(+{c.tempHp})</span> : null}
                      </span>
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleAdjustHp(c, -5)}
                            className="rounded bg-crimson-900/70 px-1.5 py-0.5 font-mono text-[10px] text-rose-200 hover:bg-crimson-700"
                          >
                            -5
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustHp(c, -1)}
                            className="rounded bg-crimson-900/70 px-1.5 py-0.5 font-mono text-[10px] text-rose-200 hover:bg-crimson-700"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustHp(c, 1)}
                            className="rounded bg-emerald-900/70 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200 hover:bg-emerald-700"
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustHp(c, 5)}
                            className="rounded bg-emerald-900/70 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200 hover:bg-emerald-700"
                          >
                            +5
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-obsidian-950">
                      <div
                        className={`h-full transition-all ${tierMeta.barClass}`}
                        style={{
                          width: `${Math.min(100, Math.max(0, ((c.hp ?? 0) / Math.max(1, c.maxHp ?? 1)) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Active Condition Tags */}
              {c.conditions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.conditions.map((tag) => (
                    <span
                      key={tag}
                      onClick={() => canEdit && handleToggleCondition(c, tag)}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        tag === '专注'
                          ? 'bg-amber-500/25 text-amber-300 border border-amber-400/40'
                          : 'bg-obsidian-950 text-slate-300 border border-obsidian-700'
                      } ${canEdit ? 'cursor-pointer hover:line-through' : ''}`}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Condition Tag Picker */}
              {conditionMenuId === c.id && canEdit && (
                <div className="mt-2 rounded-lg border border-obsidian-700 bg-obsidian-950 p-2">
                  <div className="mb-1 text-[10px] text-slate-400">点击切换状态标签（带“专注”扣血将自动触发专注检定提醒）：</div>
                  <div className="flex flex-wrap gap-1">
                    {CONDITION_TAGS.map((tag) => {
                      const active = c.conditions.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleToggleCondition(c, tag)}
                          className={`rounded px-1.5 py-0.5 text-[10px] transition ${
                            active
                              ? 'bg-gold-500 text-obsidian-950 font-bold'
                              : 'bg-obsidian-800 text-slate-300 hover:bg-obsidian-700'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
