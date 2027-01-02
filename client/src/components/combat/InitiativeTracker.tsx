import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookOpen,
  Crosshair,
  Dices,
  Eye,
  EyeOff,
  Heart,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Shield,
  SkipForward,
  Skull,
  Sliders,
  Sparkles,
  Swords,
  Tag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  CONDITION_RULES,
  CONDITION_TAGS,
  evaluateCustomBuffModifiers5e,
  FACTION_META,
  getCharacterInitBonus5e,
  getEffectiveFaction,
  HEALTH_TIER_META,
  isCombatantHostileToParty,
  type Combatant,
  type ConditionTag,
  type FactionType,
} from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { FloatingPortalMenu } from '../common/FloatingPortalMenu';

export const InitiativeTracker: React.FC = () => {
  const {
    combat,
    battleMap,
    role,
    clientId,
    character,
    characterBuilt,
    setActiveTab,
    inspectedMonsterId,
    setInspectedMonsterId,
    selectedTargetIds,
    toggleSelectedTarget,
    setBestiaryModalOpen,
    setDmOverrideTargetId,
    setDmBuffTarget,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      combat: s.combat,
      battleMap: s.battleMap,
      role: s.role,
      clientId: s.clientId,
      character: s.character,
      characterBuilt: s.characterBuilt,
      setActiveTab: s.setActiveTab,
      inspectedMonsterId: s.inspectedMonsterId,
      setInspectedMonsterId: s.setInspectedMonsterId,
      selectedTargetIds: s.selectedTargetIds,
      toggleSelectedTarget: s.toggleSelectedTarget,
      setBestiaryModalOpen: s.setBestiaryModalOpen,
      setDmOverrideTargetId: s.setDmOverrideTargetId,
      setDmBuffTarget: s.setDmBuffTarget,
      pushToast: s.pushToast,
    }))
  );
  const [conditionMenuId, setConditionMenuId] = useState<string | null>(null);
  const [actionMenuState, setActionMenuState] = useState<{
    combatantId: string;
    anchorEl: HTMLElement;
  } | null>(null);
  const [surpriseMenuOpen, setSurpriseMenuOpen] = useState(false);
  const surpriseBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!conditionMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-init-cond-menu]')) {
        setConditionMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConditionMenuId(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [conditionMenuId]);

  const socket = getSocket();

  const isMyPcInCombat = combat.combatants.some(
    (c) => c.type === 'pc' && c.ownerClientId === clientId
  );

  const handleJoinAsPc = () => {
    if (role === 'PL' && !characterBuilt) {
      pushToast('🧙 请先通过「引导车卡向导」创建你的人物卡后再加入战斗！', 'warn');
      setActiveTab('character');
      return;
    }
    const initBonus = getCharacterInitBonus5e(character);
    socket.emit('combat:add-combatant', {
      name: character.name,
      type: 'pc',
      initBonus,
      hp: character.hp.current,
      maxHp: character.hp.max,
      ac: character.ac,
      speed: character.wildShapeForm?.speed ?? character.speed,
      wildShapeForm: character.wildShapeForm ?? null,
      rollNow: true,
    });
  };

  const handleToggleCondition = (c: Combatant, tag: ConditionTag) => {
    const exists = c.conditions.includes(tag);
    const next = exists ? c.conditions.filter((t) => t !== tag) : [...c.conditions, tag];
    socket.emit('combat:update-combatant', {
      combatantId: c.id,
      patch: tag === '受惊' ? { conditions: next, surprised: !exists } : { conditions: next },
    });
  };

  const handleSetSurprised = (c: Combatant, value: boolean) => {
    const nextConds = value
      ? Array.from(new Set([...c.conditions, '受惊' as ConditionTag]))
      : c.conditions.filter((t) => t !== '受惊');
    socket.emit('combat:update-combatant', {
      combatantId: c.id,
      patch: { surprised: value, conditions: nextConds },
    });
  };

  const handleAdjustHp = (c: Combatant, delta: number) => {
    if (c.hp === undefined) return;
    const maxHp = c.maxHp ?? c.hp;
    const ceiling = Math.max(maxHp, c.hp);
    const nextHp = Math.max(0, delta > 0 ? Math.min(ceiling, c.hp + delta) : c.hp + delta);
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
            {!combat.inCombat && combat.activeTurnIndex < 0 && combat.combatants.length > 0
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
                onClick={() => setBestiaryModalOpen(true)}
                title="打开 5e 怪物与 NPC 图鉴召唤台"
                className="rounded-md border border-crimson-500/50 bg-crimson-900/40 p-1 text-rose-300 hover:bg-crimson-700/50"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await useVttStore.getState().requestConfirm({
                    title: '清空当前战斗先攻表？',
                    message: '此操作将移除先攻表中的全部参战单位并重置轮次，且不可撤销。',
                    confirmLabel: '确认清空',
                    tone: 'danger',
                  });
                  if (ok) socket.emit('combat:reset', { clearAll: true });
                }}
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

        {role === 'DM' && combat.combatants.length > 0 && (combat.activeTurnIndex < 0 || combat.round <= 1) && (
          <>
            <button
              ref={surpriseBtnRef}
              type="button"
              onClick={() => setSurpriseMenuOpen((v) => !v)}
              title="突袭受惊配置：勾选首轮受惊的怪物或玩家（受惊单位首轮无法行动且无法反应，警觉专长自动免疫）"
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${
                combat.combatants.some((c) => c.surprised || c.conditions.includes('受惊'))
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-obsidian-700 bg-obsidian-900 text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
              }`}
            >
              ⚡ 受惊 ▾
            </button>
            <FloatingPortalMenu
              open={surpriseMenuOpen}
              anchorEl={surpriseBtnRef.current}
              onClose={() => setSurpriseMenuOpen(false)}
              width={230}
              align="left"
              className="p-2 space-y-1.5"
            >
              <div className="flex items-center justify-between border-b border-obsidian-800 pb-1 text-[11px] font-bold text-amber-300">
                <span>⚡ 首轮突袭受惊名单</span>
                <button
                  type="button"
                  onClick={() => combat.combatants.forEach((c) => handleSetSurprised(c, false))}
                  className="text-[10px] font-normal text-slate-400 hover:text-rose-300"
                >
                  全部清除
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() =>
                    combat.combatants
                      .filter((c) => c.type === 'monster')
                      .forEach((c) => handleSetSurprised(c, true))
                  }
                  className="rounded bg-crimson-900/50 px-2 py-1 text-[10px] font-bold text-rose-200 hover:bg-crimson-800/60"
                >
                  全敌受惊
                </button>
                <button
                  type="button"
                  onClick={() =>
                    combat.combatants
                      .filter((c) => c.type === 'pc')
                      .forEach((c) => handleSetSurprised(c, true))
                  }
                  className="rounded bg-amber-900/50 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-800/60"
                >
                  全 PL 受惊
                </button>
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto pt-0.5">
                {combat.combatants.map((c) => {
                  const isSurp = Boolean(c.surprised || c.conditions.includes('受惊'));
                  return (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 hover:bg-obsidian-800"
                    >
                      <span className="flex items-center gap-1.5 truncate text-slate-200">
                        <input
                          type="checkbox"
                          checked={isSurp}
                          onChange={(e) => handleSetSurprised(c, e.target.checked)}
                          className="accent-amber-400"
                        />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="text-[9px] text-slate-400">
                        {c.type === 'pc' ? 'PL' : '敌'}
                      </span>
                    </label>
                  );
                })}
              </div>
            </FloatingPortalMenu>
          </>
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

      {/* DM Dead-Monster Cleanup / Batch Reveal / All-Monsters-Dead Victory Bar */}
      {role === 'DM' &&
        (combat.combatants.length > 0 || (battleMap?.tokens || []).some((t) => t.isHidden)) &&
        (() => {
          const monsters = combat.combatants.filter((c) => c.type === 'monster');
          const deadMonsters = monsters.filter((m) => (m.hp ?? 0) <= 0);
          const allMonstersDead = monsters.length > 0 && deadMonsters.length === monsters.length;
          const hiddenCount = new Set([
            ...combat.combatants.filter((c) => c.isHidden).map((c) => c.name),
            ...(battleMap?.tokens || []).filter((t) => t.isHidden).map((t) => t.name),
          ]).size;
          if (deadMonsters.length === 0 && hiddenCount === 0 && combat.activeTurnIndex < 0) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-obsidian-700/60 bg-obsidian-950/80 px-3 py-1.5 text-[11px]">
              {allMonstersDead ? (
                <span className="font-bold text-emerald-300">🎉 敌方已全灭！</span>
              ) : deadMonsters.length > 0 ? (
                <span className="text-slate-400">阵亡尸体：{deadMonsters.length}</span>
              ) : hiddenCount > 0 ? (
                <span className="text-purple-300">隐藏单位：{hiddenCount}</span>
              ) : (
                <span className="text-slate-500">战斗进行中</span>
              )}
              <div className="flex flex-wrap items-center gap-1">
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      socket.emit(
                        'combat:reveal-all-hidden',
                        {},
                        (res?: { ok: boolean; revealedCount: number }) => {
                          if (res?.ok && res.revealedCount > 0) {
                            pushToast(`👁️ 已一键显形 ${res.revealedCount} 个隐藏单位！`, 'gold');
                          }
                        }
                      )
                    }
                    title="一键显形当前地图与先攻表中的所有隐藏怪物/NPC"
                    className="rounded-md border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-200 hover:bg-purple-500/35"
                  >
                    👁️ 显形全部 ({hiddenCount})
                  </button>
                )}
                {deadMonsters.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await useVttStore.getState().requestConfirm({
                        title: `清理 ${deadMonsters.length} 名已阵亡怪物？`,
                        message: '将从先攻表与战棋地图中移除所有 0 HP 阵亡怪物，确认继续吗？',
                        confirmLabel: '确认清理',
                        tone: 'danger',
                      });
                      if (ok) socket.emit('combat:clear-dead-monsters', { removeTokens: true });
                    }}
                    className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                  >
                    🧹 清理尸体
                  </button>
                )}
                {combat.activeTurnIndex >= 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await useVttStore.getState().requestConfirm({
                        title: '结束当前战斗？',
                        message: '将清空先攻表、退出战斗模式并清理地图上的阵亡怪物棋子，确认结束战斗吗？',
                        confirmLabel: '确认结束战斗',
                        tone: 'danger',
                      });
                      if (ok) {
                        socket.emit('combat:end-combat', { removeDeadTokens: true });
                      }
                    }}
                    className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                  >
                    🏁 结束战斗
                  </button>
                )}
              </div>
            </div>
          );
        })()}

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
          const isMaskedMonster = role !== 'DM' && isCombatantHostileToParty(c);
          const effFaction = getEffectiveFaction(c);
          const factionMeta = FACTION_META[effFaction];
          const tierMeta = HEALTH_TIER_META[c.healthTier] || HEALTH_TIER_META.healthy;

          return (
            <div
              key={c.id}
              className={`rounded-xl border p-2.5 transition-all duration-200 ${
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
                    <div className="flex flex-wrap items-center gap-1">
                      {isCombatantHostileToParty(c) && <Skull className="h-3 w-3 shrink-0 text-rose-400" />}
                      {role === 'DM' && c.type !== 'pc' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setInspectedMonsterId(inspectedMonsterId === c.id ? null : c.id)
                          }
                          title="点击直接切换查阅该怪物/NPC 数据卡与动作面板"
                          className={`truncate text-left text-xs font-bold transition hover:text-gold-300 ${
                            inspectedMonsterId === c.id
                              ? 'text-gold-300 underline decoration-gold-400/70'
                              : c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0)
                                ? 'text-slate-500 line-through'
                                : 'text-slate-100'
                          }`}
                        >
                          {c.name}
                        </button>
                      ) : (
                        <span
                          className={`truncate text-xs font-bold ${
                            c.type !== 'pc' && (c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0))
                              ? 'text-slate-500 line-through'
                              : 'text-slate-100'
                          }`}
                        >
                          {c.name}
                        </span>
                      )}
                      {(c.type !== 'pc' || effFaction !== 'ally') && (
                        <span
                          title={`当前阵营：${factionMeta.label}${c.factionGroup ? `（${c.factionGroup}）` : ''}`}
                          className={`rounded border px-1 py-0.5 text-[9px] font-bold ${factionMeta.badgeClass}`}
                        >
                          {factionMeta.emoji}
                          {factionMeta.label}
                        </span>
                      )}
                      {c.type !== 'pc' &&
                        (c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0)) && (
                          <span
                            className={`rounded bg-obsidian-950 px-1 py-0.5 text-[9px] font-bold ${
                              c.knockedOut ? 'text-amber-300' : 'text-rose-400'
                            }`}
                          >
                            {c.knockedOut ? '💫 击昏' : '阵亡'}
                          </span>
                        )}
                      {(c.surprised || c.conditions.includes('受惊')) && (
                        <span
                          title="受惊：首轮无法移动/行动且首轮结束前无法使用反应"
                          className="rounded border border-amber-400/50 bg-amber-950/75 px-1 py-0.5 text-[9px] font-bold text-amber-200"
                        >
                          ⚡受惊
                        </span>
                      )}
                      {c.slowedActive && (
                        <span
                          title="缓慢术：AC-2、敏豁-2、移速减半、动作与附赠二选一且禁用反应"
                          className="rounded border border-sky-400/50 bg-sky-950/75 px-1 py-0.5 text-[9px] font-bold text-sky-200"
                        >
                          🐢缓慢
                        </span>
                      )}
                      {c.banished && (
                        <span
                          title="放逐术：位于异位面且失能"
                          className="rounded border border-purple-400/50 bg-purple-950/75 px-1 py-0.5 text-[9px] font-bold text-purple-200"
                        >
                          🌀放逐
                        </span>
                      )}
                      {c.swallowedBy && (
                        <span
                          title={`被【${c.swallowedBy.name}】吞咽中`}
                          className="rounded border border-rose-400/50 bg-crimson-950/80 px-1 py-0.5 text-[9px] font-bold text-rose-200"
                        >
                          🐊被吞咽
                        </span>
                      )}
                      {role === 'DM' && c.isHidden && (
                        <button
                          type="button"
                          onClick={() =>
                            socket.emit('combat:update-combatant', {
                              combatantId: c.id,
                              patch: { isHidden: false },
                            })
                          }
                          title="点击立即对所有玩家显形（同步显形地图棋子）"
                          className="rounded border border-purple-500/60 bg-purple-950/80 px-1 py-0.5 text-[9px] font-bold text-purple-200 transition hover:border-emerald-400 hover:bg-emerald-900/60 hover:text-emerald-200"
                        >
                          👁️ 隐藏中
                        </button>
                      )}
                      {c.cover && c.cover !== 'none' && (
                        <span
                          title={
                            c.cover === 'total'
                              ? '全身掩体（无法被攻击或法术直接指定为目标）'
                              : c.cover === 'three_quarters'
                                ? '四分之三掩体 (+5 AC/敏豁)'
                                : '半掩体 (+2 AC/敏豁)'
                          }
                          className="rounded bg-sky-950/70 px-1 py-0.5 text-[9px] font-bold text-sky-300"
                        >
                          {c.cover === 'total' ? '🛡️全掩' : c.cover === 'three_quarters' ? '🏰+5' : '🧱+2'}
                        </span>
                      )}
                      {(c.exhaustion || 0) > 0 && (
                        <span className="rounded bg-orange-950/70 px-1 py-0.5 text-[9px] font-bold text-orange-300">
                          😵L{c.exhaustion}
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
                  {role === 'DM' && c.type !== 'pc' && (
                    <button
                      type="button"
                      onClick={() =>
                        setInspectedMonsterId(inspectedMonsterId === c.id ? null : c.id)
                      }
                      title={
                        inspectedMonsterId === c.id
                          ? '关闭怪物数据卡查阅'
                          : '一键查看怪物/NPC 数据卡与动作面板'
                      }
                      className={`rounded p-1 transition ${
                        inspectedMonsterId === c.id
                          ? 'bg-crimson-700 text-rose-100 ring-1 ring-rose-300'
                          : 'text-slate-400 hover:bg-obsidian-700 hover:text-rose-300'
                      }`}
                    >
                      <BookOpen className="h-3 w-3" />
                    </button>
                  )}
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
                  {!isMaskedMonster && c.ac !== undefined && (() => {
                    const buffAc = evaluateCustomBuffModifiers5e(c.customBuffs).acBonus;
                    const totalTempAc = (c.tempAcBonus || 0) + buffAc;
                    return (
                      <span
                        title={totalTempAc ? `基础 AC ${c.ac} ${totalTempAc >= 0 ? `+${totalTempAc}` : totalTempAc}` : `护甲等级 AC ${c.ac}`}
                        className="inline-flex items-center gap-0.5 rounded bg-obsidian-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                      >
                        <Shield className="h-2.5 w-2.5 text-sky-400" />
                        {c.ac + totalTempAc}
                        {totalTempAc !== 0 ? (
                          <span className="text-gold-300">
                            ({totalTempAc > 0 ? `+${totalTempAc}` : totalTempAc})
                          </span>
                        ) : null}
                      </span>
                    );
                  })()}
                  {canEdit && (
                    <button
                      type="button"
                      data-init-cond-menu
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
                    <div className="relative" data-init-action-menu>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const anchorEl = e.currentTarget;
                          setActionMenuState((prev) =>
                            prev?.combatantId === c.id
                              ? null
                              : { combatantId: c.id, anchorEl }
                          );
                        }}
                        title="更多 DM 场控操作（隐身/受惊/Buff/裁决/怪物卡/移除）"
                        className={`rounded p-1 transition ${
                          actionMenuState?.combatantId === c.id
                            ? 'bg-gold-500/25 text-gold-200'
                            : 'text-slate-400 hover:bg-obsidian-700 hover:text-gold-300'
                        }`}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <FloatingPortalMenu
                        open={actionMenuState?.combatantId === c.id}
                        anchorEl={actionMenuState?.combatantId === c.id ? actionMenuState.anchorEl : null}
                        onClose={() => setActionMenuState(null)}
                        width={172}
                      >
                        {(c.type === 'monster' || c.type === 'npc') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                socket.emit('combat:update-combatant', {
                                  combatantId: c.id,
                                  patch: { isHidden: !c.isHidden },
                                });
                                setActionMenuState(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-slate-200 hover:bg-obsidian-800"
                            >
                              {c.isHidden ? (
                                <Eye className="h-3.5 w-3.5 text-sky-300" />
                              ) : (
                                <EyeOff className="h-3.5 w-3.5 text-purple-300" />
                              )}
                              {c.isHidden ? '对玩家显形' : '对玩家隐藏'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedMonsterId(inspectedMonsterId === c.id ? null : c.id);
                                setActionMenuState(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-rose-200 hover:bg-obsidian-800"
                            >
                              <BookOpen className="h-3.5 w-3.5 text-rose-300" />
                              怪物数据卡
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const hasSurp = c.conditions.includes('受惊' as ConditionTag);
                            const nextConds = hasSurp
                              ? c.conditions.filter((t) => t !== ('受惊' as ConditionTag))
                              : ([...c.conditions, '受惊' as ConditionTag] as ConditionTag[]);
                            socket.emit('combat:update-combatant', {
                              combatantId: c.id,
                              patch: { conditions: nextConds, surprised: !hasSurp },
                            });
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-amber-200 hover:bg-obsidian-800"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                          {c.conditions.includes('受惊' as ConditionTag) ? '解除【受惊】' : '标记首轮【受惊】'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDmBuffTarget({
                              combatantId: c.id,
                              targetClientId: c.ownerClientId,
                              name: c.name,
                            });
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-emerald-200 hover:bg-obsidian-800"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                          施加预设 / DIY Buff
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDmOverrideTargetId(c.id);
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-gold-200 hover:bg-obsidian-800"
                        >
                          <Sliders className="h-3.5 w-3.5 text-gold-300" />
                          DM 自由裁决 / 改数
                        </button>
                        <div className="my-1 border-t border-obsidian-800 px-2 pt-1">
                          <div className="mb-1 text-[9px] font-bold text-slate-400">切换阵营态度</div>
                          <div className="grid grid-cols-2 gap-1">
                            {(['ally', 'neutral', 'hostile', 'third_party'] as FactionType[]).map((fac) => {
                              const fm = FACTION_META[fac];
                              return (
                                <button
                                  key={fac}
                                  type="button"
                                  onClick={() => {
                                    socket.emit('combat:set-faction', {
                                      combatantId: c.id,
                                      faction: fac,
                                    });
                                    setActionMenuState(null);
                                  }}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                    effFaction === fac
                                      ? fm.badgeClass
                                      : 'border-obsidian-800 bg-obsidian-900 text-slate-400 hover:text-slate-100'
                                  }`}
                                >
                                  {fm.emoji} {fm.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="my-1 border-t border-obsidian-800" />
                        <button
                          type="button"
                          onClick={async () => {
                            setActionMenuState(null);
                            const ok = await useVttStore.getState().requestConfirm({
                              title: `移出先攻表【${c.name}】？`,
                              message: `确定要将【${c.name}】从当前先攻战斗列表中移除吗？`,
                              confirmLabel: '确认移除',
                              tone: 'danger',
                            });
                            if (ok) socket.emit('combat:remove-combatant', { combatantId: c.id });
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-rose-300 hover:bg-crimson-900/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          移出先攻表
                        </button>
                      </FloatingPortalMenu>
                    </div>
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
                        className={`h-full transition-[width] duration-300 ease-out ${tierMeta.barClass}`}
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
                      {c.wildShapeForm && (
                        <span className="rounded bg-emerald-950/80 border border-emerald-500/40 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                          🐺 {c.wildShapeForm.name} {c.wildShapeForm.hp}/{c.wildShapeForm.maxHp}
                        </span>
                      )}
                      {c.type === 'pc' && (c.hp ?? 0) <= 0 && c.deathSaves && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            c.deathSaves.failures >= 3
                              ? 'bg-crimson-950 text-rose-300'
                              : c.deathSaves.stable
                                ? 'bg-emerald-950 text-emerald-300'
                                : 'bg-amber-950 text-amber-200'
                          }`}
                        >
                          {c.deathSaves.failures >= 3
                            ? '☠️ 已阵亡'
                            : c.deathSaves.stable
                              ? '🩹 已稳定'
                              : `💀 ✓${c.deathSaves.successes}/✗${c.deathSaves.failures}`}
                        </span>
                      )}
                      {/* V23 Security: Strictly ONLY DM can adjust HP directly on InitiativeTracker! */}
                                    {role === 'DM' && (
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

              {/* Active Condition Tags & Custom DIY Buffs */}
              {(c.conditions.length > 0 || (c.customBuffs && c.customBuffs.length > 0)) && (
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
                  {(c.customBuffs || []).map((b) => {
                    const desc = [
                      b.attackBonusExpr ? `攻${b.attackBonusExpr}` : '',
                      b.saveBonusExpr ? `豁${b.saveBonusExpr}` : '',
                      b.checkBonusExpr ? `检${b.checkBonusExpr}` : '',
                      b.acBonus ? `AC${b.acBonus > 0 ? `+${b.acBonus}` : b.acBonus}` : '',
                      b.resistances?.length ? `抗性:${b.resistances.join('/')}` : '',
                      b.vulnerabilities?.length ? `易伤:${b.vulnerabilities.join('/')}` : '',
                      b.note || '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <span
                        key={b.id}
                        title={`${b.name}${desc ? `：${desc}` : ''}${role === 'DM' ? '（点击移除）' : ''}`}
                        onClick={() => {
                          if (role === 'DM') {
                            socket.emit('combat:manage-buff', {
                              action: 'remove',
                              combatantId: c.id,
                              buffId: b.id,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          b.polarity === 'debuff'
                            ? 'border-purple-500/50 bg-purple-950/60 text-purple-200'
                            : 'border-emerald-500/50 bg-emerald-950/55 text-emerald-200'
                        } ${role === 'DM' ? 'cursor-pointer hover:line-through' : ''}`}
                      >
                        ✨{b.name}
                        {b.durationMode === 'rounds' && b.durationRounds ? (
                          <span className="font-mono text-[9px] text-gold-300">{b.durationRounds}轮</span>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Condition Tag Picker */}
              {conditionMenuId === c.id && canEdit && (
                <div
                  data-init-cond-menu
                  className="mt-2 rounded-lg border border-obsidian-700 bg-obsidian-950 p-2"
                >
                  <div className="mb-1 text-[10px] text-slate-400">
                    状态标签（点击切换）：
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
