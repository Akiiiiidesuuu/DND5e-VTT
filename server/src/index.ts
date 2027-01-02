import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { setDiceRng } from '@dnd-vtt/shared';
import { registerSocketHandlers } from './sockets/index.js';
import { roomManager } from './store/roomManager.js';

// Inject cryptographically unbiased server-side RNG (Node.js crypto.randomInt)
setDiceRng((sides) => crypto.randomInt(1, sides + 1));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3001);
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const app = express();

// Lightweight security headers (zero extra dependencies)
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'dnd5e-vtt-server',
    version: '1.0.0',
    activeRooms: roomManager.getActiveRoomCount(),
    uptimeSec: Math.floor(process.uptime()),
    timestamp: Date.now(),
  });
});

// Serve built client in production / single-port tunnel mode if present
const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
  maxHttpBufferSize: 20e6, // 20 MB for base64 map & token uploads
});

registerSocketHandlers(io);

server.listen(PORT, () => {
  console.log(`[D&D 5e VTT Server] v1.0.0 listening on http://localhost:${PORT}`);
});

const handleShutdown = () => {
  roomManager.flushAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.once('SIGINT', handleShutdown);
process.once('SIGTERM', handleShutdown);
