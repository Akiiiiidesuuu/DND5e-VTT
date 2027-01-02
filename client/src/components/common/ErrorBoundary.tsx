import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '页面渲染出现意外异常',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ArcaneTable ErrorBoundary]', error, info.componentStack);
  }

  private handleExportBackup = () => {
    try {
      const backup: Record<string, unknown> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('dnd5e_vtt_')) {
          const raw = localStorage.getItem(key);
          try {
            backup[key] = raw ? JSON.parse(raw) : raw;
          } catch {
            backup[key] = raw;
          }
        }
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arcane-table-backup-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // ignore
    }
  };

  private handleClearAndReload = () => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('dnd5e_vtt_')) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
    window.location.href = window.location.pathname;
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-obsidian-950 p-6 text-slate-200">
        <div className="w-full max-w-lg rounded-2xl border border-rose-500/50 bg-obsidian-900 p-6 shadow-2xl">
          <div className="text-lg font-bold text-gold-300">⚠️ 桌台界面遇到意外错误</div>
          <p className="mt-2 text-xs text-slate-300">
            你的本地人物卡与模组数据仍在浏览器缓存中未丢失。可以先点击下方按钮导出备份，再尝试刷新恢复。
          </p>
          <div className="mt-3 rounded-lg border border-obsidian-700 bg-obsidian-950 p-3 font-mono text-[11px] text-rose-300 break-all">
            {this.state.message}
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-gold-500 px-3.5 py-2 text-obsidian-950 hover:brightness-110"
            >
              🔄 刷新页面恢复
            </button>
            <button
              type="button"
              onClick={this.handleExportBackup}
              className="rounded-lg border border-emerald-500/50 bg-emerald-950/50 px-3.5 py-2 text-emerald-200 hover:bg-emerald-900/60"
            >
              💾 导出本地备份 JSON
            </button>
            <button
              type="button"
              onClick={this.handleClearAndReload}
              className="rounded-lg border border-rose-500/40 bg-crimson-950/40 px-3.5 py-2 text-rose-200 hover:bg-crimson-900/50"
            >
              🧹 清除异常缓存并重置
            </button>
          </div>
        </div>
      </div>
    );
  }
}
