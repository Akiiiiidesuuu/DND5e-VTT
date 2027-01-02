import type { Server } from 'socket.io';
import { registerRoomHandlers } from './roomHandlers.js';
import { registerDiceHandlers } from './diceHandlers.js';
import { registerMapHandlers } from './mapHandlers.js';
import { registerCombatHandlers } from './combatHandlers.js';
import { registerModuleHandlers } from './moduleHandlers.js';
import { registerTier3Handlers } from './tier3Handlers.js';
import { registerV27Handlers } from './v27Handlers.js';

const MAX_EVENTS_PER_SEC = Math.max(20, Number(process.env.VTT_RATE_LIMIT_PER_SEC || 90));

export function registerSocketHandlers(io: Server): void {
  io.on('connection', (socket) => {
    let windowStart = Date.now();
    let eventCount = 0;
    let lastWarnAt = 0;

    // Lightweight per-socket rate limiter to protect public deployments against event flooding
    socket.use((_packet, next) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        eventCount = 0;
      }
      eventCount += 1;
      if (eventCount > MAX_EVENTS_PER_SEC) {
        if (now - lastWarnAt > 2000) {
          lastWarnAt = now;
          socket.emit('error:toast', { message: '操作过于频繁，请稍候片刻再试' });
        }
        return next(new Error('Rate limit exceeded'));
      }
      return next();
    });

    registerRoomHandlers(io, socket);
    registerDiceHandlers(io, socket);
    registerMapHandlers(io, socket);
    registerCombatHandlers(io, socket);
    registerModuleHandlers(io, socket);
    registerTier3Handlers(io, socket);
    registerV27Handlers(io, socket);
  });
}
