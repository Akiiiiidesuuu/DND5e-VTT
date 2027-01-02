import crypto from 'node:crypto';
import { DEFAULT_ROOM_HOUSE_RULES, type RoomSnapshotExport, type ServerRoomState } from '@dnd-vtt/shared';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class RoomManager {
  private rooms = new Map<string, ServerRoomState>();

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
    const room: ServerRoomState = {
      roomCode,
      createdAt: Date.now(),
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
          id: `sys-${Date.now()}`,
          timestamp: Date.now(),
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
      sessionStats: { startedAt: Date.now(), byActor: {}, highlights: [] },
      module: null,
      activeSceneId: null,
    };
    this.rooms.set(roomCode, room);
    return room;
  }

  getRoom(roomCode: string): ServerRoomState | undefined {
    return this.rooms.get(roomCode.trim().toUpperCase());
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
  }
}

export const roomManager = new RoomManager();
