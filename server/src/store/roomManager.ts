import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ROOM_HOUSE_RULES,
  sanitizeCharacterSheet5e,
  sanitizeModulePackage5e,
  type BattleMapState,
  type RoomSnapshotExport,
  type SavedMemberSnapshot,
  type ServerRoomState,
} from '@dnd-vtt/shared';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PERSIST_ENABLED = process.env.VTT_PERSIST !== '0';
const DATA_DIR = process.env.VTT_DATA_DIR
  ? path.resolve(process.env.VTT_DATA_DIR)
  : path.resolve(process.cwd(), 'data', 'rooms');
const ROOM_TTL_MS = Math.max(1, Number(process.env.VTT_ROOM_TTL_HOURS || 72)) * 3600 * 1000;
const EMPTY_ROOM_TTL_MS = Math.max(5, Number(process.env.VTT_EMPTY_ROOM_TTL_MINUTES || 120)) * 60 * 1000;
export const MAX_ACTIVE_ROOMS = Math.max(10, Number(process.env.VTT_MAX_ROOMS || 200));
export const MAX_MEMBERS_PER_ROOM = Math.max(2, Number(process.env.VTT_MAX_MEMBERS || 16));
const SAVE_DEBOUNCE_MS = 1200;

class RoomManager {
  private rooms = new Map<string, ServerRoomState>();
  private saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private writingRooms = new Set<string>();
  private pendingRewrites = new Set<string>();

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
          // Mark all persisted members offline until they reconnect & normalize legacy fields
          for (const m of Object.values(parsed.members || {})) {
            m.online = false;
            m.socketId = '';
            if (m.characterSheet) {
              m.characterSheet = sanitizeCharacterSheet5e(m.characterSheet, m.nickname || '冒险者');
            }
          }
          parsed.houseRules = { ...DEFAULT_ROOM_HOUSE_RULES, ...(parsed.houseRules || {}) };
          parsed.gameClock =
            parsed.gameClock && typeof parsed.gameClock.totalMinutes === 'number'
              ? parsed.gameClock
              : { totalMinutes: 480 };
          parsed.ambientAudio =
            parsed.ambientAudio && typeof parsed.ambientAudio === 'object'
              ? parsed.ambientAudio
              : { presetId: 'none', playing: false, volume: 0.35 };
          parsed.battleMap = this.normalizeBattleMap(parsed.battleMap);
          if (parsed.module) {
            try {
              parsed.module = sanitizeModulePackage5e(parsed.module);
            } catch {
              parsed.module = null;
            }
          }
          parsed.combat.combatants = Array.isArray(parsed.combat.combatants)
            ? parsed.combat.combatants.map((c) => ({
                ...c,
                conditions: Array.isArray(c.conditions) ? c.conditions : [],
              }))
            : [];
          this.rooms.set(parsed.roomCode.toUpperCase(), parsed);
          restored += 1;
        } catch (err) {
          console.warn(`[RoomManager] Skipped corrupt persisted room file ${file}:`, err);
        }
      }
      if (restored > 0) {
        console.log(`[RoomManager] Restored ${restored} persisted room(s) from ${DATA_DIR}`);
      }
    } catch (err) {
      console.warn('[RoomManager] Failed to load persisted rooms:', err);
    }
  }

  private writeRoomNowSync(room: ServerRoomState): void {
    if (!PERSIST_ENABLED) return;
    const target = this.roomFilePath(room.roomCode);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(room), 'utf8');
      fs.renameSync(tmp, target);
    } catch (err) {
      console.warn(`[RoomManager] Failed to persist room ${room.roomCode}:`, err);
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore cleanup failure
      }
    }
  }

  private async writeRoomNowAsync(room: ServerRoomState): Promise<void> {
    if (!PERSIST_ENABLED) return;
    const code = room.roomCode.trim().toUpperCase();
    // Serialize per-room async writes to prevent concurrent fs.rename races on large map states
    if (this.writingRooms.has(code)) {
      this.pendingRewrites.add(code);
      return;
    }
    this.writingRooms.add(code);
    const target = this.roomFilePath(code);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const data = JSON.stringify(room);
      await fs.promises.writeFile(tmp, data, 'utf8');
      await fs.promises.rename(tmp, target);
    } catch (err) {
      console.warn(`[RoomManager] Failed to async persist room ${code}:`, err);
      try {
        await fs.promises.unlink(tmp);
      } catch {
        // ignore cleanup failure
      }
    } finally {
      this.writingRooms.delete(code);
      if (this.pendingRewrites.delete(code)) {
        const latest = this.rooms.get(code);
        if (latest) void this.writeRoomNowAsync(latest);
      }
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
      if (latest) void this.writeRoomNowAsync(latest);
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
    if (room) this.writeRoomNowSync(room);
  }

  flushAll(): void {
    for (const [code, timer] of this.saveTimers.entries()) {
      clearTimeout(timer);
      this.saveTimers.delete(code);
      const room = this.rooms.get(code);
      if (room) this.writeRoomNowSync(room);
    }
  }

  pruneExpiredRooms(nowOverride?: number): number {
    const now = nowOverride ?? Date.now();
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      const members = Object.values(room.members || {});
      const anyOnline = members.some((m) => m.online);
      if (anyOnline) continue;
      const lastActive = room.lastActiveAt || room.createdAt || now;
      // Idle/abandoned empty rooms (<=1 member, no combatants, minimal logs) expire faster (2h vs 72h)
      const isLightweightIdle =
        members.length <= 1 &&
        (room.combat?.combatants?.length || 0) === 0 &&
        (room.logs?.length || 0) <= 3;
      const ttl = isLightweightIdle ? EMPTY_ROOM_TTL_MS : ROOM_TTL_MS;
      if (now - lastActive > ttl) {
        this.rooms.delete(code);
        this.pendingRewrites.delete(code);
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

  canCreateRoom(): boolean {
    if (this.rooms.size < MAX_ACTIVE_ROOMS) return true;
    this.pruneExpiredRooms();
    return this.rooms.size < MAX_ACTIVE_ROOMS;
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

  private normalizeBattleMap(bm: Partial<BattleMapState>, fallbackId = 'map-default'): BattleMapState {
    return {
      id: typeof bm.id === 'string' && bm.id ? bm.id : fallbackId,
      name: typeof bm.name === 'string' ? bm.name : '战术地图',
      imageUrl: typeof bm.imageUrl === 'string' ? bm.imageUrl : '',
      gridSize:
        typeof bm.gridSize === 'number' && Number.isFinite(bm.gridSize)
          ? Math.max(16, Math.min(200, Math.round(bm.gridSize)))
          : 64,
      showGrid: typeof bm.showGrid === 'boolean' ? bm.showGrid : true,
      gridOpacity:
        typeof bm.gridOpacity === 'number' && Number.isFinite(bm.gridOpacity)
          ? Math.max(0, Math.min(1, bm.gridOpacity))
          : 0.35,
      tokens: Array.isArray(bm.tokens)
        ? bm.tokens.filter((t) => t && typeof t === 'object' && typeof t.id === 'string')
        : [],
      hazardZones: Array.isArray(bm.hazardZones)
        ? bm.hazardZones.filter((z) => z && typeof z === 'object')
        : [],
      fog:
        bm.fog && typeof bm.fog === 'object'
          ? {
              enabled: Boolean(bm.fog.enabled),
              revealedCells: Array.isArray(bm.fog.revealedCells)
                ? bm.fog.revealedCells.filter((c): c is string => typeof c === 'string')
                : [],
            }
          : { enabled: false, revealedCells: [] },
      difficultTerrainCells: Array.isArray(bm.difficultTerrainCells)
        ? bm.difficultTerrainCells.filter((c): c is string => typeof c === 'string')
        : [],
      drawings: Array.isArray(bm.drawings) ? bm.drawings.slice(-80) : [],
      lighting:
        bm.lighting && typeof bm.lighting === 'object'
          ? {
              ambient: bm.lighting.ambient || 'bright',
              sources: Array.isArray(bm.lighting.sources) ? bm.lighting.sources : [],
            }
          : { ambient: 'bright', sources: [] },
      traps: Array.isArray(bm.traps) ? bm.traps.filter((t) => t && typeof t === 'object') : [],
      walls: Array.isArray(bm.walls) ? bm.walls.filter((w) => w && typeof w === 'object') : [],
      autoFogVision: Boolean(bm.autoFogVision),
    };
  }

  exportSnapshot(room: ServerRoomState): RoomSnapshotExport {
    const savedMembers: SavedMemberSnapshot[] = Object.values(room.members || {}).map((m) => ({
      clientId: m.clientId,
      nickname: m.nickname,
      role: m.role,
      ...(m.levelUpQuota !== undefined ? { levelUpQuota: m.levelUpQuota } : {}),
      ...(m.characterSummary ? { characterSummary: m.characterSummary } : {}),
      ...(m.characterSheet ? { characterSheet: m.characterSheet } : {}),
    }));

    return {
      version: 2,
      exportedAt: Date.now(),
      battleMap: room.battleMap,
      combat: room.combat,
      logs: room.logs,
      publishedHandouts: room.publishedHandouts,
      houseRules: room.houseRules,
      gameClock: room.gameClock,
      ambientAudio: room.ambientAudio,
      containers: room.containers,
      quests: room.quests,
      knownNpcs: room.knownNpcs,
      sessionStats: room.sessionStats,
      module: room.module,
      activeSceneId: room.activeSceneId,
      mapStatesById: room.mapStatesById,
      savedMembers,
    };
  }

  importSnapshot(
    room: ServerRoomState,
    snapshot: Partial<RoomSnapshotExport>
  ): { ok: boolean; error?: string; restoredMemberClientIds?: string[] } {
    if (!snapshot || typeof snapshot !== 'object') {
      return { ok: false, error: '无效的存档对象' };
    }
    const hasCoreField = Boolean(
      (snapshot.battleMap && typeof snapshot.battleMap === 'object') ||
        (snapshot.combat && typeof snapshot.combat === 'object') ||
        (snapshot.module && typeof snapshot.module === 'object')
    );
    if (!hasCoreField) {
      return {
        ok: false,
        error: '导入文件不是合法的整房状态存档（缺少 battleMap / combat / module 核心字段）',
      };
    }

    if (snapshot.module !== undefined && snapshot.module !== null) {
      try {
        room.module = sanitizeModulePackage5e(snapshot.module);
      } catch (err) {
        return {
          ok: false,
          error: `存档中的模组数据格式异常：${err instanceof Error ? err.message : '无法解析'}`,
        };
      }
    } else if (snapshot.module === null) {
      room.module = null;
    }

    if (snapshot.battleMap && typeof snapshot.battleMap === 'object') {
      room.battleMap = this.normalizeBattleMap(snapshot.battleMap, room.battleMap.id);
    }
    if (snapshot.combat && typeof snapshot.combat === 'object') {
      const cb = snapshot.combat;
      const combatants = Array.isArray(cb.combatants)
        ? cb.combatants
            .filter((c) => c && typeof c === 'object' && typeof c.id === 'string')
            .map((c) => ({
              ...c,
              conditions: Array.isArray(c.conditions) ? c.conditions : [],
            }))
        : [];
      room.combat = {
        round: typeof cb.round === 'number' && Number.isFinite(cb.round) ? Math.max(1, Math.floor(cb.round)) : 1,
        activeTurnIndex:
          typeof cb.activeTurnIndex === 'number' && cb.activeTurnIndex >= -1 && cb.activeTurnIndex < combatants.length
            ? Math.floor(cb.activeTurnIndex)
            : -1,
        combatants,
        lairAction: cb.lairAction,
      };
    }
    if (Array.isArray(snapshot.logs)) {
      room.logs = snapshot.logs.filter((l) => l && typeof l === 'object').slice(-300);
    }
    if (Array.isArray(snapshot.publishedHandouts)) {
      room.publishedHandouts = snapshot.publishedHandouts.filter((h) => h && typeof h === 'object');
    }
    if (snapshot.houseRules && typeof snapshot.houseRules === 'object') {
      room.houseRules = { ...DEFAULT_ROOM_HOUSE_RULES, ...room.houseRules, ...snapshot.houseRules };
    }
    if (snapshot.gameClock && typeof snapshot.gameClock.totalMinutes === 'number' && Number.isFinite(snapshot.gameClock.totalMinutes)) {
      room.gameClock = { ...snapshot.gameClock };
    }
    if (snapshot.ambientAudio && typeof snapshot.ambientAudio === 'object') {
      room.ambientAudio = { ...room.ambientAudio, ...snapshot.ambientAudio };
    }
    if (Array.isArray(snapshot.containers)) room.containers = snapshot.containers.filter((c) => c && typeof c === 'object');
    if (Array.isArray(snapshot.quests)) room.quests = snapshot.quests.filter((q) => q && typeof q === 'object');
    if (Array.isArray(snapshot.knownNpcs)) room.knownNpcs = snapshot.knownNpcs.filter((n) => n && typeof n === 'object');
    if (snapshot.sessionStats && typeof snapshot.sessionStats === 'object') room.sessionStats = snapshot.sessionStats;
    if (snapshot.activeSceneId !== undefined) room.activeSceneId = snapshot.activeSceneId;
    if (snapshot.mapStatesById && typeof snapshot.mapStatesById === 'object') {
      const normalizedMapStates: Record<string, BattleMapState> = {};
      for (const [mid, mState] of Object.entries(snapshot.mapStatesById)) {
        if (mState && typeof mState === 'object') {
          normalizedMapStates[mid] = this.normalizeBattleMap(mState, mid);
        }
      }
      room.mapStatesById = normalizedMapStates;
    }

    const restoredMemberClientIds: string[] = [];
    if (Array.isArray(snapshot.savedMembers)) {
      for (const sm of snapshot.savedMembers) {
        if (!sm || typeof sm !== 'object' || typeof sm.clientId !== 'string' || !sm.clientId) continue;
        const cleanSheet = sm.characterSheet
          ? sanitizeCharacterSheet5e(sm.characterSheet, sm.nickname || '冒险者')
          : undefined;
        const existing = room.members[sm.clientId];
        if (existing) {
          if (cleanSheet) existing.characterSheet = cleanSheet;
          if (sm.characterSummary) existing.characterSummary = sm.characterSummary;
          if (sm.levelUpQuota !== undefined) existing.levelUpQuota = sm.levelUpQuota;
          if (cleanSheet) restoredMemberClientIds.push(sm.clientId);
        } else {
          room.members[sm.clientId] = {
            clientId: sm.clientId,
            socketId: '',
            nickname: typeof sm.nickname === 'string' && sm.nickname ? sm.nickname : '冒险者',
            role: sm.role === 'DM' ? 'DM' : 'PL',
            online: false,
            levelUpQuota: sm.levelUpQuota,
            characterSummary: sm.characterSummary,
            characterSheet: cleanSheet,
          };
        }
      }
    }

    this.markDirty(room.roomCode);
    return { ok: true, restoredMemberClientIds };
  }
}

export const roomManager = new RoomManager();
