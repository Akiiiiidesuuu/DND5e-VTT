import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useVttStore } from '../../stores/useVttStore';

export const ConfirmDialog: React.FC = () => {
  const confirmDialog = useVttStore((s) => s.confirmDialog);
  const closeConfirmDialog = useVttStore((s) => s.closeConfirmDialog);
  const [inputVal, setInputVal] = useState('');

  useEffect(() => {
    if (confirmDialog?.mode === 'prompt') {
      setInputVal(confirmDialog.defaultValue || '');
    }
  }, [confirmDialog]);

  useEffect(() => {
    if (!confirmDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeConfirmDialog(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDialog, closeConfirmDialog]);

  if (!confirmDialog) return null;

  const isDanger = confirmDialog.tone === 'danger';
  const isPrompt = confirmDialog.mode === 'prompt';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => closeConfirmDialog(false)}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-gold-500/40 bg-obsidian-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`h-5 w-5 shrink-0 ${isDanger ? 'text-rose-400' : 'text-gold-400'}`}
            />
            <h3 className="text-sm font-bold text-slate-100">{confirmDialog.title}</h3>
          </div>
          <button
            type="button"
            onClick={() => closeConfirmDialog(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
          {confirmDialog.message}
        </p>

        {isPrompt && (
          <input
            type="text"
            autoFocus
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                closeConfirmDialog(true, inputVal);
              }
            }}
            placeholder={confirmDialog.placeholder || '请输入内容...'}
            className="mb-4 w-full rounded-lg border border-obsidian-700 bg-obsidian-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-gold-400"
          />
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => closeConfirmDialog(false)}
            className="rounded-lg border border-obsidian-700 bg-obsidian-950 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:border-slate-500 hover:text-slate-100"
          >
            {confirmDialog.cancelLabel || '取消'}
          </button>
          <button
            type="button"
            onClick={() => closeConfirmDialog(true, isPrompt ? inputVal : undefined)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold text-white transition ${
              isDanger
                ? 'border border-rose-400/60 bg-crimson-600 hover:bg-crimson-500'
                : 'border border-gold-400/60 bg-gold-600 text-obsidian-950 hover:bg-gold-500'
            }`}
          >
            {confirmDialog.confirmLabel || '确认'}
          </button>
        </div>
      </div>
    </div>
  );
};
