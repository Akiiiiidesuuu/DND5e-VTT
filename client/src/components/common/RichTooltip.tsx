import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface RichTooltipProps {
  /** Optional header title inside the dark-fantasy tooltip card */
  title?: string;
  /** Optional compact badge/meta line (e.g. "动作 · 30 尺 · DC 14 感知") */
  meta?: string;
  /** Full text content to display unwrapped on hover */
  content?: string | null;
  /** Optional extra className on the wrapper element */
  className?: string;
  /** Render wrapper as inline-block instead of block */
  inline?: boolean;
  /** Disable tooltip rendering when false */
  disabled?: boolean;
  children: React.ReactNode;
}

/**
 * Portal-rendered Dark Fantasy hover tooltip:
 * - Never clipped by overflow-auto / overflow-hidden containers (CombatTurnDock, Modals, Sidebars)
 * - Auto-flips above/below trigger and clamps horizontally within viewport edges
 */
export const RichTooltip: React.FC<RichTooltipProps> = ({
  title,
  meta,
  content,
  className = '',
  inline = false,
  disabled = false,
  children,
}) => {
  const triggerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeBelow: boolean }>({
    top: 0,
    left: 0,
    placeBelow: false,
  });

  const hasBody = Boolean(content && content.trim().length > 0);
  const active = !disabled && (hasBody || Boolean(title));

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipW = 320;
    const margin = 12;
    const center = rect.left + rect.width / 2;
    const left = Math.max(margin, Math.min(window.innerWidth - tooltipW - margin, center - tooltipW / 2));
    const placeBelow = rect.top < 170;
    const top = placeBelow ? rect.bottom + 8 : rect.top - 8;
    setCoords({ top, left, placeBelow });
  };

  const handleEnter = () => {
    if (!active) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      updatePosition();
      setOpen(true);
    }, 120);
  };

  const handleLeave = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!active) {
    return <>{children}</>;
  }

  return (
    <div
      ref={triggerRef}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className={`${inline ? 'inline-flex' : 'block'} ${className}`}
    >
      {children}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              width: 320,
              transform: coords.placeBelow ? 'translateY(0)' : 'translateY(-100%)',
              zIndex: 9999,
            }}
            className="pointer-events-none rounded-xl border border-gold-500/55 bg-obsidian-950/98 p-3 text-xs shadow-2xl ring-1 ring-black/60 backdrop-blur-md"
          >
            {title && (
              <div className="flex items-center justify-between gap-2 border-b border-obsidian-800 pb-1.5">
                <span className="font-bold text-gold-300">{title}</span>
              </div>
            )}
            {meta && (
              <div className="mt-1 text-[10px] font-semibold text-sky-300">{meta}</div>
            )}
            {hasBody && (
              <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-200">
                {content}
              </p>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
