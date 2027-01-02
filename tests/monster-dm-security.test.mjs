/**
 * 怪物实例隔离、DM 控场机制与服务端防剧透/权限隔离专项回归测试
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';

import {
  allocateMonsterInstanceNames,
  cloneMonsterStatBlock,
  findSrdMonsterById,
  resolveMonsterStatBlock,
  SRD_MONSTERS,
} from '../shared/dist/index.js';

const { roomManager } = await import('../server/dist/store/roomManager.js');
const { registerCombatHandlers } = await import('../server/dist/sockets/combatHandlers.js');
const { registerDiceHandlers } = await import('../server/dist/sockets/diceHandlers.js');
const { registerMapHandlers } = await import('../server/dist/sockets/mapHandlers.js');
const { registerModuleHandlers } = await import('../server/dist/sockets/moduleHandlers.js');
const { registerTier3Handlers } = await import('../server/dist/sockets/tier3Handlers.js');
const {
  sanitizeCombatantForRole,
  sanitizeCombatForRole,
  sanitizeGroupCheckForRole,
  sanitizeRoomForRole,
  sanitizeSessionStatsForRole,
} = await import('../server/dist/utils/sanitizer.js');
const {
  applyHpDeltaToCombatant,
  initiateSaveBatch,
  resolveTargetSavingThrow,
  useLegendaryResistanceOnSave,
} = await import('../server/dist/utils/combatResolution.js');

function withMockedRolls(sequence, fn) {
  let idx = 0;
  const randomMock = mock.method(Math, 'random', () => {
    const entry = sequence[Math.min(idx, sequence.length - 1)];
    idx += 1;
    return (entry.face - 0.5) / entry.sides;
  });
  try {
    return fn();
  } finally {
    randomMock.mock.restore();
  }
}

function createHarness() {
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
    socketId: 'sock-pl',
    nickname: '艾尔文',
    role: 'PL',
    online: true,
    characterSummary: {
      name: '艾尔文',
      className: '战士',
      level: 5,
      hp: 40,
      maxHp: 40,
      tempHp: 0,
      ac: 16,
      speed: 30,
      initBonus: 2,
    },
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

  function makeSocket(socketId, clientId, nickname, role) {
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
    registerCombatHandlers(io, sock);
    registerDiceHandlers(io, sock);
    registerMapHandlers(io, sock);
    registerModuleHandlers(io, sock);
    registerTier3Handlers(io, sock);
    return sock;
  }

  const dmSock = makeSocket('sock-dm', 'dm-1', 'DM', 'DM');
  const plSock = makeSocket('sock-pl', 'pl-1', '艾尔文', 'PL');
  return { room, io, emitted, dmSock, plSock };
}

describe('1. 同名怪物实例隔离与连续编号', () => {
  test('cloneMonsterStatBlock 深拷贝嵌套属性/数组，修改实例绝不污染模板或兄弟实例', () => {
    const goblin = findSrdMonsterById('srd-goblin');
    assert.ok(goblin);
    const origDex = goblin.abilities.dex;
    const origActionName = goblin.actions[0].name;

    const c1 = cloneMonsterStatBlock(goblin);
    const c2 = resolveMonsterStatBlock({ id: 'g-2', name: '哥布林 #2', statBlock: goblin });

    c1.abilities.dex = 20;
    c1.actions[0].name = '篡改弯刀';
    if (c1.traits[0]) c1.traits[0].description = '篡改特性';

    assert.equal(goblin.abilities.dex, origDex);
    assert.equal(goblin.actions[0].name, origActionName);
    assert.equal(c2.abilities.dex, origDex);
    assert.equal(c2.actions[0].name, origActionName);
  });

  test('allocateMonsterInstanceNames 与分批召唤顺延编号 #1/#2/#3/#4 绝不重名', () => {
    assert.deepEqual(allocateMonsterInstanceNames('地精', 1, []), ['地精']);
    assert.deepEqual(allocateMonsterInstanceNames('地精', 1, ['地精']), ['地精 #2']);
    assert.deepEqual(allocateMonsterInstanceNames('地精', 2, []), ['地精 #1', '地精 #2']);
    assert.deepEqual(allocateMonsterInstanceNames('地精', 2, ['地精 #1', '地精 #2']), [
      '地精 #3',
      '地精 #4',
    ]);

    const { room, dmSock } = createHarness();
    const goblin = findSrdMonsterById('srd-goblin');
    withMockedRolls(
      [
        { face: 12, sides: 20 },
        { face: 10, sides: 20 },
        { face: 8, sides: 20 },
        { face: 6, sides: 20 },
      ],
      () => {
        dmSock.trigger('combat:spawn-from-bestiary', {
          name: '哥布林',
          kind: 'Monster',
          statBlock: goblin,
          count: 2,
          addToMap: true,
          addToInitiative: true,
        });
        dmSock.trigger('combat:spawn-from-bestiary', {
          name: '哥布林',
          kind: 'Monster',
          statBlock: goblin,
          count: 2,
          addToMap: true,
          addToInitiative: true,
        });
      }
    );

    const names = room.combat.combatants.map((c) => c.name).sort();
    assert.deepEqual(names, ['哥布林 #1', '哥布林 #2', '哥布林 #3', '哥布林 #4']);
    const entityIds = new Set(room.combat.combatants.map((c) => c.entityId));
    assert.equal(entityIds.size, 4, '每个实例必须有独立 entityId');

    // 修改其中 1 只的 HP/speed 不应影响其余 3 只
    const target = room.combat.combatants[0];
    dmSock.trigger('combat:dm-override', {
      combatantId: target.id,
      patch: { hp: 2, speed: 50 },
    });
    const others = room.combat.combatants.filter((c) => c.id !== target.id);
    assert.ok(others.every((o) => o.hp === 7 && o.statBlock?.speed === 30));
    assert.equal(goblin.speed, 30, 'SRD 原模板速度不得被污染');
  });

  test('模组预设同 entityId 多只 Token 自动分配唯一实例 ID 与编号，拉入先攻 1 对 1 绑定', () => {
    const { room, dmSock } = createHarness();
    dmSock.trigger('dm:module-set', {
      module: {
        meta: { title: '测试模组', summary: '', levelRange: '1', dmNotes: '' },
        scenes: [
          {
            id: 'sc-1',
            chapter: '1',
            title: '伏击',
            status: 'active',
            readAloud: '',
            dmSecrets: '',
            linkedMapId: 'map-1',
            linkedEntityIds: ['ent-gob'],
            handouts: [],
            branches: [],
          },
        ],
        maps: [
          {
            id: 'map-1',
            name: '林道',
            gridSize: 64,
            presetTokens: [
              { entityId: 'ent-gob', x: 3, y: 3, isHidden: true },
              { entityId: 'ent-gob', x: 5, y: 3, isHidden: true },
            ],
          },
        ],
        entities: [
          {
            id: 'ent-gob',
            name: '黑牙地精',
            role: 'Monster',
            hp: 7,
            ac: 15,
            initBonus: 2,
            actions: '',
            personality: '',
          },
        ],
      },
      activeSceneId: 'sc-1',
    });

    dmSock.trigger('dm:scene-activate', {
      sceneId: 'sc-1',
      switchMap: true,
      spawnPresetTokens: true,
    });
    assert.deepEqual(
      room.battleMap.tokens.map((t) => [t.name, t.entityId]),
      [
        ['黑牙地精 #1', 'ent-gob::1'],
        ['黑牙地精 #2', 'ent-gob::2'],
      ]
    );

    withMockedRolls(
      [
        { face: 14, sides: 20 },
        { face: 9, sides: 20 },
      ],
      () => {
        dmSock.trigger('dm:pull-scene-initiative', { sceneId: 'sc-1' });
      }
    );
    assert.equal(room.combat.combatants.length, 2);
    assert.deepEqual(
      room.combat.combatants.map((c) => c.entityId).sort(),
      ['ent-gob::1', 'ent-gob::2']
    );
  });
});

describe('2. 服务端防剧透裁剪与越权防护', () => {
  test('暗置 DC 群体检定在玩家掷骰后不向 PL 泄露真实 DC 或 passed', () => {
    const { room, emitted, dmSock, plSock } = createHarness();
    let gcId = '';
    dmSock.trigger(
      'check:start-group-check',
      { title: '潜行过哨', checkKind: 'skill', skillKey: 'stealth', dc: 17, hideDc: true },
      (res) => {
        gcId = res.groupCheck.id;
      }
    );
    emitted.length = 0;

    withMockedRolls([{ face: 15, sides: 20 }], () => {
      plSock.trigger('dice:roll', {
        expression: '1d20+4',
        label: '潜行',
        meta: { groupCheckId: gcId },
      });
    });

    const plGcEvt = emitted.find(
      (e) => e.channel === `room:${room.roomCode}:pl` && e.event === 'room:group-check-updated'
    );
    const dmGcEvt = emitted.find(
      (e) => e.channel === `room:${room.roomCode}:dm` && e.event === 'room:group-check-updated'
    );
    assert.ok(dmGcEvt && dmGcEvt.payload.groupCheck.dc === 17);
    assert.ok(plGcEvt, 'PL 应通过 plChannel 收到裁剪后的群体检定更新');
    // 本案仅 1 名在线 PL，掷完即 resolved；验证未 resolved 时的 sanitizeGroupCheckForRole 严格置 0
    const unresolvedPl = sanitizeGroupCheckForRole(
      { ...room.activeGroupCheck, resolved: false },
      'PL'
    );
    assert.equal(unresolvedPl.dc, 0);
    assert.equal(unresolvedPl.results['pl-1'].passed, false);
  });

  test('sessionStats 对 PL 剥离非 PC 怪物承伤统计与隐藏怪物高亮', () => {
    const { room, io } = createHarness();
    const hiddenAssassin = {
      id: 'c-assn',
      name: '暗影刺客',
      type: 'monster',
      initiative: 18,
      initBonus: 4,
      hp: 30,
      maxHp: 30,
      tempHp: 0,
      ac: 16,
      healthTier: 'healthy',
      conditions: [],
      isHidden: true,
    };
    room.combat.combatants.push(hiddenAssassin);
    applyHpDeltaToCombatant(io, room, hiddenAssassin, -30, '火球术', {
      damageType: '火焰',
      attackerName: '艾尔文',
    });

    const dmStats = sanitizeSessionStatsForRole(room.sessionStats, 'DM');
    const plStats = sanitizeSessionStatsForRole(room.sessionStats, 'PL');
    assert.ok(dmStats.byActor['暗影刺客'], 'DM 可看到完整怪物战报');
    assert.equal(plStats.byActor['暗影刺客'], undefined, 'PL 不得看到怪物承伤与隐身怪名');
    assert.equal(plStats.highlights.length, 0, 'PL 不得看到击杀隐藏怪物的亮点剧透');
  });

  test('战争迷雾同步裁剪 PL 先攻表，且非 PC 剥离 entityId/initBonus/turnEconomy/buff.note', () => {
    const { room } = createHarness();
    room.battleMap.gridSize = 64;
    room.battleMap.fog = { enabled: true, revealedCells: ['1,1'] };
    room.battleMap.tokens.push(
      {
        id: 't-vis',
        name: '可见哨兵',
        kind: 'Monster',
        entityId: 'mon-boss-secret',
        x: 96, // cell 1,1 (revealed)
        y: 96,
        sizeInCells: 1,
        color: '#b91c1c',
        isHidden: false,
      },
      {
        id: 't-fog',
        name: '迷雾伏兵',
        kind: 'Monster',
        entityId: 'mon-fog-1',
        x: 320, // cell 5,5 (unrevealed)
        y: 320,
        sizeInCells: 1,
        color: '#b91c1c',
        isHidden: false,
      }
    );
    room.combat.activeTurnIndex = 1; // 迷雾伏兵行动中
    room.combat.lairAction = { enabled: true, name: '红龙岩浆巢穴' };
    room.combat.combatants.push(
      {
        id: 'c-vis',
        name: '可见哨兵',
        type: 'monster',
        entityId: 'mon-boss-secret',
        initiative: 15,
        initBonus: 4,
        hp: 50,
        maxHp: 50,
        ac: 18,
        healthTier: 'healthy',
        conditions: [],
        turnEconomy: {
          actions: 1,
          maxActions: 1,
          bonusActions: 1,
          maxBonusActions: 1,
          reactions: 1,
          maxReactions: 1,
          movementRemaining: 40,
          maxMovement: 40,
        },
        customBuffs: [
          {
            id: 'b1',
            name: '暗影护佑',
            polarity: 'buff',
            acBonus: 3,
            note: 'DM密注：打碎祭坛可解除',
            durationMode: 'permanent',
          },
        ],
      },
      {
        id: 'c-fog',
        name: '迷雾伏兵',
        type: 'monster',
        entityId: 'mon-fog-1',
        initiative: 19,
        initBonus: 3,
        hp: 20,
        maxHp: 20,
        ac: 14,
        healthTier: 'healthy',
        conditions: [],
      }
    );

    const plState = sanitizeRoomForRole(room, 'PL');
    assert.equal(plState.combat.combatants.length, 1, '迷雾中怪物必须从 PL 先攻表隐藏');
    assert.equal(plState.combat.combatants[0].name, '可见哨兵');
    assert.equal(plState.combat.inCombat, true, '隐藏单位行动时 inCombat 仍为 true，避免闪回备战中');
    assert.equal(plState.combat.lairAction, undefined, '首次触发前不剧透 Boss 巢穴名称');

    const visForPl = sanitizeCombatantForRole(room.combat.combatants[0], 'PL');
    assert.equal(visForPl.entityId, undefined);
    assert.equal(visForPl.initBonus, 0);
    assert.equal(visForPl.turnEconomy, undefined);
    assert.equal(visForPl.customBuffs?.[0]?.note, undefined);
    assert.equal(visForPl.customBuffs?.[0]?.acBonus, undefined);
  });

  test('PL 未入战时无权直调 combat:initiate-save 或 map:add-hazard-zone', () => {
    const { plSock } = createHarness();
    let saveRes;
    plSock.trigger(
      'combat:initiate-save',
      { effectName: '伪造雷劈', targetCombatantIds: ['x'], saveAbility: 'dex', saveDc: 99 },
      (res) => {
        saveRes = res;
      }
    );
    assert.equal(saveRes.ok, false);

    let hzRes;
    plSock.trigger(
      'map:add-hazard-zone',
      {
        zone: {
          name: '伪造火墙',
          kind: 'wall_of_fire',
          shape: 'sphere',
          x: 100,
          y: 100,
          sizeFt: 30,
          color: '#f00',
        },
      },
      (res) => {
        hzRes = res;
      }
    );
    assert.equal(hzRes.ok, false);
  });
});

describe('3. 回合指针稳定、传奇抗性完整回滚、巢穴动作与批量显形', () => {
  test('移除当前行动单位与清理当前阵亡怪物时，回合指针顺延不跳人且跨轮加 1', () => {
    const { room, dmSock } = createHarness();
    room.combat.round = 1;
    room.combat.activeTurnIndex = 1; // 怪物 A 行动中
    room.combat.combatants = [
      { id: 'c0', name: '战士', type: 'pc', initiative: 20, initBonus: 2, hp: 30, maxHp: 30, healthTier: 'healthy', conditions: [] },
      { id: 'c1', name: '怪物 A', type: 'monster', initiative: 15, initBonus: 1, hp: 0, maxHp: 10, healthTier: 'dead', conditions: [] },
      { id: 'c2', name: '法师', type: 'pc', initiative: 10, initBonus: 2, hp: 20, maxHp: 20, healthTier: 'healthy', conditions: [] },
    ];

    // 清理处于行动中的阵亡怪物 A -> 应顺延到「法师」（而非跳回索引 0 的战士！）
    dmSock.trigger('combat:clear-dead-monsters', { removeTokens: false });
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex]?.name, '法师');
    assert.equal(room.combat.round, 1);

    // 移除最后一位行动者「法师」-> 应跨轮到第 2 轮「战士」并重置其动作经济！
    room.combat.combatants[0].turnEconomy = {
      actions: 0,
      maxActions: 1,
      bonusActions: 0,
      maxBonusActions: 1,
      reactions: 0,
      maxReactions: 1,
      movementRemaining: 0,
      maxMovement: 30,
    };
    dmSock.trigger('combat:remove-combatant', { combatantId: 'c2' });
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex]?.name, '战士');
    assert.equal(room.combat.round, 2);
    assert.equal(room.combat.combatants[0].turnEconomy.actions, 1);
  });

  test('传奇抗性改判通过时完整回滚缓慢术/变形术等即时副作用，且覆盖单体豁免', () => {
    const { room, io, emitted } = createHarness();
    const lich = findSrdMonsterById('srd-lich');
    const boss = {
      id: 'boss-1',
      name: '巫妖',
      type: 'monster',
      initiative: 16,
      initBonus: 3,
      hp: 135,
      maxHp: 135,
      ac: 17,
      healthTier: 'healthy',
      conditions: [],
      statBlock: cloneMonsterStatBlock(lich),
      legendaryResistances: { current: 3, max: 3 },
      turnEconomy: {
        actions: 1,
        maxActions: 1,
        bonusActions: 1,
        maxBonusActions: 1,
        reactions: 1,
        maxReactions: 1,
        movementRemaining: 30,
        maxMovement: 30,
      },
    };
    room.combat.combatants.push(boss);

    // SaveBatch: 缓慢术失败 -> 使用传奇抗性 -> slowedActive 必须被完整撤销
    const batch = withMockedRolls([{ face: 1, sides: 20 }], () =>
      initiateSaveBatch(io, room, 'sock-pl', {
        sourceName: '艾尔文',
        effectName: '缓慢术',
        targetCombatantIds: ['boss-1'],
        saveAbility: 'wis',
        saveDc: 25,
      })
    );
    assert.equal(boss.slowedActive, true);

    const lrRes = useLegendaryResistanceOnSave(io, room, batch.id, 'boss-1');
    assert.equal(lrRes.ok, true);
    assert.equal(lrRes.remaining, 2);
    assert.equal(boss.slowedActive, false, '传奇抗性必须回滚缓慢术标记');
    assert.equal((boss.customBuffs || []).some((b) => /缓慢术/.test(b.name)), false);

    // 单体豁免（resolveTargetSavingThrow）失败 -> 也应推给 DM 一个带传奇抗性改判入口的 SaveBatch！
    emitted.length = 0;
    withMockedRolls([{ face: 1, sides: 20 }], () => {
      resolveTargetSavingThrow(io, room, boss, {
        sourceName: '灵体卫士',
        effectName: '灵体卫士',
        saveAbility: 'wis',
        saveDc: 25,
        pendingDamage: 18,
        damageType: '光耀',
        saveHalfOnSuccess: true,
      });
    });
    const dmBatchEvt = emitted.find(
      (e) => e.channel === `room:${room.roomCode}:dm` && e.event === 'combat:save-batch-updated'
    );
    assert.ok(dmBatchEvt, '单体豁免失败应为拥有传奇抗性的 Boss 生成 DM 改判批次');
    assert.equal(boss.hp, 135, '等待 DM 决定是否用传奇抗性前不应提前扣血');
  });

  test('全员先攻 >= 20 时，跨轮仍正确触发巢穴动作；一键显形全部隐藏单位生效', () => {
    const { room, dmSock } = createHarness();
    room.combat.lairAction = { enabled: true, name: '烈焰喷泉' };
    room.combat.round = 1;
    room.combat.activeTurnIndex = 0;
    room.combat.combatants = [
      { id: 'h1', name: '游荡者', type: 'pc', initiative: 25, initBonus: 5, hp: 30, maxHp: 30, healthTier: 'healthy', conditions: [] },
      { id: 'h2', name: '红龙', type: 'monster', initiative: 22, initBonus: 2, hp: 200, maxHp: 200, healthTier: 'healthy', conditions: [], isHidden: true },
    ];
    room.battleMap.tokens.push({
      id: 'tok-drag',
      name: '红龙',
      kind: 'Monster',
      x: 200,
      y: 200,
      sizeInCells: 3,
      color: '#b91c1c',
      isHidden: true,
    });

    // 第 1 轮先攻 25 -> 22 -> 第 2 轮先攻 25（跨轮时应补发第 1 轮的先攻 20 巢穴动作！）
    dmSock.trigger('combat:next-turn');
    dmSock.trigger('combat:next-turn');
    assert.equal(room.combat.round, 2);
    assert.equal(room.combat.lairAction.lastTriggeredRound, 1);

    // 批量一键显形
    let revRes;
    dmSock.trigger('combat:reveal-all-hidden', {}, (res) => {
      revRes = res;
    });
    assert.equal(revRes.ok, true);
    assert.equal(revRes.revealedCount, 1);
    assert.equal(room.combat.combatants[1].isHidden, false);
    assert.equal(room.battleMap.tokens[0].isHidden, false);
  });
});
