import React, { useState } from 'react';
import { EyeOff, Lock, ScrollText, Send } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getSocket } from '../../stores/socket';
import { useVttStore } from '../../stores/useVttStore';

const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100] as const;

export const DiceComposer: React.FC = () => {
  const {
    role,
    defaultAdvantage,
    setDefaultAdvantage,
    rollDice,
    publishedHandouts,
    setHandoutHistoryOpen,
  } = useVttStore(
    useShallow((s) => ({
      role: s.role,
      defaultAdvantage: s.defaultAdvantage,
      setDefaultAdvantage: s.setDefaultAdvantage,
      rollDice: s.rollDice,
      publishedHandouts: s.publishedHandouts,
      setHandoutHistoryOpen: s.setHandoutHistoryOpen,
    }))
  );
  const [input, setInput] = useState('');
  const [modifier, setModifier] = useState(0);
  const [secretMode, setSecretMode] = useState(false);
  const [privateMode, setPrivateMode] = useState(false);

  const handleQuickDie = (sides: number) => {
    const expr =
      modifier === 0
        ? `1d${sides}`
        : `1d${sides}${modifier > 0 ? `+${modifier}` : modifier}`;
    rollDice({
      expression: expr,
      label: `快捷 d${sides}`,
      advantage: sides === 20 ? defaultAdvantage : 'normal',
      isSecret: role === 'DM' && secretMode,
      isPrivate: role === 'PL' && privateMode,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    getSocket().emit('chat:send', {
      text,
      defaultAdvantage,
      isPrivate: role === 'PL' && privateMode,
    });
    setInput('');
  };

  return (
    <div className="border-t border-gold-600/25 bg-obsidian-900/95 p-3 space-y-2.5">
      {/* Advantage / Disadvantage / Modifier / DM Secret Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div className="inline-flex rounded-lg border border-obsidian-700 bg-obsidian-950 p-0.5">
          <button
            type="button"
            onClick={() =>
              setDefaultAdvantage(defaultAdvantage === 'advantage' ? 'normal' : 'advantage')
            }
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
              defaultAdvantage === 'advantage'
                ? 'bg-emerald-500/25 text-emerald-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            优势
          </button>
          <button
            type="button"
            onClick={() => setDefaultAdvantage('normal')}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
              defaultAdvantage === 'normal'
                ? 'bg-obsidian-700 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            正常
          </button>
          <button
            type="button"
            onClick={() =>
              setDefaultAdvantage(defaultAdvantage === 'disadvantage' ? 'normal' : 'disadvantage')
            }
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
              defaultAdvantage === 'disadvantage'
                ? 'bg-rose-500/25 text-rose-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            劣势
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <label className="text-[11px] text-slate-400">加值</label>
          <input
            type="number"
            value={modifier}
            onChange={(e) => setModifier(parseInt(e.target.value || '0', 10) || 0)}
            className="w-12 rounded-md border border-obsidian-700 bg-obsidian-950 px-1.5 py-0.5 text-center font-mono text-xs text-gold-300 focus:border-gold-500 focus:outline-none"
          />
          {role === 'DM' ? (
            <button
              type="button"
              onClick={() => setSecretMode(!secretMode)}
              title="开启后快捷骰仅 DM 可见"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                secretMode
                  ? 'border-purple-400 bg-purple-500/25 text-purple-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              <EyeOff className="h-3 w-3" />
              暗骰
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPrivateMode(!privateMode)}
              title="开启后掷骰与发言仅你与 DM 可见（也可使用 /pr 指令）"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                privateMode
                  ? 'border-indigo-400 bg-indigo-500/25 text-indigo-200'
                  : 'border-obsidian-700 bg-obsidian-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="h-3 w-3" />
              密骰
            </button>
          )}
        </div>
      </div>

      {/* Quick Dice Buttons */}
      <div className="grid grid-cols-7 gap-1">
        {QUICK_DICE.map((sides) => (
          <button
            key={sides}
            type="button"
            onClick={() => handleQuickDie(sides)}
            className={`rounded-lg border py-1.5 font-mono text-xs font-bold transition ${
              sides === 20
                ? 'border-gold-500/60 bg-gold-500/15 text-gold-300 hover:bg-gold-500/30'
                : 'border-obsidian-700 bg-obsidian-850 text-slate-200 hover:border-gold-500/40 hover:text-gold-300'
            }`}
          >
            d{sides}
          </button>
        ))}
      </div>

      {/* Slash Command / Chat Input + Handout Bag */}
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setHandoutHistoryOpen(true)}
          title="查看本局已获得的线索卡片（线索袋）"
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition ${
            publishedHandouts.length > 0
              ? 'border-gold-500/50 bg-gold-500/15 text-gold-200 hover:bg-gold-500/25'
              : 'border-obsidian-700 bg-obsidian-850 text-slate-300 hover:border-gold-500/40 hover:text-gold-300'
          }`}
        >
          <ScrollText className="h-3.5 w-3.5 text-gold-400" />
          <span>线索 {publishedHandouts.length}</span>
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            role === 'DM'
              ? '/r 2d20kh1+5 或 /gm 1d20 暗骰'
              : privateMode
                ? '密语/密骰给 DM（如 /pr 1d20+4 潜行）...'
                : '/r 1d8[挥砍]+1d6[火焰] 或 /pr 密骰...'
          }
          className="min-w-0 flex-1 rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-500 focus:outline-none"
        />
        <button
          type="submit"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold-500 text-obsidian-950 transition hover:bg-gold-400"
          title="发送"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
};
