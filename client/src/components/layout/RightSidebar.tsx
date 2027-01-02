import React from 'react';
import { Dices, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useVttStore } from '../../stores/useVttStore';
import { LogFeed } from '../log/LogFeed';
import { DiceComposer } from '../log/DiceComposer';

export const RightSidebar: React.FC = () => {
  const { inspirationArmed, setInspirationArmed } = useVttStore(
    useShallow((s) => ({
      inspirationArmed: s.inspirationArmed,
      setInspirationArmed: s.setInspirationArmed,
    }))
  );

  return (
    <div className="flex h-full flex-col bg-obsidian-900/95">
      <div className="flex items-center justify-between border-b border-gold-600/25 bg-obsidian-950/70 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <Dices className="h-4 w-4 text-gold-400" />
          <span className="font-fantasy text-sm font-bold tracking-wide text-gold-300">
            掷骰与冒险日志
          </span>
        </div>
        {inspirationArmed && (
          <button
            type="button"
            onClick={() => setInspirationArmed(false)}
            className="inline-flex items-center gap-1 rounded-full border border-gold-400 bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold text-gold-300 animate-pulse"
          >
            <Sparkles className="h-3 w-3" />
            激励优势已就绪
          </button>
        )}
      </div>

      <LogFeed />
      <DiceComposer />
    </div>
  );
};
