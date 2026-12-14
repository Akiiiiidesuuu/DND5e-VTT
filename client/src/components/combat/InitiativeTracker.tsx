import React, { useState } from 'react';
import {
  BookOpen,
  Crosshair,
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
  CONDITION_RULES,
  CONDITION_TAGS,
  getCharacterInitBonus5e,
  HEALTH_TIER_META,
  SRD_MONSTERS,
  type Combatant,
  type ConditionTag,
  type MonsterStatBlock,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

export const InitiativeTracker: React.FC = () => {
  const {
    combat,
    role,
    clientId,
    character,
    inspectedMonsterId,
    setInspectedMonsterId,
    selectedTargetIds,
    toggleSelectedTarget,
    pushToast,
  } = useVttStore();
  const [showAddMonster, setShowAddMonster] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState(SRD_MONSTERS[0].id);
  const [monsterName, setMonsterName] = useState(SRD_MONSTERS[0].name);
  const [monsterHp, setMonsterHp] = useState(SRD_MONSTERS[0].hp);
  const [monsterAc, setMonsterAc] = useState(SRD_MONSTERS[0].ac);
  const [monsterInitBonus, setMonsterInitBonus] = useState(SRD_MONSTERS[0].initBonus);
  const [conditionMenuId, setConditionMenuId] = useState<string | null>(null);

  const socket = getSocket();

  const isMyPcInCombat = combat.combatants.some(
    (c) => c.type === 'pc' && c.ownerClientId === clientId
  );

  const handleJoinAsPc = () => {
    const initBonus = getCharacterInitBonus5e(character);
    socket.emit('combat:add-combatant', {
      name: character.name,
      type: 'pc',
      initBonus,
      hp: character.hp.current,
      maxHp: character.hp.max,
      ac: character.ac,
      speed: character.speed,
      rollNow: true,
    });
  };

  const handleAddMonster = (e: React.FormEvent) => {
    e.preventDefault();
    if (!monsterName.trim()) return;
    const preset: MonsterStatBlock | undefined = SRD_MONSTERS.find(
      (m) => m.id === selectedPresetId
    );
    socket.emit('combat:add-combatant', {
      name: monsterName.trim(),
      type: 'monster',
      initBonus: monsterInitBonus,
      hp: monsterHp,
      maxHp: monsterHp,
      ac: monsterAc,
      speed: preset?.speed || 30,
      rollNow: true,
      statBlock: preset
        ? {
            ...preset,
            name: monsterName.trim(),
            hp: monsterHp,
            ac: monsterAc,
            initBonus: monsterInitBonus,
          }
        : undefined,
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
            {combat.activeTurnIndex < 0 && combat.combatants.length > 0
              ? '备战中'
              : `第 ${combat.round} 轮`}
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
      <div className="flex flex-wrap items-center gap-1.5 border-b border-obsidian-700/50 bg-obsidian-950/60 px-3 py-2">
        {role === 'PL' ? (
          <button
            type="button"
            onClick={handleJoinAsPc}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {isMyPcInCombat ? '重投己方先攻' : '己方入战并投先攻'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              socket.emit(
                'combat:add-all-online-pcs',
                {},
                (res: { ok: boolean; addedCount?: number }) => {
                  if (res?.ok) {
                    pushToast(
                      res.addedCount
                        ? `✅ 已将 ${res.addedCount} 名在线 PL 拉入先攻表并投先攻！`
                        : '所有在线 PL 已在先攻列表中',
                      'gold'
                    );
                  }
                }
              );
            }}
            title="将房间内所有尚未入战的在线 PL 角色一键拉入先攻表并掷先攻"
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
          >
            <UserPlus className="h-3.5 w-3.5" />
            一键拉全体 PL 入战
          </button>
        )}

        {role === 'DM' && (
          <button
            type="button"
            onClick={() => socket.emit('combat:next-turn')}
            disabled={combat.combatants.length === 0}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold text-obsidian-950 transition disabled:opacity-40 ${
              combat.activeTurnIndex < 0
                ? 'bg-emerald-400 hover:bg-emerald-300'
                : 'bg-gold-500 hover:bg-gold-400'
            }`}
          >
            <SkipForward className="h-3.5 w-3.5" />
            {combat.activeTurnIndex < 0 ? '开始战斗' : '下一回合'}
          </button>
        )}
      </div>

      {/* DM Dead-Monster Cleanup / All-Monsters-Dead Victory Bar */}
      {role === 'DM' &&
        combat.combatants.length > 0 &&
        (() => {
          const monsters = combat.combatants.filter((c) => c.type === 'monster');
          const deadMonsters = monsters.filter((m) => (m.hp ?? 0) <= 0);
          const allMonstersDead = monsters.length > 0 && deadMonsters.length === monsters.length;
          if (deadMonsters.length === 0 && combat.activeTurnIndex < 0) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-obsidian-700/60 bg-obsidian-950/80 px-3 py-1.5 text-[11px]">
              {allMonstersDead ? (
                <span className="font-bold text-emerald-300">🎉 敌方已全灭！</span>
              ) : deadMonsters.length > 0 ? (
                <span className="text-slate-400">阵亡尸体：{deadMonsters.length}</span>
              ) : (
                <span className="text-slate-500">战斗进行中</span>
              )}
              <div className="flex items-center gap-1">
                {deadMonsters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => socket.emit('combat:clear-dead-monsters', { removeTokens: true })}
                    className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                  >
                    🧹 清理尸体
                  </button>
                )}
                {combat.activeTurnIndex >= 0 && (
                  <button
                    type="button"
                    onClick={() => socket.emit('combat:end-combat', { removeDeadTokens: true })}
                    className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                  >
                    🏁 结束战斗
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {/* Add Monster Inline Form (DM Only) */}
      {role === 'DM' && showAddMonster && (
        <form
          onSubmit={handleAddMonster}
          className="space-y-2 border-b border-gold-500/30 bg-obsidian-850 p-3 text-xs"
        >
          <div className="font-semibold text-rose-300">从 5e 怪物图鉴或自定义添加</div>
          <select
            value={selectedPresetId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedPresetId(id);
              const preset = SRD_MONSTERS.find((m) => m.id === id);
              if (preset) {
                setMonsterName(preset.name);
                setMonsterHp(preset.hp);
                setMonsterAc(preset.ac);
                setMonsterInitBonus(preset.initBonus);
              }
            }}
            className="w-full rounded border border-gold-500/40 bg-obsidian-950 px-2 py-1.5 text-gold-200"
          >
            {SRD_MONSTERS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}（CR {m.cr} · HP {m.hp} · AC {m.ac}）
              </option>
            ))}
            <option value="">自定义空白怪物...</option>
          </select>
          <input
            type="text"
            value={monsterName}
            onChange={(e) => setMonsterName(e.target.value)}
            placeholder="怪物名称（如：哥布林弓手 A）"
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
                      <span
                        className={`truncate text-xs font-bold ${
                          c.type === 'monster' && (c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0))
                            ? 'text-slate-500 line-through'
                            : 'text-slate-100'
                        }`}
                      >
                        {c.name}
                      </span>
                      {c.type === 'monster' &&
                        (c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0)) && (
                          <span className="rounded bg-obsidian-950 px-1 py-0.5 text-[9px] font-bold text-rose-400">
                            阵亡
                          </span>
                        )}
                    </div>
                    {isActive && (
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-gold-300">
                        <span>▶ 当前行动</span>
                        {c.turnEconomy && (
                          <span className="font-mono text-[9px] text-slate-300">
                            <span className={c.turnEconomy.actions > 0 ? 'text-emerald-400' : 'text-slate-600'}>●</span>
                            <span className={c.turnEconomy.bonusActions > 0 ? 'text-amber-400' : 'text-slate-600'}>▲</span>
                            <span className={c.turnEconomy.reactions > 0 ? 'text-purple-400' : 'text-slate-600'}>◆</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => toggleSelectedTarget(c.id, e.shiftKey)}
                    title={
                      selectedTargetIds.includes(c.id)
                        ? '取消目标锁定（Shift+点击可增删多目标 AoE）'
                        : '锁定为当前目标（Shift+点击可多选 AoE 目标）'
                    }
                    className={`rounded p-1 transition ${
                      selectedTargetIds.includes(c.id)
                        ? 'bg-crimson-700 text-white ring-1 ring-rose-300'
                        : 'text-slate-400 hover:bg-obsidian-700 hover:text-rose-300'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                  </button>
                  {role === 'DM' && c.type === 'monster' && (
                    <button
                      type="button"
                      onClick={() =>
                        setInspectedMonsterId(inspectedMonsterId === c.id ? null : c.id)
                      }
                      title="展开怪物完整属性/豁免/技能与动作数据卡"
                      className={`rounded p-1 transition ${
                        inspectedMonsterId === c.id
                          ? 'bg-crimson-700 text-rose-100'
                          : 'text-rose-300 hover:bg-obsidian-700 hover:text-gold-300'
                      }`}
                    >
                      <BookOpen className="h-3 w-3" />
                    </button>
                  )}
                  {!isMaskedMonster && c.ac !== undefined && (
                    <span
                      title={c.tempAcBonus ? `基础 AC ${c.ac} + 临时 AC ${c.tempAcBonus}` : `护甲等级 AC ${c.ac}`}
                      className="inline-flex items-center gap-0.5 rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                    >
                      <Shield className="h-2.5 w-2.5 text-sky-400" />
                      {c.ac + (c.tempAcBonus || 0)}
                      {c.tempAcBonus ? (
                        <span className="text-gold-300">(+{c.tempAcBonus})</span>
                      ) : null}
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
                      title={`${CONDITION_RULES[tag]?.summary || tag}${canEdit ? '（点击移除）' : ''}`}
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
                  <div className="mb-1 text-[10px] text-slate-400">
                    悬停查看状态详情，点击切换（专注受创自动提醒，失能自动打断专注）：
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {CONDITION_TAGS.map((tag) => {
                      const active = c.conditions.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          title={CONDITION_RULES[tag]?.summary || tag}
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
