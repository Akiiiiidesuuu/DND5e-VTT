/**
 * 持久化、Schema 版本迁移、深层 JSON 清洗、整房完整快照与迷雾撤销回归测试
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CHARACTER_SCHEMA_VERSION,
  MODULE_SCHEMA_VERSION,
  sanitizeCharacterSheet5e,
  sanitizeModulePackage5e,
} from '../shared/dist/index.js';

const { roomManager } = await import('../server/dist/store/roomManager.js');
const { registerRoomHandlers } = await import('../server/dist/sockets/roomHandlers.js');
const { registerTier3Handlers } = await import('../server/dist/sockets/tier3Handlers.js');

function createHarness() {
  const emitted = [];
  const socketsMap = new Map();
  const io = {
    sockets: { sockets: socketsMap },
    to(channel) {
      return {
        emit(event, payload) {
          emitted.push({ channel, event, payload });
        },
      };
    },
  };

  function makeSocket(socketId) {
    const handlers = new Map();
    const sock = {
      id: socketId,
      data: {},
      on(event, fn) {
        handlers.set(event, fn);
      },
      join() {},
      leave() {},
      emit(event, payload) {
        emitted.push({ channel: socketId, event, payload });
      },
      trigger(event, ...args) {
        const fn = handlers.get(event);
        assert.ok(fn, `Missing handler for ${event}`);
        return fn(...args);
      },
    };
    socketsMap.set(socketId, sock);
    registerRoomHandlers(io, sock);
    registerTier3Handlers(io, sock);
    return sock;
  }

  return { io, emitted, makeSocket };
}

describe('1. 角色卡与模组深层 JSON 校验与旧存档迁移', () => {
  test('sanitizeCharacterSheet5e 补齐 schemaVersion 与残缺嵌套数组字段，防渲染白屏', () => {
    const legacy = {
      name: '老版本战士',
      level: 99, // clamped to 20
      abilities: { str: 40, dex: -5 },
      attacks: [{ name: '', damageExpr: null }, null, 'bad'],
      knownSpells: [{ level: 12 }, { name: '火球术', level: 3 }],
      inventory: [{ kind: 'unknown_kind', quantity: -3, weightLb: 'NaN' }],
      resources: [{ max: 0, current: 5 }],
      customBuffs: [{ polarity: 'invalid' }],
    };

    const clean = sanitizeCharacterSheet5e(legacy);
    assert.equal(clean.schemaVersion, CHARACTER_SCHEMA_VERSION);
    assert.equal(clean.level, 20);
    assert.equal(clean.abilities.str, 30);
    assert.equal(clean.abilities.dex, 1);
    assert.equal(clean.attacks.length, 1);
    assert.equal(clean.attacks[0].damageExpr, '1d6');
    assert.equal(clean.attacks[0].name, '攻击 1');
    assert.equal(clean.knownSpells[0].level, 9);
    assert.equal(clean.knownSpells[0].name, '法术 1');
    assert.equal(clean.inventory[0].kind, 'gear');
    assert.equal(clean.inventory[0].quantity, 0);
    assert.equal(clean.inventory[0].weightLb, 0);
    assert.equal(clean.resources[0].max, 1);
    assert.equal(clean.resources[0].current, 1);
    assert.equal(clean.customBuffs[0].polarity, 'buff');
  });

  test('sanitizeModulePackage5e 深度清洗残缺 statBlock/handouts/presetTokens 并拒绝非法结构', () => {
    assert.throws(() => sanitizeModulePackage5e({}), /scenes/);

    const mod = sanitizeModulePackage5e({
      scenes: [
        {
          id: 's1',
          title: '地牢入口',
          handouts: [{ content: '一张残页' }, null],
          branches: [{ targetSceneId: 's2' }, { label: '缺目标' }],
        },
      ],
      maps: [
        {
          id: 'm1',
          gridSize: 999,
          presetTokens: [{ entityId: 'e1', x: -5, y: 2, sizeInCells: 10 }, { x: 1, y: 1 }],
        },
      ],
      entities: [
        {
          id: 'e1',
          name: '半残地精',
          hp: -10,
          statBlock: {}, // missing abilities & actions!
        },
      ],
    });

    assert.equal(mod.schemaVersion, MODULE_SCHEMA_VERSION);
    assert.equal(mod.scenes[0].handouts[0].title, '线索 1');
    assert.equal(mod.scenes[0].branches.length, 1);
    assert.equal(mod.maps[0].gridSize, 200);
    assert.equal(mod.maps[0].presetTokens.length, 1);
    assert.equal(mod.maps[0].presetTokens[0].sizeInCells, 4);
    assert.equal(mod.entities[0].hp, 1);
    assert.ok(Array.isArray(mod.entities[0].statBlock.actions));
    assert.equal(mod.entities[0].statBlock.abilities.str, 10);
  });
});

describe('2. 整房完整跑团快照（含全体玩家角色卡/时钟/氛围音）与迷雾撤销', () => {
  test('v2 整房快照完整导出/恢复玩家角色卡与时钟，并拒绝空 JSON 导入', () => {
    const { emitted, makeSocket } = createHarness();
    const dm = makeSocket('sock-dm');
    const pl = makeSocket('sock-pl');

    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-snap' }, (res) => {
      roomCode = res.state.roomCode;
    });
    pl.trigger('room:join', { roomCode, nickname: '圣武士', role: 'PL', clientId: 'pl-snap' }, () => {});

    const room = roomManager.getRoom(roomCode);
    room.gameClock = { totalMinutes: 1320, lastLongRestMinute: 480 };
    room.ambientAudio = { presetId: 'dungeon', playing: true, volume: 0.5 };
    room.members['pl-snap'].levelUpQuota = 2;
    room.members['pl-snap'].characterSheet = sanitizeCharacterSheet5e(
      { name: '乌瑟尔', className: '圣武士', level: 6, hp: { current: 44, max: 52, temp: 5 } },
      '乌瑟尔'
    );

    let exported = null;
    dm.trigger('room:export-snapshot', (res) => {
      assert.equal(res.ok, true);
      exported = res.snapshot;
    });

    assert.equal(exported.version, 2);
    assert.equal(exported.gameClock.totalMinutes, 1320);
    assert.equal(exported.ambientAudio.presetId, 'dungeon');
    assert.ok(exported.savedMembers.some((m) => m.clientId === 'pl-snap' && m.characterSheet.name === '乌瑟尔'));

    // Reject empty/invalid snapshot
    let badRes = null;
    dm.trigger('room:import-snapshot', { snapshot: {} }, (res) => {
      badRes = res;
    });
    assert.equal(badRes.ok, false);
    assert.match(badRes.error, /核心字段/);

    // Mutate room then restore from snapshot -> verifies online PL receives dm:sheet-updated!
    room.gameClock = { totalMinutes: 480 };
    room.members['pl-snap'].characterSheet = sanitizeCharacterSheet5e({ name: '临时白板', level: 1 });
    emitted.length = 0;

    let okRes = null;
    dm.trigger('room:import-snapshot', { snapshot: exported }, (res) => {
      okRes = res;
    });
    assert.equal(okRes.ok, true);
    assert.equal(room.gameClock.totalMinutes, 1320);
    assert.equal(room.members['pl-snap'].characterSheet.name, '乌瑟尔');
    assert.equal(room.members['pl-snap'].characterSheet.level, 6);
    assert.ok(
      emitted.some((e) => e.channel === 'sock-pl' && e.event === 'dm:sheet-updated' && e.payload.sheet.name === '乌瑟尔'),
      'Online PL must receive restored character sheet via dm:sheet-updated'
    );
  });

  test('map:update-fog 支持 setCells 原子恢复，用于迷雾多步撤销', () => {
    const { makeSocket } = createHarness();
    const dm = makeSocket('sock-dm-fog');
    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-fog' }, (res) => {
      roomCode = res.state.roomCode;
    });
    const room = roomManager.getRoom(roomCode);

    dm.trigger('map:update-fog', { enabled: true, revealCells: ['1,1', '1,2'] });
    assert.deepEqual(room.battleMap.fog.revealedCells.sort(), ['1,1', '1,2']);

    dm.trigger('map:update-fog', { enabled: true, revealCells: ['5,5', '5,6'] });
    assert.equal(room.battleMap.fog.revealedCells.length, 4);

    // Undo back to previous snapshot via setCells
    dm.trigger('map:update-fog', { enabled: true, setCells: ['1,1', '1,2'] });
    assert.deepEqual(room.battleMap.fog.revealedCells.sort(), ['1,1', '1,2']);
  });
});
