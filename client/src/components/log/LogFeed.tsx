import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Crown,
  Dices,
  EyeOff,
  RotateCcw,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { formatSigned, getCharacterSaveBonus5e, type LogEntry } from '@dnd-vtt/shared';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';
import { RichTooltip } from '../common/RichTooltip';

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 5);
}

export const LogFeed: React.FC = () => {
  const { logs, character, rollDice, clientId, role, pushToast } = useVttStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  const handleUndo = (undoToken: string) => {
    getSocket().emit(
      'combat:undo-effect',
      { undoToken },
      (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          pushToast('↩️ 已撤销该条战斗结算，HP 与状态已回滚', 'gold');
        } else {
          pushToast(res?.error || '撤销失败', 'error');
        }
      }
    );
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  const handleQuickConSave = (dc: number) => {
    const totalBonus = getCharacterSaveBonus5e(character, 'con').bonus;
    rollDice({
      expression: `1d20${formatSigned(totalBonus)}`,
      label: `专注体质豁免 (DC ${dc})`,
      senderOverride: character.name,
      meta: {
        dcTarget: dc,
        targetClientId: clientId,
        isConcentrationSave: true,
        saveAbility: 'con',
      },
    });
  };

  return (
    <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
      {logs.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-500">
          暂无掷骰与剧情日志，点击下方骰子或输入 <code className="text-gold-400">/r 1d20+3</code> 开始！
        </div>
      )}

      {logs.map((entry) => (
        <LogCard
          key={entry.id}
          entry={entry}
          clientId={clientId}
          isDm={role === 'DM'}
          onQuickConSave={handleQuickConSave}
          onUndo={handleUndo}
        />
      ))}
      <div ref={bottomRef} />
    </div>
  );
};

const LogCard: React.FC<{
  entry: LogEntry;
  clientId: string;
  isDm: boolean;
  onQuickConSave: (dc: number) => void;
  onUndo: (undoToken: string) => void;
}> = ({ entry, clientId, isDm, onQuickConSave, onUndo }) => {
  if (entry.kind === 'system') {
    const canUndo = Boolean(isDm && entry.meta?.undoToken && !entry.meta?.undone);
    return (
      <div
        className={`animate-log-slide rounded-lg border px-3 py-1.5 text-center text-xs ${
          entry.meta?.undone
            ? 'border-obsidian-800 bg-obsidian-950/50 text-slate-500 line-through'
            : 'border-obsidian-700/70 bg-obsidian-900/70 text-slate-400'
        }`}
      >
        {entry.title && <span className="mr-1 font-semibold text-gold-400">[{entry.title}]</span>}
        <span>{entry.content}</span>
        {entry.meta?.undone && (
          <span className="ml-1.5 inline-block rounded bg-obsidian-800 px-1.5 py-0.5 text-[10px] text-slate-400 no-underline">
            已撤销
          </span>
        )}
        {canUndo && entry.meta?.undoToken && (
          <button
            type="button"
            onClick={() => onUndo(entry.meta!.undoToken!)}
            title="DM 误操作安全网：一键回滚此条 HP 与状态变更"
            className="ml-2 inline-flex items-center gap-0.5 rounded border border-gold-500/40 bg-gold-500/15 px-1.5 py-0.5 text-[10px] font-bold text-gold-300 hover:bg-gold-500/30"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            撤销
          </button>
        )}
      </div>
    );
  }

  if (entry.kind === 'readAloud') {
    return (
      <div className="parchment-card rounded-xl p-3.5">
        <div className="mb-1.5 flex items-center justify-between border-b border-amber-900/20 pb-1">
          <span className="flex items-center gap-1.5 font-fantasy text-xs font-bold tracking-wide text-amber-950">
            <BookOpen className="h-3.5 w-3.5 text-amber-800" />
            {entry.title || '剧情朗读'}
          </span>
          <span className="text-[10px] text-amber-900/70">{formatTime(entry.timestamp)}</span>
        </div>
        <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-parchment-900">
          {entry.content}
        </p>
      </div>
    );
  }

  if (entry.kind === 'handout') {
    return (
      <div className="rounded-xl border border-gold-500/40 bg-gold-500/10 p-3">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-gold-300">
          <span className="flex items-center gap-1.5">
            <ScrollText className="h-3.5 w-3.5" />
            {entry.title}
          </span>
          <span className="text-[10px] text-slate-400">{formatTime(entry.timestamp)}</span>
        </div>
        <RichTooltip title={entry.title} content={entry.content}>
          <p className="line-clamp-3 whitespace-pre-wrap text-xs text-slate-300">{entry.content}</p>
        </RichTooltip>
      </div>
    );
  }

  if (entry.kind === 'concentration') {
    const dc = entry.meta?.concentrationDc ?? 10;
    const isForMe = entry.meta?.targetClientId
      ? entry.meta.targetClientId === clientId
      : isDm;
    return (
      <div className="animate-log-slide rounded-xl border border-amber-500/60 bg-amber-950/40 p-3 shadow-md">
        <div className="mb-1 flex items-center justify-between text-xs font-bold text-amber-300">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            {entry.title || '专注检定提醒'}
          </span>
          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[11px] text-amber-200">
            DC {dc}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-amber-100/90">{entry.content}</p>
        {isForMe && (
          <button
            type="button"
            onClick={() => onQuickConSave(dc)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-obsidian-950 transition hover:bg-amber-400"
          >
            <Dices className="h-3.5 w-3.5" />
            一键掷体质豁免（DC {dc}）
          </button>
        )}
      </div>
    );
  }

  if (entry.kind === 'chat') {
    return (
      <div className="animate-log-slide rounded-xl border border-obsidian-700/70 bg-obsidian-850/90 px-3 py-2">
        <div className="mb-0.5 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1 font-semibold text-slate-200">
            {entry.senderRole === 'DM' && <Crown className="h-3 w-3 text-gold-400" />}
            {entry.senderName}
          </span>
          <span className="text-[10px] text-slate-500">{formatTime(entry.timestamp)}</span>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm text-slate-300">{entry.content}</p>
      </div>
    );
  }

  // Roll Entry
  const roll = entry.roll;
  if (!roll) return null;

  const isSecret = entry.visibility === 'dm';
  const isCrit = roll.isCritSuccess;
  const isFumble = roll.isCritFail;

  let containerClass =
    'border-obsidian-700 bg-obsidian-850/95';
  if (isCrit) {
    containerClass =
      'border-gold-400 bg-gradient-to-br from-amber-950/60 via-obsidian-850 to-gold-700/20 shadow-crit';
  } else if (isFumble) {
    containerClass =
      'border-crimson-500 bg-gradient-to-br from-crimson-900/55 via-obsidian-850 to-crimson-900/30 shadow-fumble';
  } else if (isSecret) {
    containerClass =
      'border-purple-500/60 bg-purple-950/35';
  }

  return (
    <div
      className={`animate-log-slide rounded-xl border p-3 transition ${containerClass} ${
        isCrit ? 'animate-crit-glow' : ''
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          {isSecret ? (
            <span className="inline-flex items-center gap-1 rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
              <EyeOff className="h-3 w-3" />
              DM 暗骰
            </span>
          ) : entry.senderRole === 'DM' ? (
            <Crown className="h-3.5 w-3.5 shrink-0 text-gold-400" />
          ) : (
            <Dices className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <span className="truncate font-semibold text-slate-100">{entry.senderName}</span>
          {entry.title && (
            <span className="truncate text-gold-300/90">· {entry.title}</span>
          )}
        </div>
        <span className="shrink-0 text-[10px] text-slate-500">{formatTime(entry.timestamp)}</span>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-1.5">
            <code className="rounded bg-obsidian-950/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
              {roll.expression}
            </code>
            {roll.advantage === 'advantage' && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                优势
              </span>
            )}
            {roll.advantage === 'disadvantage' && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                劣势
              </span>
            )}
            {entry.meta?.isCritDamage && (
              <span className="rounded bg-gold-500/25 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                重击伤害骰×2
              </span>
            )}
          </div>

          {/* Individual dice rolls breakdown */}
          <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
            {roll.terms.map((t, idx) => (
              <span key={idx} className="inline-flex items-center gap-0.5">
                {idx > 0 || t.sign === -1 ? (
                  <span className="text-slate-500">{t.sign === -1 ? '-' : '+'}</span>
                ) : null}
                <span className="text-slate-500">[</span>
                {t.kept.map((v, vi) => (
                  <span
                    key={`k-${vi}`}
                    className={`px-0.5 font-semibold ${
                      t.sides === 20 && v === 20
                        ? 'text-gold-300'
                        : t.sides === 20 && v === 1
                          ? 'text-rose-400'
                          : 'text-slate-200'
                    }`}
                  >
                    {v}
                  </span>
                ))}
                {t.dropped.map((v, di) => (
                  <span key={`d-${di}`} className="px-0.5 text-slate-500 line-through">
                    {v}
                  </span>
                ))}
                <span className="text-slate-500">]</span>
              </span>
            ))}
            {roll.modifier !== 0 && (
              <span className="text-slate-300">{formatSigned(roll.modifier)}</span>
            )}
          </div>

          {entry.meta?.attackHit !== undefined && entry.meta?.targetName && (
            <div
              className={`text-[11px] font-bold ${
                entry.meta.attackHit ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {entry.meta.attackHit
                ? `🎯 命中目标【${entry.meta.targetName}】！${entry.meta.attackAutoCrit ? '（5尺内麻痹/昏迷自动重击！）' : '（请在底部确认条掷伤害）'}`
                : `🛡️ 未命中目标【${entry.meta.targetName}】（伤害已锁定）`}
            </div>
          )}

          {(entry.meta?.conditionAdvNote || entry.meta?.rangeNote) && (
            <div className="text-[10px] text-amber-300/90">
              ⚖️ {[entry.meta.conditionAdvNote, entry.meta.rangeNote].filter(Boolean).join(' · ')}
            </div>
          )}

          {entry.meta?.dcTarget !== undefined && (
            <div
              className={`text-[11px] font-bold ${
                entry.meta.dcSuccess ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {entry.meta.hideDc ? '对抗暗置 DC' : `对抗 DC ${entry.meta.dcTarget}`}：
              {entry.meta.isConcentrationSave
                ? entry.meta.dcSuccess
                  ? '豁免成功！维持专注'
                  : '豁免失败！专注已自动取消'
                : entry.meta.dcSuccess
                  ? '检定成功！'
                  : '检定失败！'}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end">
          <div
            className={`font-mono text-2xl font-extrabold leading-none ${
              isCrit
                ? 'text-gold-300'
                : isFumble
                  ? 'text-rose-400'
                  : 'text-white'
            }`}
          >
            {roll.total}
          </div>
          {isCrit && (
            <span className="mt-1 inline-flex items-center gap-0.5 rounded bg-gold-500/25 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
              <Sparkles className="h-2.5 w-2.5" />
              大成功 NAT 20
            </span>
          )}
          {isFumble && (
            <span className="mt-1 rounded bg-crimson-700/60 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
              大失败 NAT 1
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
