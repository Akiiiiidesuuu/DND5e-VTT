import assert from 'node:assert/strict';
import {
  applyDamageModifiers5e,
  buildRacialFeatureKit,
  computeAutoRevealFogCells5e,
  computeEncumbrancePenalty5e,
  computeEquipmentDerivedStats5e,
  computeMulticlassSpellSlots5e,
  computeUpcastSpellEffect,
  createDefaultCharacter,
  evaluateAbilityCheckModifiers5e,
  evaluateMonsterSpecialBonusDamage5e,
  evaluateMulticlassEligibility5e,
  evaluateSavingThrowModifiers5e,
  evaluateUnderwaterCombat5e,
  findBlockingWall5e,
  findOpportunityAttackThreateners,
  findSrdMonsterById,
  findTriggeredTrapsOnPath5e,
  formatSessionRecapMarkdown5e,
  getCrossbowExpertBonusAttack5e,
  getEffectiveFaction,
  getMulticlassExtraAttackCount5e,
  hasMonsterIncorporealMove5e,
  hasMonsterSpiderClimb5e,
  hasMonsterSunlightPenalty5e,
  isCombatantHostileToParty,
  rollDiceExpression,
  sanitizeCharacterSheet5e,
  SRD_SPELLS,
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

await test('Audit Regressions: Unarmored AC fallback, Encumbrance inferred weight, Multiclass Extra Attack, Upcast & Conditions', async () => {
  // 1. Unequipping armor returns unarmored AC (10 + DEX) instead of null
  const nakedFighter = createDefaultCharacter('脱甲战士');
  nakedFighter.abilities.dex = 14; // +2
  nakedFighter.inventory = [
    { id: 'plate', name: '板甲', kind: 'armor', armorCategory: 'heavy', armorBaseAc: 18, equipped: false, quantity: 1, summary: '' },
  ];
  assert.equal(computeEquipmentDerivedStats5e(nakedFighter).computedAc, 12);

  // 2. Variant Encumbrance infers real plate armor weight (not 1 lb!)
  const enc = computeEncumbrancePenalty5e(nakedFighter, true);
  assert.ok(enc.totalWeightLb >= 50, `Expected plate armor weight >= 50lb, got ${enc.totalWeightLb}`);

  // 3. Multiclass Extra Attack does NOT use total level on primary class
  const f3w2 = createDefaultCharacter('战法兼职');
  f3w2.className = '战士';
  f3w2.level = 5;
  f3w2.multiclassLevels = [
    { className: '战士', level: 3, hitDie: 10 },
    { className: '法师', level: 2, hitDie: 6 },
  ];
  assert.equal(getMulticlassExtraAttackCount5e(f3w2), 1);
  const w1f5 = { ...f3w2, className: '法师', level: 6, multiclassLevels: [{ className: '法师', level: 1, hitDie: 6 }, { className: '战士', level: 5, hitDie: 10 }] };
  assert.equal(getMulticlassExtraAttackCount5e(w1f5), 2);

  // 4. Dragonborn breath respects selected ancestry
  const coldBreath = buildRacialFeatureKit('龙裔', 6, '寒冷');
  assert.equal(coldBreath.featureActions[0].damageType, '寒冷');
  assert.equal(coldBreath.featureActions[0].saveAbility, 'con');
  assert.equal(coldBreath.featureActions[0].rollExpr, '3d6');

  // 5. Upcasting Sleep (+2d8/slot), Heal (+10/slot), Hex (does NOT scale dice)
  const sleepSp = SRD_SPELLS.find((s) => s.id === 'sp-sleep');
  const hexSp = SRD_SPELLS.find((s) => s.id === 'sp-hex');
  const healSp = SRD_SPELLS.find((s) => s.id === 'sp-heal');
  assert.equal(computeUpcastSpellEffect(sleepSp, 2).damageExpr, '7d8');
  assert.equal(computeUpcastSpellEffect(hexSp, 3).damageExpr, '1d6');
  assert.equal(computeUpcastSpellEffect(healSp, 7).damageExpr, '80');

  // 6. Unified save & ability check modifiers + defensive character JSON sanitizer
  assert.equal(evaluateSavingThrowModifiers5e({ ability: 'dex', conditions: ['麻痹'] }).autoFail, true);
  assert.equal(evaluateSavingThrowModifiers5e({ ability: 'dex', conditions: ['回避'] }).mode, 'advantage');
  assert.equal(evaluateSavingThrowModifiers5e({ ability: 'dex', conditions: ['束缚'] }).mode, 'disadvantage');
  assert.equal(evaluateAbilityCheckModifiers5e({ ability: 'dex', conditions: [], exhaustion: 1, isInitiative: true, isFeralInstinct: true }).mode, 'normal');
  const safeSheet = sanitizeCharacterSheet5e({ name: '残缺卡', abilities: { str: 16 } });
  assert.equal(typeof safeSheet.skills.perception, 'number');
  assert.equal(safeSheet.skills.arcana, 0);
  assert.equal(safeSheet.spellSlots[1].max, 0);
});

console.log(`  Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
