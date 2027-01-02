import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface FloatingPortalMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  width?: number;
  align?: 'left' | 'right';
  className?: string;
  children: React.ReactNode;
}

/**
 * Renders a floating dropdown menu into document.body using fixed viewport coordinates,
 * preventing clipping inside overflow-y-auto / max-h containers (e.g. LeftSidebar & InitiativeTracker).
 */
export const FloatingPortalMenu: React.FC<FloatingPortalMenuProps> = ({
  open,
  anchorEl,
  onClose,
  width = 168,
  align = 'right',
  className = '',
  children,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open || !anchorEl) {
      setPos({ top: -9999, left: -9999, ready: false });
      return;
    }

    const computePos = () => {
      const rect = anchorEl.getBoundingClientRect();
      const menuEl = menuRef.current;
      const menuH = menuEl ? menuEl.offsetHeight : 180;
      const menuW = menuEl ? menuEl.offsetWidth : width;
      const pad = 8;

      let left = align === 'right' ? rect.right - menuW : rect.left;
      left = Math.max(pad, Math.min(window.innerWidth - menuW - pad, left));

      let top = rect.bottom + 4;
      if (top + menuH > window.innerHeight - pad && rect.top - menuH - 4 >= pad) {
        top = rect.top - menuH - 4;
      } else {
        top = Math.max(pad, Math.min(window.innerHeight - menuH - pad, top));
      }

      setPos({ top, left, ready: true });
    };

    computePos();
    const raf = requestAnimationFrame(computePos);
    return () => cancelAnimationFrame(raf);
  }, [open, anchorEl, width, align]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    const handleRepositionOrClose = (e: Event) => {
      const rawTarget = e.target;
      const target = rawTarget instanceof Node ? rawTarget : null;
      if (target && menuRef.current?.contains(target)) return;
      // Ignore unrelated scroll containers (e.g. LogFeed auto-scrolling while a menu is open)
      if (e.type === 'scroll' && rawTarget && rawTarget !== document && rawTarget !== window) {
        if (!(target && anchorEl && target.contains(anchorEl))) {
          return;
        }
      }
      onCloseRef.current();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleRepositionOrClose);
    window.addEventListener('scroll', handleRepositionOrClose, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleRepositionOrClose);
      window.removeEventListener('scroll', handleRepositionOrClose, true);
    };
  }, [open, anchorEl]);

  if (!open || !anchorEl || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        minWidth: width,
        opacity: pos.ready ? 1 : 0,
      }}
      className={`z-[9999] rounded-xl border border-gold-500/45 bg-obsidian-950 p-1 text-[11px] shadow-2xl ${className}`}
    >
      {children}
    </div>,
    document.body
  );
};
