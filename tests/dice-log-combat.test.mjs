/**
 * 掷骰解析引擎、输入安全、盲骰/私密日志防剧透与多伤害类型结算回归测试
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  doubleDamageDiceExpression,
  parseSlashRollCommand,
  rollDiceExpression,
  setDiceRng,
  tryRollDiceExpression,
} from '../shared/dist/index.js';

const { roomManager } = await import('../server/dist/store/roomManager.js');
const { registerDiceHandlers } = await import('../server/dist/sockets/diceHandlers.js');
const { registerCombatHandlers } = await import('../server/dist/sockets/combatHandlers.js');
const { sanitizeLogEntryForRole, sanitizeRoomForRole } = await import(
  '../server/dist/utils/sanitizer.js'
);
const { triggerHazardZonesForCombatant } = await import(
  '../server/dist/utils/combatResolution.js'
);

function withDeterministicRolls(sequence, fn) {
  let i = 0;
  setDiceRng((sides) => {
    const v = sequence[i % sequence.length];
    i += 1;
    return Math.max(1, Math.min(sides, v));
  });
  try {
    return fn();
  } finally {
    setDiceRng(null);
  }
}

function createRoomHarness() {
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
  room.members['pl-1'] = {
    clientId: 'pl-1',
    socketId: 'sock-pl1',
    nickname: '半身人游荡者',
    role: 'PL',
    online: true,
    characterSummary: {
      name: '米洛',
      race: '轻足半身人',
      className: '游荡者',
      level: 5,
      hp: 35,
      maxHp: 35,
      tempHp: 0,
      ac: 15,
      initBonus: 4,
      passivePerception: 14,
      conditions: [],
    },
  };
  room.members['pl-2'] = {
    clientId: 'pl-2',
    socketId: 'sock-pl2',
    nickname: '人类法师',
    role: 'PL',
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

  function makeSocket(clientId, socketId, nickname, role) {
    const handlers = new Map();
    const sock = {
      id: socketId,
      data: { roomCode: room.roomCode, clientId, nickname, role },
      on(event, fn) {
        handlers.set(event, fn);
      },
      emit(event, payload) {
        emitted.push({ channel: socketId, event, payload });
      },
      trigger(event, ...args) {
        const fn = handlers.get(event);
        assert.ok(fn, `Missing handler for ${event}`);
        return fn(...args);
      },
    };
    registerDiceHandlers(io, sock);
    registerCombatHandlers(io, sock);
    return sock;
  }

  const dmSock = makeSocket('dm-1', 'sock-dm', 'DM', 'DM');
  const pl1Sock = makeSocket('pl-1', 'sock-pl1', '半身人游荡者', 'PL');
  const pl2Sock = makeSocket('pl-2', 'sock-pl2', '人类法师', 'PL');
  return { room, io, emitted, dmSock, pl1Sock, pl2Sock };
}

describe('1. 5e 掷骰表达式引擎（括号、kh/kl、重骰、多伤害类型与边界安全）', () => {
  test('支持基础/复合、负数调整值、0、括号优先级、2d20kh1/kl1、4d6kh3 与重骰', () => {
    // (1d8 + 3) * 2 with die=5 => 16
    const parenRes = withDeterministicRolls([5], () => rollDiceExpression('(1d8 + 3) * 2'));
    assert.equal(parenRes.total, 16);

    // Pure 0 / +1-1 should not throw
    assert.equal(rollDiceExpression('0').total, 0);
    assert.equal(rollDiceExpression('+1-1').total, 0);

    // 2d20kh1 with [4, 20] -> kept [20], dropped [4], Nat 20 crit!
    const advRes = withDeterministicRolls([4, 20], () => rollDiceExpression('2d20kh1+5'));
    assert.equal(advRes.total, 25);
    assert.deepEqual(advRes.terms[0].kept, [20]);
    assert.deepEqual(advRes.terms[0].dropped, [4]);
    assert.equal(advRes.isCritSuccess, true);

    // 2d20kl1 with [1, 18] -> kept [1], dropped [18], Nat 1 fumble!
    const disRes = withDeterministicRolls([1, 18], () => rollDiceExpression('2d20kl1-1'));
    assert.equal(disRes.total, 0);
    assert.deepEqual(disRes.terms[0].kept, [1]);
    assert.equal(disRes.isCritFail, true);

    // 4d6kh3 with [2, 6, 4, 5] -> drops 2, total 15
    const statRes = withDeterministicRolls([2, 6, 4, 5], () => rollDiceExpression('4d6kh3'));
    assert.equal(statRes.total, 15);
    assert.deepEqual(statRes.terms[0].dropped, [2]);

    // 2d6r<=2 with [1, 5, 2, 4] -> die1 rerolls 1->5; die2 rerolls 2->4 => total 9
    const rerollRes = withDeterministicRolls([1, 5, 2, 4], () => rollDiceExpression('2d6r<=2'));
    assert.equal(rerollRes.total, 9);
    assert.deepEqual(rerollRes.terms[0].rerolled, [1, 2]);
  });

  test('支持多伤害类型标签与重击翻倍保留标签', () => {
    const res = withDeterministicRolls([6, 4], () =>
      rollDiceExpression('1d8[挥砍] + 1d6[火焰] + 3')
    );
    assert.equal(res.total, 13);
    assert.deepEqual(res.breakdownByType, { 挥砍: 9, 火焰: 4 });
    assert.equal(doubleDamageDiceExpression('1d8[挥砍] + 1d6[火焰] + 3'), '2d8[挥砍] + 2d6[火焰] + 3');
  });

  test('parseSlashRollCommand 正确保留运算符间空格并识别 /pr 私密指令', () => {
    const spaced = parseSlashRollCommand('/r 2d6 + 3 挥砍伤害');
    assert.ok(spaced);
    assert.equal(spaced.expression, '2d6 + 3');
    assert.equal(spaced.label, '挥砍伤害');

    const tagged = parseSlashRollCommand('/r 1d8[挥砍] + 1d6[火焰] + 3 火焰舌');
    assert.ok(tagged);
    assert.equal(tagged.expression, '1d8[挥砍] + 1d6[火焰] + 3');
    assert.equal(tagged.label, '火焰舌');

    const priv = parseSlashRollCommand('/pr 2d20kh1+5 秘密潜行');
    assert.ok(priv);
    assert.equal(priv.isPrivate, true);
    assert.equal(priv.isSecret, false);
    assert.equal(priv.expression, '2d20kh1+5');
    assert.equal(priv.label, '秘密潜行');
  });

  test('拦截极端/非法/DoS 表达式并返回安全错误', () => {
    assert.equal(tryRollDiceExpression('999999d999').ok, false);
    assert.equal(tryRollDiceExpression('1d0').ok, false);
    assert.equal(tryRollDiceExpression('1d-6').ok, false);
    assert.equal(tryRollDiceExpression('(((((((1d6)))))))').ok, false);
    assert.equal(tryRollDiceExpression('1d6r<=6').ok, false);
    // Cumulative dice bypass attempt: 50d6 + 60d6 = 110 > 100
    assert.equal(tryRollDiceExpression('50d6+60d6').ok, false);
    // Excessive expression length
    assert.equal(tryRollDiceExpression('1d6+'.repeat(80) + '1d6').ok, false);
  });
});

describe('2. 服务端防崩溃、暗置 DC/盲骰防剧透、私密频道隔离与多类型抗性', () => {
  test('盲骰出 Nat 20 或半身人出 1 重骰绝不泄漏到公开日志或战报统计', () => {
    const { room, emitted, pl1Sock } = createRoomHarness();

    // Case A: Blind roll Nat 20
    withDeterministicRolls([20], () => {
      pl1Sock.trigger('dice:roll', {
        expression: '1d20+5',
        label: '察觉暗骰',
        meta: { isBlindRoll: true, dcTarget: 15, hideDc: true },
      });
    });

    const plRoomEvents = emitted.filter((e) => e.channel === `room:${room.roomCode}:pl`);
    assert.equal(
      plRoomEvents.filter((e) => e.event === 'log:append').length,
      0,
      'Blind roll must NEVER broadcast to plChannel'
    );
    assert.equal(
      (room.sessionStats?.highlights || []).length,
      0,
      'Blind roll Nat 20 must NOT leak into sessionStats highlights'
    );
    assert.equal(
      room.sessionStats?.byActor?.['半身人游荡者']?.nat20s ?? 0,
      0,
      'Blind roll Nat 20 must NOT increment public byActor nat20s'
    );

    // Case B: Halfling PL blind roll rolls 1 -> rerolls to 16; lucky note must stay DM-only!
    emitted.length = 0;
    withDeterministicRolls([1, 16], () => {
      pl1Sock.trigger('dice:roll', {
        expression: '1d20+4',
        label: '隐匿暗骰',
        meta: { isBlindRoll: true },
      });
    });
    const publicLuckyLeaks = emitted.filter(
      (e) =>
        e.channel === `room:${room.roomCode}:pl` &&
        e.event === 'log:append' &&
        String(e.payload?.entry?.content || '').includes('幸运')
    );
    assert.equal(publicLuckyLeaks.length, 0, 'Halfling Lucky blind-roll note must NOT be public');

    // Roller keeps blind receipt on refresh, PL-2 sees nothing, DM sees only the real roll (no duplicate receipt)
    const pl1State = sanitizeRoomForRole(room, 'PL', 'pl-1');
    const pl2State = sanitizeRoomForRole(room, 'PL', 'pl-2');
    const dmState = sanitizeRoomForRole(room, 'DM', 'dm-1');
    assert.ok(pl1State.logs.some((l) => l.meta?.isBlindReceipt));
    assert.equal(pl2State.logs.some((l) => l.meta?.isBlindReceipt || l.meta?.isBlindRoll), false);
    assert.equal(dmState.logs.some((l) => l.meta?.isBlindReceipt), false);
    assert.ok(dmState.logs.some((l) => l.meta?.isBlindRoll && l.roll?.total === 25));
  });

  test('hideDc 暗置 DC 检定在 PL 帧与刷新快照中完全剥离明文 dcTarget', () => {
    const { room, emitted, pl1Sock } = createRoomHarness();

    withDeterministicRolls([14], () => {
      pl1Sock.trigger('dice:roll', {
        expression: '1d20+3',
        label: '洞悉检定',
        meta: { dcTarget: 16, hideDc: true },
      });
    });

    const plLogEmit = emitted.find(
      (e) => e.channel === `room:${room.roomCode}:pl` && e.event === 'log:append'
    );
    const dmLogEmit = emitted.find(
      (e) => e.channel === `room:${room.roomCode}:dm` && e.event === 'log:append'
    );
    assert.ok(plLogEmit && dmLogEmit);
    assert.equal(plLogEmit.payload.entry.meta.dcTarget, undefined, 'PL must not receive secret dcTarget');
    assert.equal(plLogEmit.payload.entry.meta.dcSuccess, true);
    assert.equal(dmLogEmit.payload.entry.meta.dcTarget, 16, 'DM retains exact dcTarget');

    const sanitizedPl = sanitizeLogEntryForRole(dmLogEmit.payload.entry, 'PL');
    assert.equal(sanitizedPl.meta?.dcTarget, undefined);
  });

  test('私密掷骰 (/pr) 仅投掷者与 DM 可见，同房其他 PL 无法窃听（实时+刷新）', () => {
    const { room, emitted, pl1Sock } = createRoomHarness();

    withDeterministicRolls([17], () => {
      pl1Sock.trigger('chat:send', { text: '/pr 1d20+4 偷偷摸钥匙' });
    });

    const sentToDm = emitted.some(
      (e) => e.channel === `room:${room.roomCode}:dm` && e.event === 'log:append' && e.payload.entry.title === '偷偷摸钥匙'
    );
    const sentToPl1 = emitted.some(
      (e) => e.channel === 'sock-pl1' && e.event === 'log:append' && e.payload.entry.title === '偷偷摸钥匙'
    );
    const sentToPl2OrBroadcast = emitted.some(
      (e) =>
        (e.channel === 'sock-pl2' || e.channel === `room:${room.roomCode}:pl`) &&
        e.event === 'log:append' &&
        e.payload.entry.title === '偷偷摸钥匙'
    );
    assert.equal(sentToDm, true);
    assert.equal(sentToPl1, true);
    assert.equal(sentToPl2OrBroadcast, false);

    // Verify refresh snapshot isolation
    assert.ok(sanitizeRoomForRole(room, 'PL', 'pl-1').logs.some((l) => l.title === '偷偷摸钥匙'));
    assert.equal(
      sanitizeRoomForRole(room, 'PL', 'pl-2').logs.some((l) => l.title === '偷偷摸钥匙'),
      false
    );
    assert.ok(sanitizeRoomForRole(room, 'DM', 'dm-1').logs.some((l) => l.title === '偷偷摸钥匙'));
  });

  test('combat:use-item 传入非法 diceExpr 安全返回错误而不崩溃', () => {
    const { room, pl1Sock } = createRoomHarness();
    room.combat.combatants.push({
      id: 'cmb-pc1',
      name: '米洛',
      type: 'pc',
      ownerClientId: 'pl-1',
      initiative: 15,
      initBonus: 4,
      hp: 20,
      maxHp: 35,
      tempHp: 0,
      ac: 15,
      conditions: [],
    });

    let ackRes = null;
    pl1Sock.trigger(
      'combat:use-item',
      {
        actorCombatantId: 'cmb-pc1',
        actorName: '米洛',
        targetCombatantId: 'cmb-pc1',
        itemName: '恶意药水',
        effectType: 'heal',
        diceExpr: '999999d999',
      },
      (res) => {
        ackRes = res;
      }
    );
    assert.ok(ackRes);
    assert.equal(ackRes.ok, false);
    assert.equal(room.combat.combatants[0].hp, 20);
  });

  test('多伤害类型掷骰按各类型独立结算抗性/免疫（如 1d8[挥砍] + 1d6[火焰]）', () => {
    const { room, dmSock } = createRoomHarness();
    room.combat.combatants.push({
      id: 'cmb-mon1',
      name: '烈焰幽影',
      type: 'monster',
      initiative: 10,
      initBonus: 2,
      hp: 50,
      maxHp: 50,
      tempHp: 0,
      ac: 13,
      conditions: [],
      immunities: ['火焰'],
      resistances: ['挥砍'],
    });

    // 1d8[挥砍]=8 (resisted -> 4), 1d6[火焰]=6 (immune -> 0) => total HP lost = 4 (50 -> 46)
    withDeterministicRolls([8, 6], () => {
      dmSock.trigger('dice:roll', {
        expression: '1d8[挥砍] + 1d6[火焰]',
        label: '火焰长剑',
        meta: {
          targetCombatantId: 'cmb-mon1',
          applyEffect: 'damage',
          isMagicalOrSilvered: true,
        },
      });
    });

    assert.equal(room.combat.combatants[0].hp, 46);
  });

  test('哈达之饥 (hunger_of_hadar) 严格拆分为回合始纯寒冷（无豁免）+ 回合末敏豁纯强酸', () => {
    const { room, io } = createRoomHarness();
    const mon = {
      id: 'cmb-ice-troll',
      name: '冰霜巨魔',
      type: 'monster',
      initiative: 12,
      initBonus: 1,
      hp: 60,
      maxHp: 60,
      tempHp: 0,
      ac: 14,
      conditions: [],
      immunities: ['寒冷'],
      vulnerabilities: ['强酸'],
    };
    room.combat.combatants.push(mon);
    room.battleMap.tokens.push({
      id: 'tok-ice-troll',
      name: '冰霜巨魔',
      kind: 'Monster',
      x: 160,
      y: 160,
      sizeInCells: 1,
      color: '#38bdf8',
      isHidden: false,
    });
    room.battleMap.hazardZones.push({
      id: 'hz-hoh-1',
      name: '哈达之饥',
      kind: 'hunger_of_hadar',
      shape: 'sphere',
      x: 160,
      y: 160,
      sizeFt: 20,
      casterName: '邪术师',
      color: '#7e22ce',
      saveAbility: 'dex',
      saveDc: 15,
      damageExpr: '2d6',
      damageType: '寒冷',
      saveHalfOnSuccess: false,
      difficultTerrain: true,
      blocksSight: true,
    });

    // Entry: no damage
    withDeterministicRolls([5, 5], () => {
      triggerHazardZonesForCombatant(io, room, mon, 'enter');
    });
    assert.equal(mon.hp, 60);

    // Turn start: 2d6 Cold -> immune to Cold => 0 damage (still 60 HP)
    withDeterministicRolls([6, 6], () => {
      triggerHazardZonesForCombatant(io, room, mon, 'turn_start');
    });
    assert.equal(mon.hp, 60);

    // Turn end: 2d6 Acid (3+3=6) + DEX save (roll=2 < DC 15 fails) -> vulnerable to Acid => 12 damage (60 -> 48)
    withDeterministicRolls([3, 3, 2], () => {
      triggerHazardZonesForCombatant(io, room, mon, 'turn_end');
    });
    assert.equal(mon.hp, 48);
  });

  test('AoE 豁免批次与多目标按 breakdownByType 独立结算双伤害类型抗性/免疫', () => {
    const { room, dmSock } = createRoomHarness();
    const fireElem = {
      id: 'cmb-fe',
      name: '火元素',
      type: 'monster',
      initiative: 12,
      initBonus: 2,
      hp: 80,
      maxHp: 80,
      tempHp: 0,
      ac: 13,
      conditions: [],
      immunities: ['火焰'],
    };
    const angel = {
      id: 'cmb-ang',
      name: '光耀哨卫',
      type: 'monster',
      initiative: 11,
      initBonus: 2,
      hp: 80,
      maxHp: 80,
      tempHp: 0,
      ac: 15,
      conditions: [],
      resistances: ['光耀'],
    };
    room.combat.combatants.push(fireElem, angel);

    // Initiate Flame Strike style save batch (DC 15 DEX, half on success)
    // Deterministic monster saves: fireElem rolls 2 (fail), angel rolls 18 (pass!)
    let batchId = '';
    withDeterministicRolls([2, 18], () => {
      dmSock.trigger(
        'combat:initiate-save',
        {
          effectName: '焰击术',
          targetCombatantIds: ['cmb-fe', 'cmb-ang'],
          saveAbility: 'dex',
          saveDc: 15,
          damageExpr: '2d6[火焰]+2d6[光耀]',
          damageType: '火焰',
          saveHalfOnSuccess: true,
        },
        (res) => {
          assert.equal(res.ok, true);
          batchId = res.batchId;
        }
      );
    });
    assert.ok(batchId);

    // Roll 2d6[火焰] (5+5=10) + 2d6[光耀] (4+4=8)
    // fireElem (failed): 10 Fire (immune->0) + 8 Radiant = 8 dmg => 80 -> 72
    // angel (passed, half): 5 Fire + floor(4/2)=2 Radiant = 7 dmg => 80 -> 73
    withDeterministicRolls([5, 5, 4, 4], () => {
      dmSock.trigger('dice:roll', {
        expression: '2d6[火焰]+2d6[光耀]',
        label: '焰击术伤害',
        meta: {
          applyEffect: 'damage',
          saveBatchId: batchId,
        },
      });
    });

    assert.equal(fireElem.hp, 72);
    assert.equal(angel.hp, 73);
  });
});
