import React, { useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  Copy,
  Crosshair,
  Crown,
  Eye,
  Link2,
  LogOut,
  Settings,
  Shield,
  Users,
  UserX,
} from 'lucide-react';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { InitiativeTracker } from '../combat/InitiativeTracker';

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
    leaveRoom,
    pushToast,
  } = useVttStore();
  const [copiedKey, setCopiedKey] = useState<'code' | 'url' | null>(null);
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
      setTimeout(() => setCopiedKey(null), 1800);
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
              onClick={leaveRoom}
              title="退出房间"
              className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-1.5 text-slate-400 hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Online Members */}
      <div className="border-b border-obsidian-700/70 px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-bold text-slate-300">
            <Users className="h-3.5 w-3.5 text-gold-400" />
            在线成员
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            {members.filter((m) => m.online).length} / {members.length}
          </span>
        </div>
        <div className="max-h-32 space-y-1 overflow-y-auto pr-0.5">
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
                          {m.characterSummary.ac + (m.characterSummary.tempAcBonus || 0)}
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
                            title="查阅该 PL 完整实时角色卡"
                            className="rounded p-1 text-sky-300 transition hover:bg-obsidian-800 hover:text-sky-200"
                          >
                            <Eye className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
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
                              )
                            }
                            title={`授予 +1 次升级机会（当前可升 ${m.levelUpQuota || 0} 次）`}
                            className="inline-flex items-center gap-0.5 rounded p-1 text-emerald-300 transition hover:bg-obsidian-800 hover:text-emerald-200"
                          >
                            <ArrowUpCircle className="h-3 w-3" />
                            {(m.levelUpQuota || 0) > 0 && (
                              <span className="font-mono text-[9px] font-bold">
                                {m.levelUpQuota}
                              </span>
                            )}
                          </button>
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
                            }}
                            title={
                              pcCombatant
                                ? '点击锁定此 PL 为目标（Shift+点击可多选 AoE）'
                                : '一键将该 PL 拉入先攻并锁定为目标'
                            }
                            className={`rounded p-1 transition ${
                              isTargeted
                                ? 'bg-crimson-600 text-white'
                                : 'text-slate-400 hover:bg-obsidian-800 hover:text-rose-300'
                            }`}
                          >
                            <Crosshair className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setKickConfirmClientId(
                                kickConfirmClientId === m.clientId ? null : m.clientId
                              )
                            }
                            title="将该 PL 移出房间"
                            className="rounded p-1 text-slate-500 transition hover:bg-crimson-900/50 hover:text-rose-300"
                          >
                            <UserX className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
              );
          })}
        </div>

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
