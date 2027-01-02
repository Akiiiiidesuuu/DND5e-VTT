/**
 * 2D 战斗地图网格对齐、大型体型迷雾判定、5e 测距数学与场景状态隔离回归测试
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  calcRulerDistance5e,
  getTokenOccupiedGridCells5e,
  snapTokenCoordToGrid5e,
} from '../shared/dist/index.js';

const { roomManager } = await import('../server/dist/store/roomManager.js');
const { registerMapHandlers } = await import('../server/dist/sockets/mapHandlers.js');
const { registerModuleHandlers } = await import('../server/dist/sockets/moduleHandlers.js');
const { registerTier3Handlers } = await import('../server/dist/sockets/tier3Handlers.js');
const { isTokenVisibleToPl, sanitizeMapForRole } = await import(
  '../server/dist/utils/sanitizer.js'
);

function createMapHarness() {
  const emitted = [];
  const room = roomManager.createRoom();
  room.dmClientId = 'dm-1';
  room.members['dm-1'] = {
    clientId: 'dm-1',
    socketId: 'sock-dm',
    nickname: 'DM',
    role: 'DM',
    online: true,
  };
  const io = {
    to(channel) {
      return {
        emit(event, payload) {
          emitted.push({ channel, event, payload });
        },
      };
    },
  };
  const handlers = new Map();
  const dmSock = {
    id: 'sock-dm',
    data: { roomCode: room.roomCode, clientId: 'dm-1', nickname: 'DM', role: 'DM' },
    on(event, fn) {
      handlers.set(event, fn);
    },
    emit(event, payload) {
      emitted.push({ channel: 'sock-dm', event, payload });
    },
    trigger(event, ...args) {
      const fn = handlers.get(event);
      assert.ok(fn, `Missing handler for ${event}`);
      return fn(...args);
    },
  };
  registerMapHandlers(io, dmSock);
  registerModuleHandlers(io, dmSock);
  registerTier3Handlers(io, dmSock);
  return { room, emitted, dmSock };
}

describe('1. 网格吸附、非标准体型占格与 5e 测距数学', () => {
  test('snapTokenCoordToGrid5e：奇数体型落格心，偶数体型落格线交点', () => {
    const g = 64;
    // 1x1 落 (k*64 + 32)
    assert.equal(snapTokenCoordToGrid5e(100, 1, g), 96); // cell 1 center = 64 + 32
    // 2x2 落 (k*64)
    assert.equal(snapTokenCoordToGrid5e(120, 2, g), 128); // grid intersection 2*64
    // 3x3 落 (k*64 + 32)
    assert.equal(snapTokenCoordToGrid5e(165, 3, g), 160); // 64 + 96
    // 4x4 落 (k*64)
    assert.equal(snapTokenCoordToGrid5e(250, 4, g), 256); // 4*64
  });

  test('getTokenOccupiedGridCells5e 与大型/巨型生物战争迷雾多格可见性判定', () => {
    const g = 64;
    // 2x2 大型巨龙中心位于 (128, 128) -> 占据 (1,1), (2,1), (1,2), (2,2)
    const largeDragon = {
      id: 'tok-dragon',
      name: '幼年红龙',
      kind: 'Monster',
      x: 128,
      y: 128,
      sizeInCells: 2,
      color: '#b91c1c',
      isHidden: false,
    };
    const cells = getTokenOccupiedGridCells5e(largeDragon, g).sort();
    assert.deepEqual(cells, ['1,1', '1,2', '2,1', '2,2']);

    // 仅揭开左上角 (1,1) 一格时，巨龙必须已对 PL 可见！（修复旧版只查右下角 2,2 导致隐身的 Bug）
    const map = {
      id: 'm1',
      name: '龙巢',
      imageUrl: '',
      gridSize: g,
      showGrid: true,
      gridOpacity: 0.35,
      tokens: [largeDragon],
      fog: { enabled: true, revealedCells: ['1,1'] },
    };
    assert.equal(isTokenVisibleToPl(largeDragon, map), true);
    assert.equal(sanitizeMapForRole(map, 'PL').tokens.length, 1);

    // 若 4 格均未揭开，仍隐藏
    map.fog.revealedCells = ['0,0'];
    assert.equal(isTokenVisibleToPl(largeDragon, map), false);
    assert.equal(sanitizeMapForRole(map, 'PL').tokens.length, 0);
  });

  test('calcRulerDistance5e：标准 5e 切比雪夫与 DMG 5-10-5 交替对角线', () => {
    assert.deepEqual(calcRulerDistance5e(3, 3, 'standard'), { cells: 3, feet: 15 });
    assert.deepEqual(calcRulerDistance5e(4, 2, 'standard'), { cells: 4, feet: 20 });

    // DMG p.252 5-10-5: 1斜=5尺(1格), 2斜=15尺(3格), 3斜=20尺(4格), 4斜=30尺(6格)
    assert.deepEqual(calcRulerDistance5e(1, 1, '5-10-5'), { cells: 1, feet: 5 });
    assert.deepEqual(calcRulerDistance5e(2, 2, '5-10-5'), { cells: 3, feet: 15 });
    assert.deepEqual(calcRulerDistance5e(3, 3, '5-10-5'), { cells: 4, feet: 20 });
    assert.deepEqual(calcRulerDistance5e(4, 2, '5-10-5'), { cells: 5, feet: 25 });
  });

  test('token:update 修改 sizeInCells 时自动重吸附中心坐标，杜绝半格错位', () => {
    const { room, dmSock } = createMapHarness();
    room.battleMap.gridSize = 64;
    room.battleMap.tokens.push({
      id: 'tok-bear',
      name: '德鲁伊',
      kind: 'PC',
      x: 96, // 1x1 cell center (64 + 32)
      y: 96,
      sizeInCells: 1,
      color: '#d97706',
      isHidden: false,
    });

    // 1x1 -> 2x2：中心应吸附到格线交点 (64 或 128)，绝不停留在 96（半格错位）
    dmSock.trigger('token:update', { tokenId: 'tok-bear', patch: { sizeInCells: 2 } });
    assert.equal(room.battleMap.tokens[0].x % 64, 0);
    assert.equal(room.battleMap.tokens[0].y % 64, 0);

    // 2x2 -> 1x1：中心应重新吸附回格心 (k*64 + 32)
    dmSock.trigger('token:update', { tokenId: 'tok-bear', patch: { sizeInCells: 1 } });
    assert.equal(room.battleMap.tokens[0].x % 64, 32);
    assert.equal(room.battleMap.tokens[0].y % 64, 32);
  });
});

describe('2. 场景切换按图保留迷雾/墙体/陷阱、大型预设对齐与孤儿怪物清理', () => {
  test('Scene A -> Scene B -> Scene A 往返保留迷雾与墙体，大型预设对齐且清理孤儿怪物', () => {
    const { room, dmSock } = createMapHarness();
    dmSock.trigger('dm:module-set', {
      module: {
        meta: { title: '双场景测试', summary: '', levelRange: '1-3', dmNotes: '' },
        scenes: [
          {
            id: 'sc-a',
            chapter: '1',
            title: '场景 A',
            status: 'active',
            readAloud: '',
            dmSecrets: '',
            linkedMapId: 'map-a',
            linkedEntityIds: ['ent-ogre'],
            handouts: [],
            branches: [],
          },
          {
            id: 'sc-b',
            chapter: '1',
            title: '场景 B',
            status: 'unvisited',
            readAloud: '',
            dmSecrets: '',
            linkedMapId: 'map-b',
            linkedEntityIds: [],
            handouts: [],
            branches: [],
          },
        ],
        maps: [
          {
            id: 'map-a',
            name: '洞穴 A',
            gridSize: 64,
            presetTokens: [{ entityId: 'ent-ogre', x: 4, y: 4, sizeInCells: 2, isHidden: false }],
          },
          {
            id: 'map-b',
            name: '密室 B',
            gridSize: 64,
            presetTokens: [],
          },
        ],
        entities: [
          {
            id: 'ent-ogre',
            name: '食人魔',
            role: 'Monster',
            hp: 59,
            ac: 11,
            initBonus: -1,
            actions: '',
            personality: '',
          },
        ],
      },
      activeSceneId: 'sc-a',
    });

    // 1. 进入场景 A：2x2 食人魔预设坐标 (4,4) 必须落格线交点 (4*64 + 64 = 320)，而非半格偏移 288!
    dmSock.trigger('dm:scene-activate', { sceneId: 'sc-a', switchMap: true });
    const ogreTok = room.battleMap.tokens.find((t) => t.name === '食人魔');
    assert.ok(ogreTok);
    assert.equal(ogreTok.x, 320);
    assert.equal(ogreTok.y, 320);

    // 2. 在场景 A 开启迷雾并揭开两格、画一堵墙、加入先攻表（非战斗进行态 activeTurnIndex = -1）
    dmSock.trigger('map:update-fog', { enabled: true, revealCells: ['2,2', '2,3'] });
    room.battleMap.walls = [{ id: 'w1', x1: 64, y1: 64, x2: 192, y2: 64, kind: 'wall' }];
    room.combat.combatants.push({
      id: 'cmb-ogre',
      name: '食人魔',
      type: 'monster',
      entityId: 'ent-ogre',
      initiative: 10,
      initBonus: -1,
      hp: 59,
      maxHp: 59,
      healthTier: 'healthy',
      conditions: [],
    });

    // 3. 切到场景 B：场景 B 迷雾为空，且上一场景的孤儿食人魔应从非战斗先攻表清理
    dmSock.trigger('dm:scene-activate', { sceneId: 'sc-b', switchMap: true });
    assert.equal(room.battleMap.id, 'map-b');
    assert.equal(room.battleMap.fog?.enabled, false);
    assert.equal(room.combat.combatants.length, 0, '非战斗切换场景应自动清理无 Token 孤儿怪物');

    // 4. 切回场景 A：原场景 A 的战争迷雾与墙体必须完整恢复！
    dmSock.trigger('dm:scene-activate', { sceneId: 'sc-a', switchMap: true });
    assert.equal(room.battleMap.id, 'map-a');
    assert.equal(room.battleMap.fog?.enabled, true);
    assert.deepEqual(room.battleMap.fog?.revealedCells, ['2,2', '2,3']);
    assert.equal(room.battleMap.walls?.length, 1);

    // 5. 导出/导入房间快照应保留 mapStatesById
    const snap = roomManager.exportSnapshot(room);
    assert.ok(snap.mapStatesById && snap.mapStatesById['map-b']);
    const room2 = roomManager.createRoom();
    const imp = roomManager.importSnapshot(room2, snap);
    assert.equal(imp.ok, true);
    assert.ok(room2.mapStatesById && room2.mapStatesById['map-b']);
  });
});
