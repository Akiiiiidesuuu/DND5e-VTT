import type { Server, Socket } from 'socket.io';
import {
  parseSlashRollCommand,
  rollDiceExpression,
  type AdvantageMode,
  type LogEntry,
} from '@dnd-vtt/shared';
import { appendLog, getAuthorizedRoom } from './helpers.js';

export function registerDiceHandlers(io: Server, socket: Socket): void {
  socket.on(
    'dice:roll',
    (
      payload: {
        expression: string;
        label?: string;
        advantage?: AdvantageMode;
        isSecret?: boolean;
        senderOverride?: string;
        meta?: LogEntry['meta'];
      },
      ack?: (res: { ok: boolean; entry?: LogEntry; error?: string }) => void
    ) => {
      const ctx = getAuthorizedRoom(socket);
      if (!ctx) {
        ack?.({ ok: false, error: '未加入房间' });
        return;
      }
      const { room, session } = ctx;

      try {
        const result = rollDiceExpression(payload.expression, payload.advantage ?? 'normal');
        const isSecret = Boolean(payload.isSecret && session.role === 'DM');

        const meta = payload.meta ? { ...payload.meta } : undefined;
        if (meta?.dcTarget !== undefined) {
          meta.dcSuccess = result.total >= meta.dcTarget;
        }

        const entry: LogEntry = {
          id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: isSecret ? 'dm' : 'public',
          senderName: payload.senderOverride || session.nickname,
          senderRole: session.role,
          title: payload.label?.trim() || undefined,
          roll: result,
          meta,
        };

        appendLog(io, room, entry);
        ack?.({ ok: true, entry });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '掷骰公式解析失败';
        socket.emit('error:toast', { message: msg });
        ack?.({ ok: false, error: msg });
      }
    }
  );

  socket.on('chat:send', (payload: { text: string; defaultAdvantage?: AdvantageMode }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx) return;
    const { room, session } = ctx;
    const text = (payload?.text || '').trim();
    if (!text) return;

    const parsed = parseSlashRollCommand(text);
    if (parsed) {
      if (parsed.isSecret && session.role !== 'DM') {
        socket.emit('error:toast', { message: '只有 DM 可以使用 /gm 暗骰指令' });
        return;
      }
      try {
        const adv = parsed.advantage !== 'normal' ? parsed.advantage : payload.defaultAdvantage ?? 'normal';
        const result = rollDiceExpression(parsed.expression, adv);
        appendLog(io, room, {
          id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          kind: 'roll',
          visibility: parsed.isSecret ? 'dm' : 'public',
          senderName: session.nickname,
          senderRole: session.role,
          title: parsed.label || undefined,
          roll: result,
        });
      } catch (err) {
        socket.emit('error:toast', {
          message: err instanceof Error ? err.message : '无效的掷骰指令',
        });
      }
      return;
    }

    appendLog(io, room, {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      kind: 'chat',
      visibility: 'public',
      senderName: session.nickname,
      senderRole: session.role,
      content: text,
    });
  });

  socket.on('log:system-note', (payload: { title?: string; content: string }) => {
    const ctx = getAuthorizedRoom(socket);
    if (!ctx || !payload?.content) return;
    const { room, session } = ctx;
    appendLog(io, room, {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      kind: 'system',
      visibility: 'public',
      senderName: session.nickname,
      senderRole: session.role,
      title: payload.title,
      content: payload.content,
    });
  });
}
