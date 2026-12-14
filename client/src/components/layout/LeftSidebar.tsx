import React, { useRef } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Crown,
  Download,
  Link2,
  LogOut,
  ScrollText,
  Shield,
  Upload,
  Users,
} from 'lucide-react';
import type { RoomSnapshotExport } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { downloadJsonFile } from '../../utils/imageCompress';
import { InitiativeTracker } from '../combat/InitiativeTracker';

export const LeftSidebar: React.FC = () => {
  const {
    roomCode,
    role,
    members,
    combat,
    selectedTargetIds,
    toggleSelectedTarget,
    publishedHandouts,
    setHandoutHistoryOpen,
    leaveRoom,
    pushToast,
  } = useVttStore();
  const [copiedKey, setCopiedKey] = React.useState<'code' | 'url' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleExportRoom = () => {
    getSocket().emit(
      'room:export-snapshot',
      (res: { ok: boolean; snapshot?: RoomSnapshotExport; error?: string }) => {
        if (res?.ok && res.snapshot) {
          downloadJsonFile(res.snapshot, `dnd5e-room-${roomCode}-${Date.now()}.json`);
          pushToast('整房状态（地图/先攻/日志/模组）已导出为 JSON', 'gold');
        } else {
          pushToast(res?.error || '导出失败', 'error');
        }
      }
    );
  };

  const handleImportRoom = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text) as Partial<RoomSnapshotExport>;
      getSocket().emit(
        'room:import-snapshot',
        { snapshot },
        (res: { ok: boolean; error?: string }) => {
          if (res?.ok) {
            pushToast('整房状态存档导入成功！', 'gold');
          } else {
            pushToast(res?.error || '导入失败', 'error');
          }
        }
      );
    } catch {
      pushToast('JSON 文件格式解析失败', 'error');
    }
  };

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
              onClick={leaveRoom}
              title="退出房间"
              className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-1.5 text-slate-400 hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Handouts & DM Room Snapshot Save/Load */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHandoutHistoryOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-300 hover:border-gold-500/40 hover:text-gold-300"
          >
            <ScrollText className="h-3 w-3 text-gold-400" />
            线索袋 ({publishedHandouts.length})
          </button>

          {role === 'DM' && (
            <>
              <button
                type="button"
                onClick={handleExportRoom}
                title="导出当前整房状态 JSON"
                className="inline-flex items-center gap-1 rounded-md border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-300 hover:border-gold-500/40 hover:text-gold-300"
              >
                <Upload className="h-3 w-3" />
                存房
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="导入整房状态 JSON"
                className="inline-flex items-center gap-1 rounded-md border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[11px] text-slate-300 hover:border-gold-500/40 hover:text-gold-300"
              >
                <Download className="h-3 w-3" />
                读房
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportRoom}
                className="hidden"
              />
            </>
          )}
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
                          HP {m.characterSummary.hp}/{m.characterSummary.maxHp} · AC{' '}
                          {m.characterSummary.ac + (m.characterSummary.tempAcBonus || 0)}
                        </span>
                      ) : (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                          PL
                        </span>
                      )}
                      {role === 'DM' && (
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
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Initiative & Combat Tracker */}
      <InitiativeTracker />
    </div>
  );
};
