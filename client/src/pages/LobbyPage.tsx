import React, { useEffect, useState } from 'react';
import { Crown, Dices, Shield, Sparkles, Swords, Users } from 'lucide-react';
import type { MemberRole } from '@dnd-vtt/shared';
import { useVttStore } from '../stores/useVttStore';

export const LobbyPage: React.FC = () => {
  const { createRoom, joinRoom, connected, nickname: savedName, role: savedRole } = useVttStore();

  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [roomCode, setRoomCode] = useState('');
  const [nickname, setNickname] = useState(savedName || '');
  const [role, setRole] = useState<MemberRole>(savedRole || 'DM');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      setMode('join');
      setRoomCode(urlRoom.toUpperCase());
      setRole('PL');
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedName = nickname.trim();
    if (!trimmedName) {
      setError('请先填写你的桌台昵称');
      return;
    }
    if (mode === 'join' && !roomCode.trim()) {
      setError('请输入 6 位房间号');
      return;
    }

    setLoading(true);
    const res =
      mode === 'create'
        ? await createRoom(trimmedName, role)
        : await joinRoom(roomCode, trimmedName, role);
    setLoading(false);

    if (!res.ok) {
      setError(res.error || '连接房间失败');
    }
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-auto bg-obsidian-950 p-6">
      {/* Subtle atmospheric dark fantasy glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-gold-600/10 blur-3xl" />
        <div className="absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-crimson-700/10 blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-xl">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-gold-500/30 bg-gold-500/10 px-4 py-1 text-xs font-medium tracking-widest text-gold-300">
            <Sparkles className="h-3.5 w-3.5" />
            D&amp;D 5E · PC 端轻量级实时联机跑团桌台
          </div>
          <h1 className="font-fantasy text-4xl font-bold tracking-wider text-gold-300 drop-shadow">
            秘境桌台 · ARCANE TABLE
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            浏览器打开即玩 · 无需注册登录 · 5e 全自动车卡 · DM 智能模组一键场控
          </p>
        </div>

        {/* Main Card */}
        <div className="fantasy-panel rounded-2xl p-6 shadow-2xl">
          {/* Mode Tabs */}
          <div className="mb-6 grid grid-cols-2 gap-2 rounded-xl bg-obsidian-950/80 p-1.5 border border-obsidian-700/60">
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setRole('DM');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold transition ${
                mode === 'create'
                  ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40 shadow-gold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Crown className="h-4 w-4" />
              创建新房间
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('join');
                setRole('PL');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold transition ${
                mode === 'join'
                  ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40 shadow-gold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="h-4 w-4" />
              输入房间号加入
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode === 'join' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-gold-400/90">
                  6 位房间号
                </label>
                <input
                  type="text"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase().slice(0, 8))}
                  placeholder="例如：A7K9P2"
                  className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 px-4 py-3 font-mono text-lg tracking-[0.28em] text-gold-300 placeholder:tracking-normal placeholder:text-slate-600 focus:border-gold-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-gold-400/90">
                你的昵称 / 角色名
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={role === 'DM' ? '例如：老王 (DM)' : '例如：索林·橡木盾'}
                maxLength={24}
                className="w-full rounded-xl border border-obsidian-700 bg-obsidian-950 px-4 py-3 text-slate-100 placeholder:text-slate-600 focus:border-gold-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-gold-400/90">
                选择桌台身份
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRole('DM')}
                  className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                    role === 'DM'
                      ? 'border-gold-500 bg-gold-500/15 text-gold-300 shadow-gold'
                      : 'border-obsidian-700 bg-obsidian-950/70 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <Crown className="h-4 w-4 text-gold-400" />
                    DM 地下城主
                  </div>
                  <span className="mt-1 text-xs text-slate-400">
                    解锁智能模组控制台、暗骰、隐藏怪物与地图场控
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setRole('PL')}
                  className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                    role === 'PL'
                      ? 'border-sky-400 bg-sky-500/15 text-sky-200'
                      : 'border-obsidian-700 bg-obsidian-950/70 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <Shield className="h-4 w-4 text-sky-400" />
                    PL 冒险玩家
                  </div>
                  <span className="mt-1 text-xs text-slate-400">
                    5e 车卡向导、交互人物卡、移动己方棋子与防剧透视角
                  </span>
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-crimson-500/50 bg-crimson-900/30 px-3.5 py-2.5 text-sm text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !connected}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-600 via-gold-500 to-gold-600 py-3.5 text-base font-bold text-obsidian-950 shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Swords className="h-5 w-5" />
              {!connected
                ? '正在连接实时桌台服务器...'
                : loading
                  ? '正在进入秘境...'
                  : mode === 'create'
                    ? '生成 6 位房间号并开团'
                    : '立即加入房间'}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between border-t border-obsidian-700/60 pt-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`}
              />
              {connected ? '实时联机服务已就绪' : '等待服务端连接'}
            </span>
            <span className="flex items-center gap-1 text-slate-400">
              <Dices className="h-3.5 w-3.5 text-gold-400" />
              本地自动保存人物卡与模组进度
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
