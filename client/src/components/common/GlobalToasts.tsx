import React from 'react';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useVttStore } from '../../stores/useVttStore';

export const GlobalToasts: React.FC = () => {
  const { toasts, dismissToast } = useVttStore(
    useShallow((s) => ({ toasts: s.toasts, dismissToast: s.dismissToast }))
  );

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-14 z-[90] flex max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur-sm ${
            t.tone === 'error'
              ? 'border-rose-500/60 bg-crimson-950/95 text-rose-100'
              : t.tone === 'warn'
                ? 'border-amber-500/60 bg-amber-950/95 text-amber-100'
                : t.tone === 'gold'
                  ? 'border-gold-400/60 bg-obsidian-900/95 text-gold-200 shadow-gold'
                  : 'border-obsidian-600 bg-obsidian-900/95 text-slate-100'
          }`}
        >
          <span className="leading-relaxed">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="shrink-0 rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
