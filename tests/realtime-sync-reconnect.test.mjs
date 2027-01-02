/**
 * 前后端实时同步、并发冲突防护、多标签页顶号、容量上限与空房回收回归测试
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

const { MAX_MEMBERS_PER_ROOM, roomManager } = await import('../server/dist/store/roomManager.js');
const { registerRoomHandlers } = await import('../server/dist/sockets/roomHandlers.js');
const { registerMapHandlers } = await import('../server/dist/sockets/mapHandlers.js');

function createSyncHarness() {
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
    const joinedRooms = new Set();
    const sock = {
      id: socketId,
      data: {},
      joinedRooms,
      on(event, fn) {
        handlers.set(event, fn);
      },
      join(ch) {
        joinedRooms.add(ch);
      },
      leave(ch) {
        joinedRooms.delete(ch);
      },
      emit(event, payload) {
        emitted.push({ channel: socketId, event, payload });
      },
      to(channel) {
        return {
          emit(event, payload) {
            emitted.push({ channel: `others:${socketId}->${channel}`, event, payload });
          },
        };
      },
      trigger(event, ...args) {
        const fn = handlers.get(event);
        assert.ok(fn, `Missing handler for ${event}`);
        return fn(...args);
      },
    };
    socketsMap.set(socketId, sock);
    registerRoomHandlers(io, sock);
    registerMapHandlers(io, sock);
    return sock;
  }

  return { io, emitted, makeSocket, socketsMap };
}

describe('1. 并发冲突防护与多标签页接管', () => {
  test('活跃战斗中 character:sync-summary 不允许旧本地 HP/状态反向覆盖服务端权威扣血，但保留狂暴与专注切换', () => {
    const { makeSocket } = createSyncHarness();
    const dm = makeSocket('sock-dm');
    const pl = makeSocket('sock-pl1');

    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-1' }, (res) => {
      assert.equal(res.ok, true);
      roomCode = res.state.roomCode;
    });
    pl.trigger('room:join', { roomCode, nickname: '战士', role: 'PL', clientId: 'pl-1' }, (res) => {
      assert.equal(res.ok, true);
    });

    const room = roomManager.getRoom(roomCode);
    room.combat.activeTurnIndex = 0;
    room.combat.combatants.push({
      id: 'cmb-pl1',
      name: '索林',
      type: 'pc',
      ownerClientId: 'pl-1',
      initiative: 15,
      initBonus: 2,
      hp: 12, // DM/monster just reduced HP from 30 -> 12 and applied 麻痹!
      maxHp: 30,
      tempHp: 0,
      ac: 18,
      conditions: ['麻痹'],
    });

    // PL spends a spell slot / rage and emits stale summary with old hp: 30 & conditions: ['狂暴']
    pl.trigger('character:sync-summary', {
      name: '索林',
      race: '矮人',
      className: '野蛮人',
      level: 3,
      hp: 30,
      maxHp: 30,
      tempHp: 5,
      ac: 19,
      initBonus: 2,
      passivePerception: 12,
      conditions: ['狂暴'],
      concentrating: false,
    });

    const cmb = room.combat.combatants[0];
    assert.equal(cmb.hp, 12, 'Stale PL summary MUST NOT overwrite server combatant HP');
    assert.equal(cmb.tempHp, 0, 'Stale PL summary MUST NOT overwrite server TempHP');
    assert.equal(cmb.ac, 19, 'Non-combat-mutated AC still syncs cleanly');
    assert.ok(cmb.conditions.includes('麻痹'), 'Server-applied condition MUST NOT be wiped');
    assert.ok(cmb.conditions.includes('狂暴'), 'Self-managed Rage toggle MUST still work');
    assert.equal(room.members['pl-1'].characterSummary.hp, 12, 'Member summary stays mirrored to authoritative HP');
  });

  test('同浏览器双标签页同 clientId 进房时，服务端顶掉旧标签页并保持新标签页在线', () => {
    const { emitted, makeSocket } = createSyncHarness();
    const dm = makeSocket('sock-dm');
    const tabA = makeSocket('sock-tab-a');
    const tabB = makeSocket('sock-tab-b');

    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-2' }, (res) => {
      roomCode = res.state.roomCode;
    });

    let tokA = '';
    tabA.trigger('room:join', { roomCode, nickname: '法师', role: 'PL', clientId: 'pl-same' }, (res) => {
      assert.equal(res.ok, true);
      tokA = res.sessionToken;
    });

    tabB.trigger(
      'room:join',
      { roomCode, nickname: '法师', role: 'PL', clientId: 'pl-same', sessionToken: tokA },
      (res) => {
        assert.equal(res.ok, true);
      }
    );

    const replacedEvent = emitted.find((e) => e.channel === 'sock-tab-a' && e.event === 'room:replaced');
    assert.ok(replacedEvent, 'Old Tab A should receive room:replaced');
    assert.equal(tabA.data.roomCode, undefined, 'Old Tab A roomCode should be cleared');
    assert.equal(tabA.joinedRooms.size, 0, 'Old Tab A should leave all room channels');

    const room = roomManager.getRoom(roomCode);
    assert.equal(room.members['pl-same'].socketId, 'sock-tab-b');
    assert.equal(room.members['pl-same'].online, true);

    // Disconnecting Tab A later must NOT mark Tab B offline!
    tabA.trigger('disconnect');
    assert.equal(room.members['pl-same'].online, true);
  });

  test('token:move 合法移动不向发送者回流抖动，但非法穿墙/禁移仍向发送者纠偏回弹', () => {
    const { emitted, makeSocket } = createSyncHarness();
    const dm = makeSocket('sock-dm');
    const pl = makeSocket('sock-pl');

    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-3' }, (res) => {
      roomCode = res.state.roomCode;
    });
    pl.trigger('room:join', { roomCode, nickname: '游侠', role: 'PL', clientId: 'pl-3' }, () => {});

    const room = roomManager.getRoom(roomCode);
    room.battleMap.tokens.push({
      id: 'tok-pl3',
      name: '游侠',
      kind: 'PC',
      ownerClientId: 'pl-3',
      x: 96,
      y: 96,
      sizeInCells: 1,
      color: '#38bdf8',
      isHidden: false,
    });

    emitted.length = 0;
    pl.trigger('token:move', { tokenId: 'tok-pl3', x: 160, y: 96 });
    assert.equal(room.battleMap.tokens[0].x, 160);
    // Should use socket.to(...) (`others:sock-pl->...`), NOT echo directly to sock-pl
    assert.equal(
      emitted.some((e) => e.channel === 'sock-pl' && e.event === 'token:moved'),
      false,
      'Valid move should not echo back to sender'
    );
    assert.equal(
      emitted.some((e) => e.channel.startsWith('others:sock-pl->') && e.event === 'token:moved'),
      true,
      'Valid move must broadcast to other room members'
    );

    // Now add a wall blocking move back to x=32 and verify sender receives correction
    room.battleMap.walls.push({ id: 'w1', x1: 128, y1: 0, x2: 128, y2: 300, kind: 'wall', isOpen: false });
    emitted.length = 0;
    pl.trigger('token:move', { tokenId: 'tok-pl3', x: 96, y: 96 });
    assert.equal(room.battleMap.tokens[0].x, 160, 'Wall must block move');
    assert.equal(
      emitted.some((e) => e.channel === 'sock-pl' && e.event === 'token:moved' && e.payload.x === 160),
      true,
      'Blocked move must send rollback coordinate directly to sender'
    );
  });
});

describe('2. 房间人数上限与空房快速回收', () => {
  test('单房成员数受 MAX_MEMBERS_PER_ROOM 限制，老成员重连不受阻断，闲置空房 2 小时后自动回收', () => {
    const { makeSocket } = createSyncHarness();
    const dm = makeSocket('sock-dm-cap');
    let roomCode = '';
    dm.trigger('room:create', { nickname: 'DM', role: 'DM', clientId: 'dm-cap' }, (res) => {
      roomCode = res.state.roomCode;
    });

    const tokensByClient = {};
    for (let i = 1; i < MAX_MEMBERS_PER_ROOM; i++) {
      const s = makeSocket(`sock-p-${i}`);
      s.trigger(
        'room:join',
        { roomCode, nickname: `P${i}`, role: 'PL', clientId: `cli-cap-${i}` },
        (res) => {
          assert.equal(res.ok, true);
          tokensByClient[`cli-cap-${i}`] = res.sessionToken;
        }
      );
    }

    // One more brand-new player should be rejected cleanly
    const extra = makeSocket('sock-extra');
    let extraRes = null;
    extra.trigger(
      'room:join',
      { roomCode, nickname: '超员玩家', role: 'PL', clientId: 'cli-cap-overflow' },
      (res) => {
        extraRes = res;
      }
    );
    assert.equal(extraRes.ok, false);
    assert.match(extraRes.error, /上限/);

    // Returning existing member can still rejoin seamlessly!
    const returning = makeSocket('sock-return');
    let returnRes = null;
    returning.trigger(
      'room:join',
      {
        roomCode,
        nickname: 'P1',
        role: 'PL',
        clientId: 'cli-cap-1',
        sessionToken: tokensByClient['cli-cap-1'],
      },
      (res) => {
        returnRes = res;
      }
    );
    assert.equal(returnRes.ok, true);

    // Lightweight abandoned room (1 offline member, 0 combatants) expires after 2h + 1min!
    const idleRoom = roomManager.createRoom();
    idleRoom.members['solo'] = {
      clientId: 'solo',
      socketId: '',
      nickname: 'Solo',
      role: 'DM',
      online: false,
    };
    const threeHoursLater = Date.now() + 3 * 3600 * 1000;
    const pruned = roomManager.pruneExpiredRooms(threeHoursLater);
    assert.ok(pruned >= 1);
    assert.equal(roomManager.getRoom(idleRoom.roomCode), undefined);
  });
});
