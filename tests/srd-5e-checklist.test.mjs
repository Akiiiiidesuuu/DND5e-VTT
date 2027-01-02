/**
 * D&D 5e 规则自动化单元测试套件（严格对照《D&D 5e 规则自动化单元测试清单》41 项用例）
 *
 * 规范：
 * 1. 使用 Node 原生 node:test + node:assert/strict，自动由 `npm test` (tests/run-all.mjs) 执行。
 * 2. 所有涉及掷骰的用例全部通过 mock.method(Math, 'random', ...) 固定骰面，100% 确定性。
 * 3. 规则引擎尚未抽离纯函数或缺失校验的条目严格保留 test.todo(...)，不静默删除。
 */
process.env.VTT_PERSIST = '0';

import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';

import {
  applyConChangeRetroactiveHp5e,
  applyDamageModifiers5e,
  applyLongRest5e,
  applyShortRest5e,
  buildSpellSlotsForClassLevel,
  calcAbilityMod,
  calcHitDieAverage,
  calcLevel1MaxHp5e,
  calcLevelUpHpGain5e,
  calcPassivePerception5e,
  calcProficiencyBonus,
  calcTokenMoveCostFt,
  computeAttackAdvantage5e,
  computeConcentrationDc,
  computeEquipmentDerivedStats5e,
  computeMulticlassSpellSlots5e,
  computeUpcastSpellEffect,
  createDefaultCharacter,
  createEmptySpellSlots,
  doubleDamageDiceExpression,
  evaluateAbilityCheckModifiers5e,
  evaluateAttunementChange5e,
  evaluateDeathSaveRoll5e,
  evaluateMulticlassEligibility5e,
  evaluateSavingThrowModifiers5e,
  getCharacterSkillBonus5e,
  getClassLevelUpInfo,
  getExhaustionEffects5e,
  getMulticlassExtraAttackCount5e,
  getPreparedSpellRule5e,
  getPrimaryClassLevel5e,
  getSpellcastingStats5e,
  getTotalCharacterLevel5e,
  getTwoWeaponOffhandAttack5e,
  isClassRitualCaster5e,
  resolveWeaponAttackProfile5e,
  rollDiceExpression,
  scaleCantripDamageExpr,
  spendSpellSlot5e,
  SRD_SPELLS,
  validateEldritchInvocationChoice5e,
  validateFeatChoice5e,
  validateFightingStyleChoice5e,
  validateLevelUpAsiOrFeat5e,
} from '../shared/dist/index.js';

const { roomManager } = await import('../server/dist/store/roomManager.js');
const { registerCombatHandlers } = await import('../server/dist/sockets/combatHandlers.js');
const { registerDiceHandlers } = await import('../server/dist/sockets/diceHandlers.js');
const { applyConditionRespectingImmunity, applyHpDeltaToCombatant } = await import(
  '../server/dist/utils/combatResolution.js'
);
const {
  applyExhaustionLevelEffects,
  clearConcentrationLinks,
  startConcentration,
} = await import('../server/dist/sockets/helpers.js');

// ============================================================================
// Deterministic RNG Mock Helper (NEVER uses real randomness in tests)
// ============================================================================
function withMockedRolls(sequence, fn) {
  let idx = 0;
  const randomMock = mock.method(Math, 'random', () => {
    const entry = sequence[Math.min(idx, sequence.length - 1)];
    idx += 1;
    // entry: { face, sides } -> returns midpoint in [(face-1)/sides, face/sides)
    return (entry.face - 0.5) / entry.sides;
  });
  try {
    return fn();
  } finally {
    randomMock.mock.restore();
  }
}

// ============================================================================
// Lightweight In-Process Socket / Room Harness (Zero network ports, instant)
// ============================================================================
function createInProcessHarness() {
  const emitted = [];
  const fakeIo = {
    to(target) {
      return {
        emit(event, payload) {
          emitted.push({ target, event, payload });
        },
      };
    },
  };

  const room = roomManager.createRoom('DM-Host', 'dm-1', 'sock-dm-1');
  room.members['pl-1'] = {
    clientId: 'pl-1',
    socketId: 'sock-pl-1',
    nickname: '英雄PL',
    role: 'PL',
    online: true,
    characterSummary: {
      name: '艾尔文',
      className: '战士',
      race: '人类',
      level: 5,
      hp: 40,
      maxHp: 40,
      ac: 16,
      initBonus: 2,
      speed: 30,
      conditions: [],
    },
  };

  function makeSocket(id, session) {
    const handlers = new Map();
    const sock = {
      id,
      data: { roomCode: room.roomCode, ...session },
      on(event, handler) {
        handlers.set(event, handler);
      },
      emit(event, payload) {
        emitted.push({ target: id, event, payload });
      },
      trigger(event, payload) {
        const h = handlers.get(event);
        if (!h) throw new Error(`No handler registered for ${event}`);
        let ackResult;
        h(payload, (res) => {
          ackResult = res;
        });
        return ackResult;
      },
    };
    registerCombatHandlers(fakeIo, sock);
    registerDiceHandlers(fakeIo, sock);
    return sock;
  }

  const dmSocket = makeSocket('sock-dm-1', {
    clientId: 'dm-1',
    nickname: 'DM-Host',
    role: 'DM',
  });
  const plSocket = makeSocket('sock-pl-1', {
    clientId: 'pl-1',
    nickname: '英雄PL',
    role: 'PL',
  });

  return { room, fakeIo, dmSocket, plSocket, emitted };
}

// ============================================================================
// 模块 1：基础属性、熟练加值与衍生数值联动（ATTR-01 ~ ATTR-05）
// ============================================================================
describe('模块 1：基础属性、熟练加值与衍生数值联动 (ATTR)', () => {
  test('ATTR-01: 属性调整值公式（含负数向下取整）', () => {
    const cases = [
      [1, -5],
      [8, -1],
      [9, -1],
      [10, 0],
      [11, 0],
      [18, 4],
      [20, 5],
      [30, 10],
    ];
    for (const [score, expected] of cases) {
      assert.equal(calcAbilityMod(score), expected, `score=${score}`);
    }
  });

  test('ATTR-02: 熟练加值阶梯与兼职按总等级计算', () => {
    const cases = [
      [1, 2],
      [4, 2],
      [5, 3],
      [8, 3],
      [9, 4],
      [12, 4],
      [13, 5],
      [16, 5],
      [17, 6],
      [20, 6],
    ];
    for (const [level, expectedPb] of cases) {
      assert.equal(calcProficiencyBonus(level), expectedPb, `level=${level}`);
    }

    // 兼职：同时兼容「包含主职业条目（LevelUpModal 存储格式）」与「仅副职业条目」两种数据结构
    const mcWithPrimary = createDefaultCharacter('主职含内兼职');
    mcWithPrimary.className = '战士';
    mcWithPrimary.level = 7;
    mcWithPrimary.multiclassLevels = [
      { className: '战士', level: 5, hitDie: 10 },
      { className: '法师', level: 2, hitDie: 6 },
    ];
    assert.equal(getPrimaryClassLevel5e(mcWithPrimary), 5);
    assert.equal(getTotalCharacterLevel5e(mcWithPrimary), 7);
    assert.equal(getMulticlassExtraAttackCount5e(mcWithPrimary), 2);
    assert.equal(calcProficiencyBonus(getTotalCharacterLevel5e(mcWithPrimary)), 3);

    const mc = createDefaultCharacter('兼职角色');
    mc.level = 5;
    mc.multiclassLevels = [{ className: '法师', level: 2, hitDie: 6 }];
    const totalLvl = getTotalCharacterLevel5e(mc);
    assert.equal(totalLvl, 5);
    assert.equal(calcProficiencyBonus(totalLvl), 3);
  });

  test('ATTR-03: 技能检定熟练等级（无熟练 / 熟练 / 专精 / 吟游诗人半熟练且不与熟练叠加）', () => {
    const ch = createDefaultCharacter('潜行者');
    ch.className = '战士';
    ch.level = 5; // PB = +3
    ch.abilities.dex = 14; // +2

    ch.skills.stealth = 0;
    assert.equal(getCharacterSkillBonus5e(ch, 'stealth').bonus, 2);

    ch.skills.stealth = 1;
    assert.equal(getCharacterSkillBonus5e(ch, 'stealth').bonus, 5);

    ch.skills.stealth = 2;
    assert.equal(getCharacterSkillBonus5e(ch, 'stealth').bonus, 8);

    // 吟游诗人 5 级（Jack of All Trades）：无熟练时加 floor(3/2)=1 -> +3；已熟练时不叠加仍为 +5
    ch.className = '吟游诗人';
    ch.skills.stealth = 0;
    const jackRes = getCharacterSkillBonus5e(ch, 'stealth');
    assert.equal(jackRes.jackApplied, true);
    assert.equal(jackRes.bonus, 3);

    ch.skills.stealth = 1;
    const profRes = getCharacterSkillBonus5e(ch, 'stealth');
    assert.equal(profRes.jackApplied, false);
    assert.equal(profRes.bonus, 5);
  });

  test('ATTR-04: 被动察觉计算（普通 14 / 优势 19 / 劣势 9 / 优劣势抵消 14）', () => {
    const ch = createDefaultCharacter('哨兵');
    ch.level = 1; // PB = +2
    ch.abilities.wis = 14; // +2
    ch.skills.perception = 1; // +2 => total +4 => base PP = 14

    assert.equal(calcPassivePerception5e(ch), 14);
    assert.equal(calcPassivePerception5e(ch, { advantage: true }), 19);
    assert.equal(calcPassivePerception5e(ch, { disadvantage: true }), 9);
    assert.equal(calcPassivePerception5e(ch, { advantage: true, disadvantage: true }), 14);
  });

  test('ATTR-05: 施法数值连锁更新（4 级 INT 16 -> 5 级 INT 18：DC 13->15，法攻 +5->+7）', () => {
    const wiz = createDefaultCharacter('奥术师');
    wiz.className = '法师';
    wiz.spellcastingAbility = 'int';
    wiz.level = 4; // PB +2
    wiz.abilities.int = 16; // +3

    const lv4 = getSpellcastingStats5e(wiz);
    assert.equal(lv4.spellSaveDc, 13);
    assert.equal(lv4.spellAttackBonus, 5);

    wiz.level = 5; // PB +3
    wiz.abilities.int = 18; // +4
    const lv5 = getSpellcastingStats5e(wiz);
    assert.equal(lv5.spellSaveDc, 15);
    assert.equal(lv5.spellAttackBonus, 7);
  });
});

// ============================================================================
// 模块 2：角色创建与升级自动化（LVL-01 ~ LVL-10）
// ============================================================================
describe('模块 2：角色创建与升级自动化 (LVL)', () => {
  test('LVL-01: 1 级初始最大 HP（战士 d10 体 14 = 12；法师 d6 体 8 = 5）', () => {
    assert.equal(calcLevel1MaxHp5e(10, 14), 12);
    assert.equal(calcLevel1MaxHp5e(6, 8), 5);
  });

  test('LVL-02: 升级固定值公式 (hitDie/2+1) 与 Mock 掷骰加血', () => {
    assert.equal(calcHitDieAverage(6), 4);
    assert.equal(calcHitDieAverage(8), 5);
    assert.equal(calcHitDieAverage(10), 6);
    assert.equal(calcHitDieAverage(12), 7);

    assert.equal(calcLevelUpHpGain5e({ hitDie: 10, conScore: 14, mode: 'average' }), 8);

    // Mock 1d10 掷出 1 + 体质修正 2 = 3
    const rolled = withMockedRolls([{ face: 1, sides: 10 }], () => rollDiceExpression('1d10'));
    assert.equal(rolled.terms[0].rolls[0], 1);
    assert.equal(
      calcLevelUpHpGain5e({
        hitDie: 10,
        conScore: 14,
        mode: 'roll',
        rolledDie: rolled.terms[0].rolls[0],
      }),
      3
    );
  });

  test('LVL-03: 负体质升级最低回血保底（法师 d6 体质 6(-2) 掷骰 1 -> 强制 +1 HP）', () => {
    const rolled = withMockedRolls([{ face: 1, sides: 6 }], () => rollDiceExpression('1d6'));
    assert.equal(rolled.terms[0].rolls[0], 1);
    const gain = calcLevelUpHpGain5e({
      hitDie: 6,
      conScore: 6, // -2
      mode: 'roll',
      rolledDie: rolled.terms[0].rolls[0],
    });
    assert.equal(gain, 1);
  });

  test('LVL-04: 体质调整值变更追溯 HP（5 级体 13->14 最大 HP +5；14->12 同步 -5）', () => {
    const up = applyConChangeRetroactiveHp5e({
      currentMaxHp: 35,
      currentHp: 30,
      level: 5,
      oldConScore: 13, // +1
      newConScore: 14, // +2
    });
    assert.equal(up.delta, 5);
    assert.equal(up.maxHp, 40);
    assert.equal(up.hp, 35);

    const down = applyConChangeRetroactiveHp5e({
      currentMaxHp: 40,
      currentHp: 40,
      level: 5,
      oldConScore: 14, // +2
      newConScore: 12, // +1
    });
    assert.equal(down.delta, -5);
    assert.equal(down.maxHp, 35);
    assert.equal(down.hp, 35);
  });

  test('LVL-05: 子职解锁节点校验（牧师 1 级 / 法师 2 级 / 战士 3 级）', () => {
    assert.equal(getClassLevelUpInfo('cleric', 1).unlocksSubclass, true);
    assert.equal(getClassLevelUpInfo('cleric', 2).unlocksSubclass, false);

    assert.equal(getClassLevelUpInfo('wizard', 1).unlocksSubclass, false);
    assert.equal(getClassLevelUpInfo('wizard', 2).unlocksSubclass, true);

    assert.equal(getClassLevelUpInfo('fighter', 2).unlocksSubclass, false);
    assert.equal(getClassLevelUpInfo('fighter', 3).unlocksSubclass, true);
  });

  test('LVL-06: ASI 上限 20 拦截与专长互斥校验', () => {
    const baseAb = { str: 19, dex: 14, con: 14, int: 10, wis: 10, cha: 10 };

    // 19 试图 +2 -> 超过 20 上限，必须拦截
    const overCap = validateLevelUpAsiOrFeat5e({
      mode: 'asi',
      currentAbilities: baseAb,
      asiPicks: ['str', 'str'],
    });
    assert.equal(overCap.ok, false);

    // 19 + 1 (str) 与 14 + 1 (dex) -> 允许，结果 str=20, dex=15
    const splitOk = validateLevelUpAsiOrFeat5e({
      mode: 'asi',
      currentAbilities: baseAb,
      asiPicks: ['str', 'dex'],
    });
    assert.equal(splitOk.ok, true);
    assert.equal(splitOk.nextAbilities.str, 20);
    assert.equal(splitOk.nextAbilities.dex, 15);

    // 选专长同时传入 ASI 加点 -> 互斥拦截
    const conflict = validateLevelUpAsiOrFeat5e({
      mode: 'feat',
      currentAbilities: baseAb,
      asiPicks: ['str', 'dex'],
      featId: 'alert',
    });
    assert.equal(conflict.ok, false);

    // 纯选专长 -> 允许且属性不被 ASI 改动
    const featOk = validateLevelUpAsiOrFeat5e({
      mode: 'feat',
      currentAbilities: baseAb,
      featId: 'alert',
    });
    assert.equal(featOk.ok, true);
    assert.equal(featOk.nextAbilities.str, 19);

    // 重复专长拦截 + Resilient 已满 20 / 已熟练豁免拦截
    const charWithFeat = createDefaultCharacter('专长测试');
    charWithFeat.abilities = { ...baseAb, con: 20 };
    charWithFeat.savingThrows.str = 1;
    charWithFeat.featuresAndNotes = '• 专长：警觉（Alert）';
    assert.equal(validateFeatChoice5e(charWithFeat, 'alert').ok, false);
    assert.equal(validateFeatChoice5e(charWithFeat, 'tough').ok, true);
    assert.equal(validateFeatChoice5e(charWithFeat, 'resilient', { resilientAbility: 'con' }).ok, false);
    assert.equal(validateFeatChoice5e(charWithFeat, 'resilient', { resilientAbility: 'str' }).ok, false);
    assert.equal(validateFeatChoice5e(charWithFeat, 'resilient', { resilientAbility: 'wis' }).ok, true);
  });

  test('LVL-07: 职业专属选项去重与前置条件校验（重复战斗风格 / 魔能祈唤等级与契约前置 / 游侠宿敌与地形）', () => {
    const fighter = createDefaultCharacter('冠军战士');
    fighter.className = '战士';
    fighter.featuresAndNotes = '战斗风格：防御（Defense）';

    assert.equal(validateFightingStyleChoice5e(fighter, 'defense').ok, false);
    assert.equal(validateFightingStyleChoice5e(fighter, 'dueling').ok, true);

    const warlock2 = createDefaultCharacter('邪术师');
    warlock2.className = '邪术师';
    warlock2.level = 2;
    warlock2.featuresAndNotes = '魔能祈唤：苦痛魔爆（Agonizing Blast）';

    // 重复祈唤拦截
    assert.equal(validateEldritchInvocationChoice5e(warlock2, 'agonizing-blast').ok, false);
    // 2 级选 5 级前置祈唤「嗜血魔刃」-> 拦截
    assert.equal(validateEldritchInvocationChoice5e(warlock2, 'thirsting-blade').ok, false);
    // 5 级但无契约之刃 -> 仍拦截
    warlock2.level = 5;
    assert.equal(validateEldritchInvocationChoice5e(warlock2, 'thirsting-blade').ok, false);
    // 5 级且拥有契约之刃 -> 通过
    assert.equal(
      validateEldritchInvocationChoice5e(warlock2, 'thirsting-blade', { pactBoon: 'pact-blade' }).ok,
      true
    );

    // 游侠宿敌 (Lv.1/6/14) 与偏好地形 (Lv.1/6/10) 节点校验
    assert.equal(getClassLevelUpInfo('ranger', 6).favoredEnemyCount, 1);
    assert.equal(getClassLevelUpInfo('ranger', 6).favoredTerrainCount, 1);
    assert.equal(getClassLevelUpInfo('ranger', 10).favoredTerrainCount, 1);
    assert.equal(getClassLevelUpInfo('ranger', 14).favoredEnemyCount, 1);
  });

  test('LVL-08: 兼职先决条件双边校验（原职业 + 目标职业）', () => {
    // 力量 12、敏捷 10、智力 14 的法师兼职战士（需力13或敏13）-> 拒绝
    const wizLowPhys = createDefaultCharacter('体弱法师');
    wizLowPhys.className = '法师';
    wizLowPhys.abilities = { str: 12, dex: 10, con: 10, int: 14, wis: 10, cha: 10 };
    const r1 = evaluateMulticlassEligibility5e(wizLowPhys, '战士');
    assert.equal(r1.eligible, false);
    assert.ok(r1.reason && r1.reason.length > 0);

    // 力量 13 但智力 12 的法师兼职战士（不满足原职业法师智力 13）-> 同样拒绝
    const wizLowInt = createDefaultCharacter('低智法师');
    wizLowInt.className = '法师';
    wizLowInt.abilities = { str: 13, dex: 10, con: 10, int: 12, wis: 10, cha: 10 };
    const r2 = evaluateMulticlassEligibility5e(wizLowInt, '战士');
    assert.equal(r2.eligible, false);
    assert.ok(r2.reason && r2.reason.length > 0);

    // 力量 13 且智力 13 -> 允许
    wizLowInt.abilities.int = 13;
    assert.equal(evaluateMulticlassEligibility5e(wizLowInt, '战士').eligible, true);
  });

  test('LVL-09: 兼职合并法术位计算（3 牧师 + 4 圣武士 + 3 奥法骑士 = 6 级法术位 4/3/3）', () => {
    const res = computeMulticlassSpellSlots5e([
      { className: '牧师', level: 3 },
      { className: '圣武士', level: 4 },
      { className: '战士', level: 3, subclass: '奥法骑士' },
    ]);
    assert.equal(res.effectiveCasterLevel, 6);
    assert.equal(res.slots[1], 4);
    assert.equal(res.slots[2], 3);
    assert.equal(res.slots[3], 3);
    assert.equal(res.slots[4], 0);
  });

  test('LVL-10: 契约魔法独立计算（3 级邪术师 + 3 级术士）', () => {
    const combined = computeMulticlassSpellSlots5e([
      { className: '邪术师', level: 3 },
      { className: '术士', level: 3 },
    ]);
    assert.equal(combined.effectiveCasterLevel, 3);
    assert.equal(combined.slots[1], 4);
    assert.equal(combined.slots[2], 2);
    assert.equal(combined.slots[3], 0);

    const warlockPact = buildSpellSlotsForClassLevel(
      '邪术师',
      3,
      undefined,
      createEmptySpellSlots(),
      { level: 1, max: 0, used: 0 }
    );
    assert.equal(warlockPact.pactSlots.level, 2);
    assert.equal(warlockPact.pactSlots.max, 2);
  });
});

// ============================================================================
// 模块 3：护甲、装备、负重与同调（GEAR-01 ~ GEAR-06）
// ============================================================================
describe('模块 3：护甲、装备、负重与同调 (GEAR)', () => {
  test('GEAR-01: 各类护甲 AC 计算（无甲 / 轻甲 / 中甲上限+2 / 重甲忽略正负敏捷）', () => {
    const ch = createDefaultCharacter('护甲测试');
    ch.className = '战士';
    ch.featuresAndNotes = ''; // 清除默认角色卡可能携带的防御战斗风格
    ch.abilities.dex = 16; // +3

    // 无甲：10 + 3 = 13
    ch.inventory = [];
    assert.equal(computeEquipmentDerivedStats5e(ch).computedAc, 13);

    // 皮甲 (11, light)：11 + 3 = 14
    ch.inventory = [
      {
        id: 'a1',
        name: '皮甲',
        kind: 'armor',
        armorCategory: 'light',
        armorBaseAc: 11,
        quantity: 1,
        equipped: true,
        summary: '',
      },
    ];
    assert.equal(computeEquipmentDerivedStats5e(ch).computedAc, 14);

    // 鳞甲 (14, medium, max +2)：14 + 2 = 16
    ch.inventory = [
      {
        id: 'a2',
        name: '鳞甲',
        kind: 'armor',
        armorCategory: 'medium',
        armorBaseAc: 14,
        quantity: 1,
        equipped: true,
        summary: '',
      },
    ];
    assert.equal(computeEquipmentDerivedStats5e(ch).computedAc, 16);

    // 链甲 (16, heavy)：忽略正敏捷 (+3) 与负敏捷 (-2)，始终 16
    ch.inventory = [
      {
        id: 'a3',
        name: '链甲',
        kind: 'armor',
        armorCategory: 'heavy',
        armorBaseAc: 16,
        quantity: 1,
        equipped: true,
        summary: '',
      },
    ];
    assert.equal(computeEquipmentDerivedStats5e(ch).computedAc, 16);
    ch.abilities.dex = 6; // -2
    assert.equal(computeEquipmentDerivedStats5e(ch).computedAc, 16);
  });

  test('GEAR-02: 无甲防御与盾牌规则（野蛮人兼容盾牌 AC=17；武僧持盾失效退回 AC=14）', () => {
    const shield = {
      id: 'sh1',
      name: '盾牌',
      kind: 'shield',
      acBonus: 2,
      quantity: 1,
      equipped: true,
      summary: '',
    };

    const barb = createDefaultCharacter('野蛮人');
    barb.className = '野蛮人';
    barb.abilities = { str: 16, dex: 14, con: 16, int: 8, wis: 16, cha: 10 };
    barb.inventory = [shield];
    assert.equal(computeEquipmentDerivedStats5e(barb).computedAc, 17);

    const monk = createDefaultCharacter('武僧');
    monk.className = '武僧';
    monk.abilities = { str: 10, dex: 14, con: 16, int: 10, wis: 16, cha: 10 };
    monk.inventory = [];
    assert.equal(computeEquipmentDerivedStats5e(monk).computedAc, 15); // 10+2+3
    monk.inventory = [shield];
    assert.equal(computeEquipmentDerivedStats5e(monk).computedAc, 14); // 无甲防御失效 -> 10+2+2
  });

  test('GEAR-03: 重甲力量需求（-10 尺移速）、隐匿劣势与矮人免疫减速', () => {
    const plate = {
      id: 'plate',
      name: '板甲',
      kind: 'armor',
      armorCategory: 'heavy',
      armorBaseAc: 18,
      strengthReq: 15,
      stealthDisadvantage: true,
      quantity: 1,
      equipped: true,
      summary: '',
    };

    const human = createDefaultCharacter('人类战士');
    human.race = '人类';
    human.abilities.str = 12;
    human.inventory = [plate];
    const hStats = computeEquipmentDerivedStats5e(human);
    assert.equal(hStats.speedBonus, -10);
    assert.equal(hStats.stealthDisadvantage, true);

    const dwarf = createDefaultCharacter('矮人战士');
    dwarf.race = '矮人';
    dwarf.abilities.str = 12;
    dwarf.inventory = [plate];
    const dStats = computeEquipmentDerivedStats5e(dwarf);
    assert.equal(dStats.speedBonus, 0);
    assert.equal(dStats.stealthDisadvantage, true);
  });

  test('GEAR-04: 武器属性自动匹配（长剑力 / 细剑灵巧敏 / 短弓敏 / 标枪投掷力）', () => {
    const ch = createDefaultCharacter('武器手');
    ch.className = '战士';
    ch.abilities.str = 10; // +0
    ch.abilities.dex = 16; // +3

    const longsword = {
      id: 'w1',
      name: '长剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      damageExpr: '1d8',
      damageType: '挥砍',
      addAbilityToDamage: true,
    };
    const rapier = {
      id: 'w2',
      name: '细剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      damageExpr: '1d8',
      damageType: '穿刺',
      addAbilityToDamage: true,
      weaponProperties: ['finesse'],
    };
    const shortbow = {
      id: 'w3',
      name: '短弓',
      attackType: 'ranged',
      ability: 'dex',
      proficient: true,
      damageExpr: '1d6',
      damageType: '穿刺',
      addAbilityToDamage: true,
    };
    const javelin = {
      id: 'w4',
      name: '标枪',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      damageExpr: '1d6',
      damageType: '穿刺',
      addAbilityToDamage: true,
      weaponProperties: ['thrown'],
    };

    assert.equal(resolveWeaponAttackProfile5e(ch, longsword).effectiveAbility, 'str');
    assert.equal(resolveWeaponAttackProfile5e(ch, rapier).effectiveAbility, 'dex');
    assert.equal(resolveWeaponAttackProfile5e(ch, shortbow).effectiveAbility, 'dex');
    assert.equal(resolveWeaponAttackProfile5e(ch, javelin).effectiveAbility, 'str');
  });

  test('GEAR-05: 双武器战斗副手伤害（无风格不加正调整 / 保留负调整；有风格加正调整）', () => {
    const makeShortsword = (id, slot) => ({
      id,
      name: '短剑',
      kind: 'weapon',
      quantity: 1,
      equipped: true,
      slot,
      summary: '',
      linkedAttack: {
        id: `atk-${id}`,
        name: '短剑',
        attackType: 'melee',
        ability: 'dex',
        proficient: true,
        damageExpr: '1d6',
        damageType: '穿刺',
        addAbilityToDamage: true,
        weaponProperties: ['finesse', 'light'],
      },
    });

    const ch = createDefaultCharacter('双持手');
    ch.className = '战士';
    ch.abilities.str = 10;
    ch.abilities.dex = 16; // +3
    ch.featuresAndNotes = '';
    ch.inventory = [makeShortsword('sw1', 'mainhand'), makeShortsword('sw2', 'offhand')];

    const offhand = getTwoWeaponOffhandAttack5e(ch);
    assert.ok(offhand && offhand.isOffhand, 'dual shortswords generate offhand bonus attack');

    // 无双武器战斗风格：正敏捷 +3 不加 -> 0
    assert.equal(resolveWeaponAttackProfile5e(ch, offhand).effectiveDamageBonus, 0);

    // 负调整值（力8/-1, 敏8/-1）仍需扣除 -> -1
    ch.abilities.str = 8;
    ch.abilities.dex = 8;
    assert.equal(resolveWeaponAttackProfile5e(ch, offhand).effectiveDamageBonus, -1);

    // 拥有「双武器战斗」风格：恢复敏捷 16 (+3) -> 副手伤害加 +3
    ch.abilities.dex = 16;
    ch.featuresAndNotes = '战斗风格：双武器战斗（Two-Weapon Fighting）';
    assert.equal(resolveWeaponAttackProfile5e(ch, offhand).effectiveDamageBonus, 3);
  });

  test('GEAR-06: 魔法物品同调上限 3 件、拦截同名重复同调与解除同调撤销加成', () => {
    const ch = createDefaultCharacter('奇物收藏家');
    ch.abilities.dex = 14; // +2 => unarmored AC = 12
    ch.featuresAndNotes = '';
    ch.inventory = [
      { id: 'm1', name: '防护戒指', kind: 'wondrous', acBonus: 1, saveBonus: 1, requiresAttunement: true, attuned: true, equipped: true, quantity: 1, summary: '' },
      { id: 'm2', name: '防护戒指', kind: 'wondrous', acBonus: 1, saveBonus: 1, requiresAttunement: true, attuned: false, equipped: true, quantity: 1, summary: '' },
      { id: 'm3', name: '防护斗篷', kind: 'wondrous', acBonus: 1, saveBonus: 1, requiresAttunement: true, attuned: true, equipped: true, quantity: 1, summary: '' },
      { id: 'm4', name: '精灵之靴', kind: 'wondrous', requiresAttunement: true, attuned: true, equipped: true, quantity: 1, summary: '' },
      { id: 'm5', name: '火焰抗性戒指', kind: 'wondrous', resistances: ['火焰'], requiresAttunement: true, attuned: false, equipped: true, quantity: 1, summary: '' },
    ];

    // 已同调 3 件 -> 试图同调第 4 件被拦截
    const overLimit = evaluateAttunementChange5e(ch, 'm5');
    assert.equal(overLimit.ok, false);

    // 解除 m4 同调后（现 2/3），试图同调同名「防护戒指」m2 -> 仍被拦截！
    const unattuneM4 = evaluateAttunementChange5e(ch, 'm4');
    assert.equal(unattuneM4.ok, true);
    assert.equal(unattuneM4.attunedCount, 2);

    const dupName = evaluateAttunementChange5e(unattuneM4.nextCharacter, 'm2');
    assert.equal(dupName.ok, false);

    // 解除 m1（防护戒指 AC+1, Save+1）同调 -> AC 与豁免加成同步撤销！
    const beforeUnattune = computeEquipmentDerivedStats5e(unattuneM4.nextCharacter);
    assert.equal(beforeUnattune.computedAc, 14); // 12 + 1(m1) + 1(m3)
    assert.equal(beforeUnattune.saveBonus, 2);

    const unattuneM1 = evaluateAttunementChange5e(unattuneM4.nextCharacter, 'm1');
    assert.equal(unattuneM1.ok, true);
    assert.equal(unattuneM1.nextCharacter.ac, 13);
    assert.equal(computeEquipmentDerivedStats5e(unattuneM1.nextCharacter).saveBonus, 1);
  });
});

// ============================================================================
// 模块 4：战斗流程、先攻与动作经济（COMBAT-01 ~ COMBAT-07）
// ============================================================================
describe('模块 4：战斗流程、先攻与动作经济 (COMBAT)', () => {
  test('COMBAT-01: 先攻排序、同值敏捷/先攻加值稳定排序、跨轮 round+1 与增删参战者指针不漂移', () => {
    const { room, dmSocket } = createInProcessHarness();

    dmSocket.trigger('combat:add-combatant', {
      name: '先攻18',
      type: 'monster',
      hp: 20,
      maxHp: 20,
      ac: 13,
      initBonus: 1,
      initiative: 18,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '同值低敏',
      type: 'monster',
      hp: 20,
      maxHp: 20,
      ac: 13,
      initBonus: 1, // DEX 12 (+1)
      initiative: 12,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '同值高敏',
      type: 'monster',
      hp: 20,
      maxHp: 20,
      ac: 13,
      initBonus: 3, // DEX 16 (+3)
      initiative: 12,
    });

    assert.deepEqual(
      room.combat.combatants.map((c) => c.name),
      ['先攻18', '同值高敏', '同值低敏']
    );

    // 启动第 1 轮并依次推进
    dmSocket.trigger('combat:next-turn');
    assert.equal(room.combat.round, 1);
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex].name, '先攻18');

    dmSocket.trigger('combat:next-turn');
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex].name, '同值高敏');

    // 中途删除当前行动者之前的「先攻18」，当前行动指针应仍精准指向「同值高敏」
    const firstId = room.combat.combatants[0].id;
    dmSocket.trigger('combat:remove-combatant', { combatantId: firstId });
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex].name, '同值高敏');

    // 推进至「同值低敏」，再推进进入第 2 轮并回到首位「同值高敏」
    dmSocket.trigger('combat:next-turn');
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex].name, '同值低敏');
    dmSocket.trigger('combat:next-turn');
    assert.equal(room.combat.round, 2);
    assert.equal(room.combat.combatants[room.combat.activeTurnIndex].name, '同值高敏');
  });

  test('COMBAT-02: 动作经济消耗与下回合开始时重置（反应不提前在回合结束重置）', () => {
    const { room, dmSocket, plSocket } = createInProcessHarness();

    dmSocket.trigger('combat:add-combatant', {
      name: '艾尔文',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 40,
      maxHp: 40,
      ac: 16,
      initBonus: 2,
      speed: 30,
      initiative: 20,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '哥布林',
      type: 'monster',
      hp: 10,
      maxHp: 10,
      ac: 12,
      initBonus: 1,
      speed: 30,
      initiative: 10,
    });

    const pc = room.combat.combatants.find((c) => c.name === '艾尔文');
    dmSocket.trigger('combat:next-turn'); // Round 1: 艾尔文's turn

    plSocket.trigger('combat:spend-economy', { combatantId: pc.id, kind: 'action', delta: -1 });
    plSocket.trigger('combat:spend-economy', { combatantId: pc.id, kind: 'bonus', delta: -1 });
    plSocket.trigger('combat:spend-economy', { combatantId: pc.id, kind: 'movement', delta: -20 });
    plSocket.trigger('combat:spend-economy', { combatantId: pc.id, kind: 'reaction', delta: -1 });

    assert.equal(pc.turnEconomy.actions, 0);
    assert.equal(pc.turnEconomy.bonusActions, 0);
    assert.equal(pc.turnEconomy.movementRemaining, 10);
    assert.equal(pc.turnEconomy.reactions, 0);

    // 推进至哥布林回合：艾尔文的反应不应在回合结束时提前恢复
    dmSocket.trigger('combat:next-turn');
    assert.equal(pc.turnEconomy.reactions, 0);

    // 推进至第 2 轮艾尔文回合开始：四项动作经济全部满值重置
    dmSocket.trigger('combat:next-turn');
    assert.equal(room.combat.round, 2);
    assert.equal(pc.turnEconomy.actions, 1);
    assert.equal(pc.turnEconomy.bonusActions, 1);
    assert.equal(pc.turnEconomy.reactions, 1);
    assert.equal(pc.turnEconomy.movementRemaining, 30);
  });

  test('COMBAT-03: 任意数量优势与劣势完全抵消（2 优势 + 1 劣势 -> 普通单骰）', () => {
    const atkEval = computeAttackAdvantage5e({
      attackerConditions: ['隐形', '中毒'], // 隐形(优) + 中毒(劣)
      targetConditions: ['倒地', '妖火'], // 倒地5尺内(优) + 妖火(优) -> 总计 3 优 + 1 劣
      isMelee: true,
      distanceFt: 5,
    });
    assert.ok(atkEval.advSources.length >= 2);
    assert.equal(atkEval.disSources.length, 1);
    assert.equal(atkEval.mode, 'normal');

    const chkEval = evaluateAbilityCheckModifiers5e({
      ability: 'str',
      conditions: ['中毒'],
      helpedCheck: true,
      isRageStr: true, // 2 优 + 1 劣
    });
    assert.equal(chkEval.mode, 'normal');

    const svEval = evaluateSavingThrowModifiers5e({
      ability: 'dex',
      conditions: ['回避', '束缚'],
      isBarbarianDangerSense: true,
      userMode: 'advantage', // 2 优 + 1 劣
    });
    assert.equal(svEval.mode, 'normal');

    // 抵消后普通单骰只掷 1 枚 d20
    const rolled = withMockedRolls([{ face: 14, sides: 20 }], () =>
      rollDiceExpression('1d20+3', atkEval.mode)
    );
    assert.equal(rolled.terms[0].rolls.length, 1);
    assert.equal(rolled.total, 17);
  });

  test('COMBAT-04: 自然 20 必中与伤害骰翻倍（含偷袭/至圣斩，固定加值不翻倍）+ 自然 1 必失手', () => {
    const { room, dmSocket, plSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '高甲靶',
      type: 'monster',
      hp: 100,
      maxHp: 100,
      ac: 30,
      initBonus: 0,
      initiative: 10,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '低甲靶',
      type: 'monster',
      hp: 100,
      maxHp: 100,
      ac: 5,
      initBonus: 0,
      initiative: 9,
    });
    const highAc = room.combat.combatants.find((c) => c.name === '高甲靶');
    const lowAc = room.combat.combatants.find((c) => c.name === '低甲靶');

    // Mock Nat 20 (+2 = 22) vs AC 30 -> 必中且标记 isCritSuccess
    const critRes = withMockedRolls([{ face: 20, sides: 20 }], () =>
      plSocket.trigger('dice:roll', {
        expression: '1d20+2',
        label: '长剑攻击',
        meta: { isAttack: true, targetCombatantId: highAc.id },
      })
    );
    assert.equal(critRes.ok, true);
    assert.equal(critRes.entry.roll.isCritSuccess, true);
    assert.equal(critRes.entry.meta.attackHit, true);

    // 仅伤害骰数量翻倍（含偷袭 3d6、至圣斩 2d8），固定调整值 +4 不翻倍
    assert.equal(doubleDamageDiceExpression('1d8+3d6+2d8+4'), '2d8+6d6+4d8+4');

    // Mock Nat 1 (+10 = 11) vs AC 5 -> 必失手且标记 isCritFail
    const fumbleRes = withMockedRolls([{ face: 1, sides: 20 }], () =>
      plSocket.trigger('dice:roll', {
        expression: '1d20+10',
        label: '长剑攻击',
        meta: { isAttack: true, targetCombatantId: lowAc.id },
      })
    );
    assert.equal(fumbleRes.ok, true);
    assert.equal(fumbleRes.entry.roll.isCritFail, true);
    assert.equal(fumbleRes.entry.meta.attackHit, false);
  });

  test('COMBAT-05: 临时生命值取高不叠加、优先吸收伤害且普通治疗不恢复 Temp HP', () => {
    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '艾尔文',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 20,
      maxHp: 30,
      ac: 16,
      initBonus: 2,
      initiative: 15,
    });
    const pc = room.combat.combatants[0];
    pc.hp = 20;
    pc.maxHp = 30;
    pc.tempHp = 5;

    // 获得 8 Temp HP -> 取高为 8（不叠加为 13）
    dmSocket.trigger('combat:apply-target-effect', {
      targetCombatantId: pc.id,
      kind: 'temp_hp',
      amount: 8,
      effectName: '虚假生命',
    });
    assert.equal(pc.tempHp, 8);

    // 再获得 3 Temp HP -> 保持 8
    dmSocket.trigger('combat:apply-target-effect', {
      targetCombatantId: pc.id,
      kind: 'temp_hp',
      amount: 3,
      effectName: '微弱护盾',
    });
    assert.equal(pc.tempHp, 8);

    // 受到 10 点伤害 -> Temp HP 8 清零，当前 HP 20 -> 18
    applyHpDeltaToCombatant(fakeIo, room, pc, -10, '火焰箭');
    assert.equal(pc.tempHp, 0);
    assert.equal(pc.hp, 18);

    // 普通治疗 5 点仅恢复当前 HP（18 -> 23），不恢复 Temp HP（仍为 0）
    applyHpDeltaToCombatant(fakeIo, room, pc, 5, '疗伤术');
    assert.equal(pc.hp, 23);
    assert.equal(pc.tempHp, 0);
  });

  test('COMBAT-06: 抗性 / 免疫 / 易伤 / 多来源抗性不叠加（PHB p.197 顺序）', () => {
    // 抗性：floor(15 / 2) = 7
    assert.equal(
      applyDamageModifiers5e(15, '火焰', { resistances: ['火焰'] }).finalDamage,
      7
    );
    // 多抗性来源不叠加（仍是减半 = 7，非四分之一）
    assert.equal(
      applyDamageModifiers5e(15, '火焰', {
        resistances: ['火焰'],
        absorbElementsResistance: '火焰',
        customBuffs: [{ id: 'b1', name: '抗火', polarity: 'buff', resistances: ['火焰'], durationMode: 'permanent' }],
      }).finalDamage,
      7
    );
    // 免疫：0
    assert.equal(
      applyDamageModifiers5e(15, '火焰', { immunities: ['火焰'] }).finalDamage,
      0
    );
    // 易伤：30
    assert.equal(
      applyDamageModifiers5e(15, '火焰', { vulnerabilities: ['火焰'] }).finalDamage,
      30
    );
    // 同时拥有抗性 + 易伤：按 PHB p.197 先抗性向下取整 (floor(15/2)=7) 再易伤翻倍 (7*2=14)
    assert.equal(
      applyDamageModifiers5e(15, '火焰', {
        resistances: ['火焰'],
        vulnerabilities: ['火焰'],
      }).finalDamage,
      14
    );
  });

  test('COMBAT-07: 溢出伤害与即死判定（最大 20 当前 5：24 伤害濒死 / 25 伤害即死）', () => {
    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '勇者甲',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 5,
      maxHp: 20,
      ac: 14,
      initBonus: 1,
      initiative: 15,
    });
    const pc1 = room.combat.combatants[0];
    pc1.hp = 5;
    pc1.maxHp = 20;
    pc1.deathSaves = { successes: 0, failures: 0, stable: false };

    // 24 点伤害：溢出 19 < 20 -> HP 归 0 进入濒死，未即死
    applyHpDeltaToCombatant(fakeIo, room, pc1, -24, '巨斧劈砍');
    assert.equal(pc1.hp, 0);
    assert.equal(pc1.deathSaves.failures, 0);
    assert.ok(pc1.conditions.includes('昏迷'));

    // 复位测试 25 点单次伤害：溢出 20 >= 最大 HP 20 -> 直接标记死亡（3 失败）
    pc1.hp = 5;
    pc1.conditions = [];
    pc1.deathSaves = { successes: 0, failures: 0, stable: false };
    applyHpDeltaToCombatant(fakeIo, room, pc1, -25, '巨龙吐息');
    assert.equal(pc1.hp, 0);
    assert.equal(pc1.deathSaves.failures, 3);
  });
});

// ============================================================================
// 模块 5：死亡豁免、专注与状态联动（COND-01 ~ COND-07）
// ============================================================================
describe('模块 5：死亡豁免、专注与状态联动 (COND)', () => {
  test('COND-01: 死亡豁免基础计数（依次掷 10, 9, 15, 12 -> 3 成功 1 失败变稳定；治疗清零计数）', () => {
    const seq = [10, 9, 15, 12];
    let ds = { successes: 0, failures: 0, stable: false };
    let lastOutcome = 'none';

    withMockedRolls(
      seq.map((face) => ({ face, sides: 20 })),
      () => {
        for (let i = 0; i < seq.length; i++) {
          const r = rollDiceExpression('1d20');
          const evalRes = evaluateDeathSaveRoll5e(ds, r.terms[0].kept[0]);
          ds = evalRes.deathSaves;
          lastOutcome = evalRes.outcome;
        }
      }
    );

    assert.equal(ds.successes, 3);
    assert.equal(ds.failures, 1);
    assert.equal(ds.stable, true);
    assert.equal(lastOutcome, 'stable');

    // 已稳定后不再要求掷死亡豁免
    const afterStable = evaluateDeathSaveRoll5e(ds, 2);
    assert.equal(afterStable.noRollNeeded, true);
    assert.equal(afterStable.deathSaves.failures, 1);

    // 接受任意正数治疗后计数清零
    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '稳定勇者',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 10,
      maxHp: 20,
      ac: 14,
      initBonus: 1,
      initiative: 12,
    });
    const pc = room.combat.combatants[0];
    pc.hp = 0;
    pc.deathSaves = { ...ds };
    applyHpDeltaToCombatant(fakeIo, room, pc, 3, '治愈真言');
    assert.equal(pc.hp, 3);
    assert.equal(pc.deathSaves.successes, 0);
    assert.equal(pc.deathSaves.failures, 0);
    assert.equal(pc.deathSaves.stable, false);
  });

  test('COND-02: 死亡豁免自然 1 (+2 失败死亡) / 自然 20 (恢复 1 HP) / 0 HP 受击 (+1) 与近战重击 (+2)', () => {
    // 已有 1 失败，Mock 掷出自然 1 -> +2 失败达 3 次死亡
    const nat1Res = withMockedRolls([{ face: 1, sides: 20 }], () => {
      const r = rollDiceExpression('1d20');
      return evaluateDeathSaveRoll5e({ successes: 0, failures: 1, stable: false }, r.terms[0].kept[0]);
    });
    assert.equal(nat1Res.deathSaves.failures, 3);
    assert.equal(nat1Res.outcome, 'dead');

    // 已有 2 失败，Mock 掷出自然 20 -> 立即恢复 1 HP、清除濒死计数
    const nat20Res = withMockedRolls([{ face: 20, sides: 20 }], () => {
      const r = rollDiceExpression('1d20');
      return evaluateDeathSaveRoll5e({ successes: 0, failures: 2, stable: false }, r.terms[0].kept[0]);
    });
    assert.equal(nat20Res.hpRestored, 1);
    assert.equal(nat20Res.outcome, 'crit_wake');
    assert.deepEqual(nat20Res.deathSaves, { successes: 0, failures: 0, stable: false });

    // 0 HP 受普通伤害记 1 失败，受 5 尺内近战重击记 2 失败
    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '濒死勇者',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 10,
      maxHp: 20,
      ac: 14,
      initBonus: 1,
      initiative: 12,
    });
    const pc = room.combat.combatants[0];
    pc.hp = 0;
    pc.deathSaves = { successes: 1, failures: 0, stable: false };

    applyHpDeltaToCombatant(fakeIo, room, pc, -4, '普通补刀');
    assert.equal(pc.deathSaves.failures, 1);

    applyHpDeltaToCombatant(fakeIo, room, pc, -6, '5尺近战重击', { isCrit: true });
    assert.equal(pc.deathSaves.failures, 3);
  });

  test('COND-03: 专注检定 DC 公式 max(10, floor(damage/2)) 与受伤触发提醒', () => {
    const cases = [
      [1, 10],
      [19, 10],
      [20, 10],
      [21, 10],
      [30, 15],
    ];
    for (const [dmg, expectedDc] of cases) {
      assert.equal(computeConcentrationDc(dmg), expectedDc, `dmg=${dmg}`);
    }

    const { room, fakeIo, dmSocket, emitted } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '施法者',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 40,
      maxHp: 40,
      ac: 14,
      initBonus: 1,
      initiative: 15,
    });
    const caster = room.combat.combatants[0];
    caster.conditions = ['专注'];

    applyHpDeltaToCombatant(fakeIo, room, caster, -30, '重锤');
    const promptEvt = emitted.find((e) => e.event === 'concentration:prompt');
    assert.ok(promptEvt, 'concentration:prompt emitted to concentrating PC');
    assert.equal(promptEvt.payload.dc, 15);
  });

  test('COND-04: 专注互斥切换、失能打断专注与非专注不打断', () => {
    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '牧师',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 30,
      maxHp: 30,
      ac: 16,
      initBonus: 1,
      initiative: 15,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '盟友',
      type: 'npc',
      faction: 'ally',
      hp: 25,
      maxHp: 25,
      ac: 15,
      initBonus: 1,
      initiative: 12,
    });
    dmSocket.trigger('combat:add-combatant', {
      name: '敌兵',
      type: 'monster',
      hp: 25,
      maxHp: 25,
      ac: 13,
      initBonus: 1,
      initiative: 10,
    });

    const caster = room.combat.combatants.find((c) => c.type === 'pc');
    const ally = room.combat.combatants.find((c) => c.name === '盟友');
    const enemy = room.combat.combatants.find((c) => c.name === '敌兵');

    // 专注《祝福术》
    ally.conditions.push('祝福');
    startConcentration(fakeIo, room, caster, '祝福术');
    caster.concentrationLinks = [{ targetCombatantId: ally.id, condition: '祝福' }];
    assert.ok(caster.conditions.includes('专注'));
    assert.ok(ally.conditions.includes('祝福'));

    // 改施专注《人类定身术》-> 自动终止旧专注，移除盟友「祝福」
    enemy.conditions.push('麻痹');
    startConcentration(fakeIo, room, caster, '人类定身术');
    caster.concentrationLinks = [{ targetCombatantId: enemy.id, condition: '麻痹' }];
    assert.equal(ally.conditions.includes('祝福'), false);
    assert.ok(caster.conditions.includes('专注'));
    assert.equal(caster.concentrationLinks.length, 1);
    assert.equal(caster.concentrationLinks[0].targetCombatantId, enemy.id);

    // 施放非专注效果不打断专注
    applyHpDeltaToCombatant(fakeIo, room, ally, 5, '治疗真言');
    assert.ok(caster.conditions.includes('专注'));

    // 施法者陷入麻痹（失能）-> 立即中断专注并解除敌兵「麻痹」
    applyConditionRespectingImmunity(fakeIo, room, caster, '麻痹', '敌方定身术');
    assert.equal(caster.conditions.includes('专注'), false);
    assert.equal(enemy.conditions.includes('麻痹'), false);
  });

  test('COND-05: 倒地（Prone）攻防联动（5 尺近战优势 / 30 尺远程劣势 / 自身攻击劣势 / 爬行消耗×2）', () => {
    const melee5ft = computeAttackAdvantage5e({
      attackerConditions: [],
      targetConditions: ['倒地'],
      isMelee: true,
      distanceFt: 5,
    });
    assert.equal(melee5ft.mode, 'advantage');

    const ranged30ft = computeAttackAdvantage5e({
      attackerConditions: [],
      targetConditions: ['倒地'],
      isMelee: false,
      distanceFt: 30,
    });
    assert.equal(ranged30ft.mode, 'disadvantage');

    const proneAttacker = computeAttackAdvantage5e({
      attackerConditions: ['倒地'],
      targetConditions: [],
      isMelee: true,
      distanceFt: 5,
    });
    assert.equal(proneAttacker.mode, 'disadvantage');

    const crawl = calcTokenMoveCostFt(0, 0, 64, 0, 64, ['倒地']);
    assert.equal(crawl.isCrawling, true);
    assert.equal(crawl.costFt, 10);
  });

  test('COND-06: 束缚（Restrained）与麻痹（Paralyzed）状态联动引擎校验', () => {
    // 束缚：速度 0（禁止移动）、攻击劣势、敏豁劣势、受击优势
    const restrainedMove = calcTokenMoveCostFt(0, 0, 64, 0, 64, ['束缚']);
    assert.ok(restrainedMove.immobilizedReason);

    const restrainedAtk = computeAttackAdvantage5e({
      attackerConditions: ['束缚'],
      targetConditions: [],
      isMelee: true,
      distanceFt: 5,
    });
    assert.equal(restrainedAtk.mode, 'disadvantage');

    const vsRestrained = computeAttackAdvantage5e({
      attackerConditions: [],
      targetConditions: ['束缚'],
      isMelee: false,
      distanceFt: 30,
    });
    assert.equal(vsRestrained.mode, 'advantage');

    const restrainedDexSave = evaluateSavingThrowModifiers5e({
      ability: 'dex',
      conditions: ['束缚'],
    });
    assert.equal(restrainedDexSave.mode, 'disadvantage');

    // 麻痹：力/敏豁免自动失败，5 尺内命中自动重击
    assert.equal(
      evaluateSavingThrowModifiers5e({ ability: 'str', conditions: ['麻痹'] }).autoFail,
      true
    );
    assert.equal(
      evaluateSavingThrowModifiers5e({ ability: 'dex', conditions: ['麻痹'] }).autoFail,
      true
    );
    const vsParalyzed5ft = computeAttackAdvantage5e({
      attackerConditions: [],
      targetConditions: ['麻痹'],
      isMelee: true,
      distanceFt: 5,
    });
    assert.equal(vsParalyzed5ft.mode, 'advantage');
    assert.equal(vsParalyzed5ft.autoCritOnHit, true);
  });

  test('COND-07: 力竭（Exhaustion）1–6 级累加效果全覆盖', () => {
    const e1 = getExhaustionEffects5e(1);
    assert.equal(e1.abilityCheckDisadv, true);
    assert.equal(e1.speedHalved, false);
    assert.equal(e1.attackSaveDisadv, false);

    const e2 = getExhaustionEffects5e(2);
    assert.equal(e2.abilityCheckDisadv, true);
    assert.equal(e2.speedHalved, true);
    assert.equal(e2.attackSaveDisadv, false);

    const e3 = getExhaustionEffects5e(3);
    assert.equal(e3.abilityCheckDisadv, true);
    assert.equal(e3.speedHalved, true);
    assert.equal(e3.attackSaveDisadv, true);
    assert.equal(e3.maxHpHalved, false);

    const e4 = getExhaustionEffects5e(4);
    assert.equal(e4.abilityCheckDisadv, true);
    assert.equal(e4.attackSaveDisadv, true);
    assert.equal(e4.maxHpHalved, true);

    const e5 = getExhaustionEffects5e(5);
    assert.equal(e5.speedZero, true);
    assert.equal(e5.maxHpHalved, true);
    assert.equal(e5.dead, false);

    const e6 = getExhaustionEffects5e(6);
    assert.equal(e6.dead, true);

    // 联动检验：1 级检定劣势，3 级豁免劣势，服务端 6 级即死
    assert.equal(
      evaluateAbilityCheckModifiers5e({ ability: 'dex', conditions: [], exhaustion: 1 }).mode,
      'disadvantage'
    );
    assert.equal(
      evaluateSavingThrowModifiers5e({ ability: 'con', conditions: [], exhaustion: 3 }).mode,
      'disadvantage'
    );

    const { room, fakeIo, dmSocket } = createInProcessHarness();
    dmSocket.trigger('combat:add-combatant', {
      name: '力竭勇者',
      type: 'pc',
      ownerClientId: 'pl-1',
      hp: 40,
      maxHp: 40,
      ac: 15,
      initBonus: 1,
      speed: 30,
      initiative: 12,
    });
    const pc = room.combat.combatants[0];
    applyExhaustionLevelEffects(fakeIo, room, pc, 4);
    assert.equal(pc.maxHp, 20); // L4 最大 HP 减半
    applyExhaustionLevelEffects(fakeIo, room, pc, 6);
    assert.equal(pc.hp, 0);
    assert.equal(pc.deathSaves?.failures, 3);
  });
});

// ============================================================================
// 模块 6：施法、升环与休整恢复（SPELL-01 ~ SPELL-04, REST-01 ~ REST-02）
// ============================================================================
describe('模块 6：施法、升环与休整恢复 (SPELL & REST)', () => {
  test('SPELL-01: 法术位扣减、耗尽拦截与仪式施法不消耗法术位', () => {
    const wiz = createDefaultCharacter('法师');
    wiz.className = '法师';
    wiz.spellSlots = createEmptySpellSlots();
    wiz.spellSlots[1] = { max: 1, used: 0 };
    wiz.spellSlots[2] = { max: 0, used: 0 };

    // 第 1 次施放 1 环 -> 成功且 1 环归 0
    const first = spendSpellSlot5e(wiz, { spellLevel: 1, castLevel: 1 });
    assert.equal(first.ok, true);
    assert.equal(first.slotConsumed, true);
    assert.equal(first.nextCharacter.spellSlots[1].used, 1);

    // 第 2 次施放 1 环 -> 拦截且无高位法术位
    const second = spendSpellSlot5e(first.nextCharacter, { spellLevel: 1, castLevel: 1 });
    assert.equal(second.ok, false);
    assert.deepEqual(second.availableHigherLevels, []);

    // 仪式施法不消耗法术位（即使法术位为 0 也允许法师仪式施放）
    const ritual = spendSpellSlot5e(first.nextCharacter, { spellLevel: 1, isRitual: true });
    assert.equal(ritual.ok, true);
    assert.equal(ritual.slotConsumed, false);
    assert.equal(ritual.nextCharacter.spellSlots[1].used, 1);
  });

  test('SPELL-02: 升环施法缩放（5 环施放 3 环火球术 8d6 -> 10d6）且拦截低于基础环阶', () => {
    const fireball = SRD_SPELLS.find((s) => s.id === 'sp-fireball');
    assert.ok(fireball);
    assert.equal(fireball.level, 3);
    assert.equal(fireball.damageExpr, '8d6');

    const up5 = computeUpcastSpellEffect(fireball, 5);
    assert.equal(up5.damageExpr, '10d6');

    // 校验不可用低于法术基础环阶的法术位施放（2 环施放 3 环火球术 -> 拒绝）
    const wiz = createDefaultCharacter('法师');
    wiz.className = '法师';
    wiz.spellSlots = createEmptySpellSlots();
    wiz.spellSlots[2] = { max: 3, used: 0 };
    wiz.spellSlots[5] = { max: 1, used: 0 };

    const tooLow = spendSpellSlot5e(wiz, { spellLevel: 3, castLevel: 2 });
    assert.equal(tooLow.ok, false);

    // 扣除 1 个 5 环法术位成功
    const cast5 = spendSpellSlot5e(wiz, { spellLevel: 3, castLevel: 5 });
    assert.equal(cast5.ok, true);
    assert.equal(cast5.nextCharacter.spellSlots[5].used, 1);

    // 仪式施法职业辅助校验
    assert.equal(isClassRitualCaster5e({ className: '法师' }).allowed, true);
    assert.equal(isClassRitualCaster5e({ className: '法师' }).canCastUnprepared, true);
    assert.equal(isClassRitualCaster5e({ className: '术士' }).allowed, false);
  });

  test('SPELL-03: 戏法随角色总等级成长（3 级战士 + 2 级法师 = 总 5 级 -> 火焰箭 2d10）', () => {
    const mc = createDefaultCharacter('魔战士');
    mc.className = '战士';
    mc.level = 5;
    mc.multiclassLevels = [{ className: '法师', level: 2, hitDie: 6 }];

    const totalLevel = getTotalCharacterLevel5e(mc);
    assert.equal(totalLevel, 5);
    assert.equal(scaleCantripDamageExpr('1d10', 1), '1d10');
    assert.equal(scaleCantripDamageExpr('1d10', totalLevel), '2d10');
    assert.equal(scaleCantripDamageExpr('1d10', 11), '3d10');
    assert.equal(scaleCantripDamageExpr('1d10', 17), '4d10');
  });

  test('SPELL-04: 准备法术数量上限（4 级法师 INT 8 -> 3 / INT 16 -> 7 / 1 级保底 1 / 戏法不计入）', () => {
    const wiz = createDefaultCharacter('学者');
    wiz.className = '法师';
    wiz.spellcastingAbility = 'int';
    wiz.level = 4;
    wiz.abilities.int = 8; // -1
    wiz.knownSpells = [
      { id: 'c1', name: '火焰箭', level: 0, prepared: true, actionCost: 'action', attackType: 'spell', summary: '' },
      { id: 's1', name: '护盾术', level: 1, prepared: true, actionCost: 'reaction', attackType: 'utility', summary: '' },
      { id: 's2', name: '魔法飞弹', level: 1, prepared: false, actionCost: 'action', attackType: 'spell', summary: '' },
    ];

    const rLow = getPreparedSpellRule5e(wiz);
    assert.equal(rLow.isPreparedCaster, true);
    assert.equal(rLow.maxPrepared, 3);
    assert.equal(rLow.currentPreparedCount, 1); // 戏法不计入，未准备的魔法飞弹不计入

    wiz.abilities.int = 16; // +3
    assert.equal(getPreparedSpellRule5e(wiz).maxPrepared, 7);

    // 1 级 INT 8 (-1) 保底最少 1 个
    wiz.level = 1;
    wiz.abilities.int = 8;
    assert.equal(getPreparedSpellRule5e(wiz).maxPrepared, 1);
  });

  test('REST-01: 短休生命骰回血、短休资源与契约法术位重置（长休资源不重置）', () => {
    const ftr = createDefaultCharacter('五级战士');
    ftr.level = 5;
    ftr.hitDie = 10;
    ftr.hitDice = { current: 5, max: 5 };
    ftr.hp = { current: 20, max: 44, temp: 0 };
    ftr.abilities.con = 14; // +2
    ftr.pactSlots = { level: 2, max: 2, used: 2 };
    ftr.resources = [
      { id: 'r1', name: '动作如潮', current: 0, max: 1, resetOn: 'short' },
      { id: 'r2', name: '每日秘法', current: 0, max: 1, resetOn: 'long' },
    ];

    // Mock 消耗 2 枚生命骰掷出 6 与 8 -> (6+2) + (8+2) = 18 HP -> 20 + 18 = 38
    const rolls = withMockedRolls(
      [
        { face: 6, sides: 10 },
        { face: 8, sides: 10 },
      ],
      () => [rollDiceExpression('1d10').total, rollDiceExpression('1d10').total]
    );
    const res = applyShortRest5e(ftr, { hitDiceRolls: rolls });

    assert.equal(res.diceSpent, 2);
    assert.equal(res.totalHealed, 18);
    assert.equal(res.nextCharacter.hp.current, 38);
    assert.equal(res.nextCharacter.hitDice.current, 3);
    assert.equal(res.nextCharacter.resources.find((r) => r.id === 'r1').current, 1); // 短休重置
    assert.equal(res.nextCharacter.resources.find((r) => r.id === 'r2').current, 0); // 长休不重置
    assert.equal(res.nextCharacter.pactSlots.used, 0); // 契约法术位回满
  });

  test('REST-02: 长休全量恢复、生命骰回复 floor(max/2)（1 级保底 1）与力竭降级', () => {
    const ch = createDefaultCharacter('疲惫英雄');
    ch.level = 5;
    ch.hp = { current: 10, max: 44, temp: 5 };
    ch.hitDice = { current: 1, max: 5 };
    ch.exhaustion = 2;
    ch.spellSlots = createEmptySpellSlots();
    ch.spellSlots[1] = { max: 4, used: 4 };
    ch.spellSlots[2] = { max: 3, used: 3 };
    ch.pactSlots = { level: 2, max: 2, used: 2 };
    ch.arcaneRecoveryUsed = true;
    ch.resources = [
      { id: 'r1', name: '动作如潮', current: 0, max: 1, resetOn: 'short' },
      { id: 'r2', name: '狂暴', current: 0, max: 3, resetOn: 'long' },
    ];

    const res = applyLongRest5e(ch);
    assert.equal(res.nextCharacter.hp.current, 44);
    assert.equal(res.nextCharacter.hp.temp, 0);
    assert.equal(res.recoveredHitDice, 2); // floor(5/2) = 2
    assert.equal(res.nextCharacter.hitDice.current, 3);
    assert.equal(res.nextCharacter.spellSlots[1].used, 0);
    assert.equal(res.nextCharacter.spellSlots[2].used, 0);
    assert.equal(res.nextCharacter.pactSlots.used, 0);
    assert.equal(res.nextCharacter.arcaneRecoveryUsed, false);
    assert.equal(res.nextCharacter.resources[0].current, 1);
    assert.equal(res.nextCharacter.resources[1].current, 3);
    assert.equal(res.nextExhaustion, 1);
    assert.equal(res.nextCharacter.exhaustion, 1);

    // 1 级总生命骰 = 1 时，长休保底回复 1 枚（Math.max(1, Math.floor(1/2)) = 1）
    const lv1 = createDefaultCharacter('一级新人');
    lv1.level = 1;
    lv1.hitDice = { current: 0, max: 1 };
    const lv1Res = applyLongRest5e(lv1);
    assert.equal(lv1Res.recoveredHitDice, 1);
    assert.equal(lv1Res.nextCharacter.hitDice.current, 1);
  });
});
