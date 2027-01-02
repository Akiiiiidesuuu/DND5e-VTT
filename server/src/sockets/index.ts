import type { Server } from 'socket.io';
import { registerRoomHandlers } from './roomHandlers.js';
import { registerDiceHandlers } from './diceHandlers.js';
import { registerMapHandlers } from './mapHandlers.js';
import { registerCombatHandlers } from './combatHandlers.js';
import { registerModuleHandlers } from './moduleHandlers.js';
import { registerTier3Handlers } from './tier3Handlers.js';
import { registerV27Handlers } from './v27Handlers.js';

export function registerSocketHandlers(io: Server): void {
  io.on('connection', (socket) => {
    registerRoomHandlers(io, socket);
    registerDiceHandlers(io, socket);
    registerMapHandlers(io, socket);
    registerCombatHandlers(io, socket);
    registerModuleHandlers(io, socket);
    registerTier3Handlers(io, socket);
    registerV27Handlers(io, socket);
  });
}
