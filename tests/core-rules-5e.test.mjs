import assert from 'node:assert/strict';
import {
  applyDamageModifiers5e,
  computeAutoRevealFogCells5e,
  computeEncumbrancePenalty5e,
  computeMulticlassSpellSlots5e,
  createDefaultCharacter,
  evaluateMonsterSpecialBonusDamage5e,
  evaluateMulticlassEligibility5e,
  evaluateUnderwaterCombat5e,
  findBlockingWall5e,
  findOpportunityAttackThreateners,
  findSrdMonsterById,
  findTriggeredTrapsOnPath5e,
  formatSessionRecapMarkdown5e,
  getCrossbowExpertBonusAttack5e,
  getEffectiveFaction,
  hasMonsterIncorporealMove5e,
  hasMonsterSpiderClimb5e,
  hasMonsterSunlightPenalty5e,
  isCombatantHostileToParty,
  rollDiceExpression,
  validateTargetDisposition5e,
} from '../shared/dist/index.js';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ❌ ${name}\n     ${err.stack || err.message}`);
  }
}

console.log('\n[Test Suite 1] Core D&D 5e Rules & Tactical Engine');

await test('Dice expression rolling & bounds (2d6+3)', async () => {
  const r = rollDiceExpression('2d6+3');
  assert.ok(r.total >= 5 && r.total <= 15);
  assert.ok(Array.isArray(r.terms) && r.terms[0].rolls.length === 2);
});

await test('PHB p.197 Damage Resistance + Vulnerability + Heavy Armor Master ordering', async () => {
  const res = applyDamageModifiers5e(
    11,
    '火焰',
    { resistances: ['火焰'], vulnerabilities: ['火焰'] },
    { isMagicalOrSilvered: true }
  );
  // floor(11 / 2) = 5, then * 2 = 10
  assert.equal(res.finalDamage, 10);

  const ham = applyDamageModifiers5e(
    10,
    '挥砍',
    { hasHeavyArmorMaster: true, resistances: [] },
    { isMagicalOrSilvered: false, isWeaponDamage: true }
  );
  assert.equal(ham.finalDamage, 7);
});

await test('Multiclass prerequisites & PHB p.165 combined spell slots', async () => {
  const sheet = createDefaultCharacter('兼职测试者');
  sheet.className = '战士';
  sheet.level = 3;
  sheet.abilities = { str: 16, dex: 12, con: 14, int: 14, wis: 10, cha: 10 };

  assert.equal(evaluateMulticlassEligibility5e(sheet, '法师').eligible, true);
  assert.equal(evaluateMulticlassEligibility5e(sheet, '圣武士').eligible, false);

  const mix = computeMulticlassSpellSlots5e([
    { className: '牧师', level: 3, hitDie: 8 },
    { className: '法师', level: 2, hitDie: 6 },
  ]);
  assert.equal(mix.effectiveCasterLevel, 5);
  assert.equal(mix.slots[1], 4);
  assert.equal(mix.slots[2], 3);
  assert.equal(mix.slots[3], 2);
});

await test('Variant Encumbrance & Underwater Combat rules', async () => {
  const sheet = createDefaultCharacter('负重测试');
  sheet.abilities.str = 10;
  sheet.inventory = [
    { id: 'i1', name: '物资', kind: 'gear', quantity: 1, weightLb: 60, equipped: false, summary: '' },
  ];
  assert.equal(computeEncumbrancePenalty5e(sheet, true).tier, 'encumbered');
  sheet.inventory.push({ id: 'i2', name: '铁块', kind: 'gear', quantity: 1, weightLb: 50, equipped: false, summary: '' });
  const heavy = computeEncumbrancePenalty5e(sheet, true);
  assert.equal(heavy.tier, 'heavily_encumbered');
  assert.equal(heavy.physicalDisadvantage, true);

  assert.equal(
    evaluateUnderwaterCombat5e({ enabled: true, isMelee: true, damageType: '挥砍', weaponName: '长剑', hasSwimSpeed: false }).meleeDisadvantage,
    true
  );
  assert.equal(
    evaluateUnderwaterCombat5e({ enabled: true, isMelee: true, damageType: '穿刺', weaponName: '长矛', hasSwimSpeed: false }).meleeDisadvantage,
    false
  );
});

await test('4-State Factions, Walls/LOS, Auto-Fog, Secret Traps & Session Recap', async () => {
  const pc = { id: 'p1', name: '英雄', type: 'pc', hp: 20, maxHp: 20, healthTier: 'healthy', conditions: [], initBonus: 2 };
  const neutralNpc = { id: 'n1', name: '卫兵', type: 'npc', faction: 'neutral', hp: 16, maxHp: 16, healthTier: 'healthy', conditions: [], initBonus: 1 };
  const hostileNpc = { ...neutralNpc, faction: 'hostile' };

  assert.equal(getEffectiveFaction(neutralNpc), 'neutral');
  assert.equal(isCombatantHostileToParty(neutralNpc), false);
  assert.equal(isCombatantHostileToParty(hostileNpc), true);
  assert.equal(validateTargetDisposition5e({ actionName: '长剑', actor: pc, target: neutralNpc, disposition: 'enemy' }).ok, true);

  const walls = [{ id: 'w1', x1: 128, y1: 0, x2: 128, y2: 256, kind: 'wall', isOpen: false }];
  assert.ok(findBlockingWall5e(64, 64, 192, 64, walls));
  const revealed = computeAutoRevealFogCells5e({ originX: 96, originY: 96, visionRadiusFt: 25, gridSize: 64, walls });
  assert.ok(revealed.includes('1,1'));
  assert.equal(revealed.includes('3,1'), false);

  const traps = [{ id: 't1', name: '毒针', x: 160, y: 96, radiusCells: 0.7, detectDc: 14, disarmDc: 14, saveAbility: 'dex', saveDc: 14, damageExpr: '1d6', damageType: '穿刺', revealed: false, triggered: false, disarmed: false, oneShot: true }];
  assert.equal(findTriggeredTrapsOnPath5e({ prevX: 64, prevY: 96, x: 224, y: 96, gridSize: 64, traps }).length, 1);

  const md = formatSessionRecapMarkdown5e({
    roomCode: 'TEST01',
    stats: { startedAt: Date.now(), byActor: { 英雄: { name: '英雄', isPc: true, damageDealt: 30, damageTaken: 5, healingDone: 0, kills: 1, nat20s: 1, nat1s: 0 } }, highlights: [] },
    quests: [],
  });
  assert.match(md, /英雄/);
});

await test('Monster Traits (Sunlight, Incorporeal, Spider Climb, Assassin/Hobgoblin/Bugbear/Spy) & Feats (CBE, Mobile)', async () => {
  assert.equal(hasMonsterSunlightPenalty5e(findSrdMonsterById('srd-kobold')), true);
  assert.equal(hasMonsterSunlightPenalty5e(findSrdMonsterById('srd-drow')), true);
  assert.equal(hasMonsterSunlightPenalty5e(findSrdMonsterById('srd-shadow')), true);
  assert.equal(hasMonsterIncorporealMove5e(findSrdMonsterById('srd-ghost')), true);
  assert.equal(hasMonsterSpiderClimb5e(findSrdMonsterById('srd-giant-spider')), true);

  const cbe = createDefaultCharacter('弩手');
  cbe.featuresAndNotes = '专长：弩手专家';
  cbe.attacks = [{ id: 'hc', name: '手弩', attackType: 'ranged', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d6', addAbilityToDamage: true, damageType: '穿刺' }];
  assert.equal(getCrossbowExpertBonusAttack5e(cbe)?.actionCost, 'bonus');

  const surprisedPc = { id: 'pc1', name: '冒险者', type: 'pc', hp: 30, maxHp: 30, healthTier: 'healthy', conditions: ['受惊'], surprised: true, initBonus: 1 };
  const assRes = evaluateMonsterSpecialBonusDamage5e({
    attacker: { id: 'a1', name: '刺客', type: 'monster', hp: 78, maxHp: 78, healthTier: 'healthy', conditions: [], initBonus: 3, statBlock: findSrdMonsterById('srd-assassin') },
    target: surprisedPc,
    combatants: [surprisedPc],
    battleMap: null,
    round: 1,
  });
  assert.equal(assRes.autoAdvantage, true);
  assert.equal(assRes.autoCritOnHit, true);

  const map = {
    gridSize: 50,
    tokens: [
      { id: 't1', name: '机动战士', kind: 'PC', x: 100, y: 100, sizeInCells: 1, color: '#fff', isHidden: false },
      { id: 't2', name: '敌人', kind: 'Monster', x: 150, y: 100, sizeInCells: 1, color: '#f00', isHidden: false },
    ],
  };
  const mobPc = { ...surprisedPc, name: '机动战士', hasMobileFeat: true, mobileAttackedTargetIds: ['e1'] };
  const enemy = { id: 'e1', name: '敌人', type: 'monster', hp: 10, maxHp: 10, healthTier: 'healthy', conditions: [], initBonus: 1 };
  assert.equal(
    findOpportunityAttackThreateners({ mover: mobPc, moverToken: map.tokens[0], fromX: 100, fromY: 100, toX: 250, toY: 100, battleMap: map, combatants: [mobPc, enemy] }).length,
    0
  );
});

console.log(`  Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
