import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ROOM_HOUSE_RULES, type RoomSnapshotExport, type ServerRoomState } from '@dnd-vtt/shared';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PERSIST_ENABLED = process.env.VTT_PERSIST !== '0';
const DATA_DIR = process.env.VTT_DATA_DIR
  ? path.resolve(process.env.VTT_DATA_DIR)
  : path.resolve(process.cwd(), 'data', 'rooms');
const ROOM_TTL_MS = Math.max(1, Number(process.env.VTT_ROOM_TTL_HOURS || 72)) * 3600 * 1000;
const SAVE_DEBOUNCE_MS = 1200;

class RoomManager {
  private rooms = new Map<string, ServerRoomState>();
  private saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    if (PERSIST_ENABLED) {
      this.loadPersistedRooms();
    }
    const sweepTimer = setInterval(() => this.pruneExpiredRooms(), 30 * 60 * 1000);
    sweepTimer.unref();
  }

  private roomFilePath(roomCode: string): string {
    const safe = roomCode.replace(/[^A-Z0-9_-]/gi, '');
    return path.join(DATA_DIR, `${safe}.json`);
  }

  private loadPersistedRooms(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) return;
      const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
      const now = Date.now();
      let restored = 0;
      for (const file of files) {
        const full = path.join(DATA_DIR, file);
        try {
          const raw = fs.readFileSync(full, 'utf8');
          const parsed = JSON.parse(raw) as ServerRoomState;
          if (!parsed?.roomCode || !parsed.battleMap || !parsed.combat) continue;
          const lastActive = parsed.lastActiveAt || parsed.createdAt || now;
          if (now - lastActive > ROOM_TTL_MS) {
            fs.unlinkSync(full);
            continue;
          }
          // Mark all persisted members offline until they reconnect
          for (const m of Object.values(parsed.members || {})) {
            m.online = false;
            m.socketId = '';
          }
          parsed.houseRules = { ...DEFAULT_ROOM_HOUSE_RULES, ...(parsed.houseRules || {}) };
          this.rooms.set(parsed.roomCode.toUpperCase(), parsed);
          restored += 1;
        } catch {
          // Ignore corrupt individual file without blocking boot
        }
      }
      if (restored > 0) {
        console.log(`[RoomManager] Restored ${restored} persisted room(s) from ${DATA_DIR}`);
      }
    } catch (err) {
      console.warn('[RoomManager] Failed to load persisted rooms:', err);
    }
  }

  private writeRoomNow(room: ServerRoomState): void {
    if (!PERSIST_ENABLED) return;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const target = this.roomFilePath(room.roomCode);
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(room), 'utf8');
      fs.renameSync(tmp, target);
    } catch (err) {
      console.warn(`[RoomManager] Failed to persist room ${room.roomCode}:`, err);
    }
  }

  markDirty(roomCode: string): void {
    const code = roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return;
    room.lastActiveAt = Date.now();
    if (!PERSIST_ENABLED) return;
    const prev = this.saveTimers.get(code);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.saveTimers.delete(code);
      const latest = this.rooms.get(code);
      if (latest) this.writeRoomNow(latest);
    }, SAVE_DEBOUNCE_MS);
    timer.unref();
    this.saveTimers.set(code, timer);
  }

  flushRoom(roomCode: string): void {
    const code = roomCode.trim().toUpperCase();
    const prev = this.saveTimers.get(code);
    if (prev) {
      clearTimeout(prev);
      this.saveTimers.delete(code);
    }
    const room = this.rooms.get(code);
    if (room) this.writeRoomNow(room);
  }

  flushAll(): void {
    for (const [code, timer] of this.saveTimers.entries()) {
      clearTimeout(timer);
      this.saveTimers.delete(code);
      const room = this.rooms.get(code);
      if (room) this.writeRoomNow(room);
    }
  }

  pruneExpiredRooms(): number {
    const now = Date.now();
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      const anyOnline = Object.values(room.members || {}).some((m) => m.online);
      if (anyOnline) continue;
      const lastActive = room.lastActiveAt || room.createdAt || now;
      if (now - lastActive > ROOM_TTL_MS) {
        this.rooms.delete(code);
        const timer = this.saveTimers.get(code);
        if (timer) {
          clearTimeout(timer);
          this.saveTimers.delete(code);
        }
        if (PERSIST_ENABLED) {
          try {
            const fp = this.roomFilePath(code);
            if (fs.existsSync(fp)) fs.unlinkSync(fp);
          } catch {
            // ignore
          }
        }
        removed += 1;
      }
    }
    return removed;
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }

  generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  createRoom(): ServerRoomState {
    const roomCode = this.generateRoomCode();
    const now = Date.now();
    const room: ServerRoomState = {
      roomCode,
      createdAt: now,
      lastActiveAt: now,
      members: {},
      battleMap: {
        id: 'map-default',
        name: '空白战术网格（DM可上传地图或从模组一键切换）',
        imageUrl: '',
        gridSize: 64,
        showGrid: true,
        gridOpacity: 0.35,
        tokens: [],
        hazardZones: [],
        fog: { enabled: false, revealedCells: [] },
        difficultTerrainCells: [],
        drawings: [],
        lighting: { ambient: 'bright', sources: [] },
        traps: [],
        walls: [],
        autoFogVision: false,
      },
      combat: {
        round: 1,
        activeTurnIndex: -1,
        combatants: [],
      },
      logs: [
        {
          id: `sys-${now}`,
          timestamp: now,
          kind: 'system',
          visibility: 'public',
          senderName: '系统',
          senderRole: 'DM',
          content: `房间 ${roomCode} 已创建。欢迎来到 D&D 5e 轻量跑团桌！`,
        },
      ],
      publishedHandouts: [],
      houseRules: { ...DEFAULT_ROOM_HOUSE_RULES },
      gameClock: { totalMinutes: 480 },
      ambientAudio: { presetId: 'none', playing: false, volume: 0.35 },
      activeGroupCheck: null,
      containers: [],
      quests: [],
      knownNpcs: [],
      sessionStats: { startedAt: now, byActor: {}, highlights: [] },
      module: null,
      activeSceneId: null,
    };
    this.rooms.set(roomCode, room);
    this.markDirty(roomCode);
    return room;
  }

  getRoom(roomCode: string): ServerRoomState | undefined {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (room) room.lastActiveAt = Date.now();
    return room;
  }

  exportSnapshot(room: ServerRoomState): RoomSnapshotExport {
    return {
      version: 1,
      exportedAt: Date.now(),
      battleMap: room.battleMap,
      combat: room.combat,
      logs: room.logs,
      publishedHandouts: room.publishedHandouts,
      houseRules: room.houseRules,
      containers: room.containers,
      quests: room.quests,
      knownNpcs: room.knownNpcs,
      sessionStats: room.sessionStats,
      module: room.module,
      activeSceneId: room.activeSceneId,
    };
  }

  importSnapshot(room: ServerRoomState, snapshot: Partial<RoomSnapshotExport>): void {
    if (snapshot.battleMap) room.battleMap = snapshot.battleMap;
    if (snapshot.combat) room.combat = snapshot.combat;
    if (Array.isArray(snapshot.logs)) room.logs = snapshot.logs.slice(-300);
    if (Array.isArray(snapshot.publishedHandouts)) room.publishedHandouts = snapshot.publishedHandouts;
    if (snapshot.houseRules) room.houseRules = { ...room.houseRules, ...snapshot.houseRules };
    if (Array.isArray(snapshot.containers)) room.containers = snapshot.containers;
    if (Array.isArray(snapshot.quests)) room.quests = snapshot.quests;
    if (Array.isArray(snapshot.knownNpcs)) room.knownNpcs = snapshot.knownNpcs;
    if (snapshot.sessionStats) room.sessionStats = snapshot.sessionStats;
    if (snapshot.module !== undefined) room.module = snapshot.module;
    if (snapshot.activeSceneId !== undefined) room.activeSceneId = snapshot.activeSceneId;
    this.markDirty(room.roomCode);
  }
}

export const roomManager = new RoomManager();
