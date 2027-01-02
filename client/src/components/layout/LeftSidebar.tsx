import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Crown,
  Eye,
  Link2,
  LogOut,
  MoreHorizontal,
  Settings,
  Shield,
  Sparkles,
  Users,
  UserX,
} from 'lucide-react';
import { evaluateCustomBuffModifiers5e } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { InitiativeTracker } from '../combat/InitiativeTracker';
import { FloatingPortalMenu } from '../common/FloatingPortalMenu';

export const LeftSidebar: React.FC = () => {
  const {
    roomCode,
    role,
    members,
    combat,
    selectedTargetIds,
    toggleSelectedTarget,
    setRoomSettingsOpen,
    setInspectedPlayerClientId,
    setDmBuffTarget,
    leaveRoom,
    requestConfirm,
    pushToast,
  } = useVttStore(
    useShallow((s) => ({
      roomCode: s.roomCode,
      role: s.role,
      members: s.members,
      combat: s.combat,
      selectedTargetIds: s.selectedTargetIds,
      toggleSelectedTarget: s.toggleSelectedTarget,
      setRoomSettingsOpen: s.setRoomSettingsOpen,
      setInspectedPlayerClientId: s.setInspectedPlayerClientId,
      setDmBuffTarget: s.setDmBuffTarget,
      leaveRoom: s.leaveRoom,
      requestConfirm: s.requestConfirm,
      pushToast: s.pushToast,
    }))
  );
  const [copiedKey, setCopiedKey] = useState<'code' | 'url' | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);
  const [membersCollapsed, setMembersCollapsed] = useState(false);
  const [memberMenuState, setMemberMenuState] = useState<{
    clientId: string;
    anchorEl: HTMLElement;
  } | null>(null);
  const [kickConfirmClientId, setKickConfirmClientId] = useState<string | null>(null);
  const [kickRemoveAssets, setKickRemoveAssets] = useState(true);

  const copyText = async (text: string, key: 'code' | 'url') => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback for LAN HTTP (e.g., http://192.168.x.x:3001)
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (!ok) throw new Error('fallback copy failed');
      }
      setCopiedKey(key);
      pushToast(key === 'code' ? '房间号已复制' : '邀请链接已复制，发给朋友即可一键加入！', 'gold');
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      pushToast('复制失败，请直接复制浏览器地址栏链接', 'error');
    }
  };

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${roomCode || ''}`;

  return (
    <div className="flex h-full flex-col bg-obsidian-900/95">
      {/* Room Header */}
      <div className="border-b border-gold-600/25 bg-obsidian-950/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-slate-400">房间号</div>
            <div className="font-mono text-lg font-extrabold tracking-[0.2em] text-gold-300">
              {roomCode}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => copyText(roomCode || '', 'code')}
              title="复制房间号"
              className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-1.5 text-slate-300 hover:border-gold-500/50 hover:text-gold-300"
            >
              {copiedKey === 'code' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => copyText(inviteUrl, 'url')}
              title="复制一键邀请链接"
              className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2 py-1.5 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
            >
              {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Link2 className="h-3.5 w-3.5" />}
              邀请链接
            </button>
            <button
              type="button"
              onClick={() => setRoomSettingsOpen(true)}
              title="房间设置（5e 房规、PL 权限与存/读档）"
              className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-1.5 text-slate-300 hover:border-gold-500/50 hover:text-gold-300"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={async () => {
                const ok = await requestConfirm({
                  title: '退出当前房间？',
                  message: `确定要退出房间 ${roomCode} 并返回大厅吗？`,
                  confirmLabel: '确认退出',
                  tone: 'danger',
                });
                if (ok) leaveRoom();
              }}
              title="退出房间"
              className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-1.5 text-slate-400 hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Online Members (Collapsible) */}
      <div className="border-b border-obsidian-700/70 px-3 py-2">
        <button
          type="button"
          onClick={() => setMembersCollapsed((v) => !v)}
          className="flex w-full items-center justify-between text-xs hover:text-gold-200"
        >
          <span className="flex items-center gap-1.5 font-bold text-slate-300">
            {membersCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
            <Users className="h-3.5 w-3.5 text-gold-400" />
            在线成员
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            {members.filter((m) => m.online).length} / {members.length}
          </span>
        </button>
        {!membersCollapsed && (
        <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto pr-0.5">
          {members.map((m) => {
            const pcCombatant =
              m.role === 'PL'
                ? combat.combatants.find((c) => c.type === 'pc' && c.ownerClientId === m.clientId)
                : undefined;
            const isTargeted = Boolean(pcCombatant && selectedTargetIds.includes(pcCombatant.id));
            return (
              <div
                key={m.clientId}
                className={`flex items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-xs ${
                  isTargeted
                    ? 'bg-crimson-900/45 ring-1 ring-rose-400/70'
                    : 'bg-obsidian-950/70'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      m.online ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                  {m.role === 'DM' ? (
                    <Crown className="h-3.5 w-3.5 shrink-0 text-gold-400" />
                  ) : (
                    <Shield className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  )}
                  <span className="truncate font-medium text-slate-200">
                    {m.characterSummary?.name || m.nickname}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {m.role === 'DM' ? (
                    <span className="rounded bg-gold-500/20 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                      DM
                    </span>
                  ) : (
                    <>
                      {m.characterSummary ? (
                        <span className="font-mono text-[10px] text-slate-400">
                          {m.characterSummary.wildShapeName ? (
                            <span className="mr-1 text-emerald-300">
                              🐺{m.characterSummary.wildShapeName} {m.characterSummary.wildShapeHp}/
                              {m.characterSummary.wildShapeMaxHp} ·
                            </span>
                          ) : null}
                          HP {m.characterSummary.hp}/{m.characterSummary.maxHp} · AC{' '}
                          {m.characterSummary.ac +
                            (m.characterSummary.tempAcBonus || 0) +
                            evaluateCustomBuffModifiers5e(m.characterSummary.customBuffs).acBonus}
                          {(m.characterSummary.customBuffs?.length || 0) > 0 && (
                            <span
                              title={(m.characterSummary.customBuffs || []).map((b) => b.name).join('、')}
                              className="ml-1 text-emerald-300"
                            >
                              ✨{m.characterSummary.customBuffs!.length}
                            </span>
                          )}
                          {m.characterSummary.hp <= 0 && m.characterSummary.deathSaves ? (
                            <span className="ml-1 text-rose-300">
                              {m.characterSummary.deathSaves.failures >= 3
                                ? '☠️'
                                : m.characterSummary.deathSaves.stable
                                  ? '🩹'
                                  : `✓${m.characterSummary.deathSaves.successes}✗${m.characterSummary.deathSaves.failures}`}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                          PL
                        </span>
                      )}
                      {role === 'DM' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setInspectedPlayerClientId(m.clientId)}
                            title="打开 DM 角色管理与赏赐台（改属性/技能/法术/发物品）"
                            className="rounded p-1 text-sky-300 transition hover:bg-obsidian-800 hover:text-sky-200"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <div className="relative" data-member-menu-root>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const anchorEl = e.currentTarget;
                                setMemberMenuState((prev) =>
                                  prev?.clientId === m.clientId
                                    ? null
                                    : { clientId: m.clientId, anchorEl }
                                );
                              }}
                              title="更多玩家操作（锁定/Buff/升级/踢出）"
                              className={`rounded p-1 transition ${
                                memberMenuState?.clientId === m.clientId
                                  ? 'bg-gold-500/25 text-gold-200'
                                  : 'text-slate-400 hover:bg-obsidian-800 hover:text-gold-300'
                              }`}
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                            <FloatingPortalMenu
                              open={memberMenuState?.clientId === m.clientId}
                              anchorEl={memberMenuState?.clientId === m.clientId ? memberMenuState.anchorEl : null}
                              onClose={() => setMemberMenuState(null)}
                              width={168}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (pcCombatant) {
                                    toggleSelectedTarget(pcCombatant.id, e.shiftKey);
                                  } else {
                                    getSocket().emit(
                                      'combat:add-all-online-pcs',
                                      { clientId: m.clientId },
                                      (res: { ok: boolean; combatantId?: string }) => {
                                        if (res?.ok && res.combatantId) {
                                          toggleSelectedTarget(res.combatantId, e.shiftKey);
                                          pushToast(
                                            `🎯 已拉入并锁定【${m.characterSummary?.name || m.nickname}】！`,
                                            'gold'
                                          );
                                        }
                                      }
                                    );
                                  }
                                  setMemberMenuState(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-slate-200 hover:bg-obsidian-800"
                              >
                                <Crosshair className="h-3.5 w-3.5 text-rose-300" />
                                {isTargeted ? '取消锁定目标' : '锁定为目标'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDmBuffTarget({
                                    combatantId: pcCombatant?.id,
                                    targetClientId: m.clientId,
                                    name: m.characterSummary?.name || m.nickname,
                                  });
                                  setMemberMenuState(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-emerald-200 hover:bg-obsidian-800"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                                施加预设 / DIY Buff
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  getSocket().emit(
                                    'dm:grant-level-up',
                                    { targetClientId: m.clientId, delta: 1 },
                                    (res: { ok: boolean; error?: string }) => {
                                      if (res?.ok) {
                                        pushToast(
                                          `⬆️ 已向【${m.characterSummary?.name || m.nickname}】授予 +1 次升级！`,
                                          'gold'
                                        );
                                      } else {
                                        pushToast(res?.error || '发放失败', 'error');
                                      }
                                    }
                                  );
                                  setMemberMenuState(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-emerald-200 hover:bg-obsidian-800"
                              >
                                <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-300" />
                                授予 +1 升级
                                {(m.levelUpQuota || 0) > 0 ? ` (${m.levelUpQuota})` : ''}
                              </button>
                              <div className="my-1 border-t border-obsidian-800" />
                              <button
                                type="button"
                                onClick={() => {
                                  setKickConfirmClientId(m.clientId);
                                  setMemberMenuState(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-rose-300 hover:bg-crimson-900/40"
                              >
                                <UserX className="h-3.5 w-3.5" />
                                移出房间
                              </button>
                            </FloatingPortalMenu>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
              );
          })}
        </div>
        )}

        {/* Inline DM Kick Confirmation Strip */}
        {role === 'DM' && kickConfirmClientId && (() => {
          const target = members.find((m) => m.clientId === kickConfirmClientId);
          if (!target) return null;
          return (
            <div className="animate-fade-in mt-1.5 rounded-lg border border-rose-500/50 bg-crimson-950/70 p-2 text-[11px] space-y-1.5">
              <div className="font-bold text-rose-200">
                确认将【{target.characterSummary?.name || target.nickname}】移出房间？
              </div>
              <label className="flex items-center gap-1.5 text-[10px] text-slate-300">
                <input
                  type="checkbox"
                  checked={kickRemoveAssets}
                  onChange={(e) => setKickRemoveAssets(e.target.checked)}
                  className="accent-rose-500"
                />
                同时清除其地图棋子与先攻条目
              </label>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setKickConfirmClientId(null)}
                  className="rounded bg-obsidian-900 px-2 py-0.5 text-slate-300 hover:text-white"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    getSocket().emit(
                      'dm:kick-member',
                      {
                        targetClientId: target.clientId,
                        removeTokenAndCombatant: kickRemoveAssets,
                      },
                      (res: { ok: boolean; error?: string }) => {
                        if (res?.ok) {
                          pushToast(`🚫 已将【${target.nickname}】移出房间`, 'info');
                        } else {
                          pushToast(res?.error || '移出失败', 'error');
                        }
                        setKickConfirmClientId(null);
                      }
                    );
                  }}
                  className="rounded bg-crimson-600 px-2 py-0.5 font-bold text-white hover:bg-crimson-500"
                >
                  确认移出
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Initiative & Combat Tracker */}
      <InitiativeTracker />
    </div>
  );
};
