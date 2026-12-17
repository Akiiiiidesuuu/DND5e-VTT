import type { InventoryItem } from '../types/character.js';

export const SRD_EQUIPMENT_CATALOG: Array<Omit<InventoryItem, 'id' | 'equipped' | 'attuned'>> = [
  // ===================== 战斗消耗品 (Consumables) =====================
  {
    name: '治疗药水',
    kind: 'consumable',
    quantity: 1,
    summary: '饮用或喂给 5 尺内/投掷给 20 尺内友军，回复 2d4+2 点生命值（可唤醒 0 HP 昏迷队友）。',
    consumableEffect: {
      effectType: 'heal',
      diceExpr: '2d4+2',
      rangeFt: 20,
      targetDisposition: 'ally',
      isPotion: true,
    },
  },
  {
    name: '高等治疗药水',
    kind: 'consumable',
    quantity: 1,
    summary: '饮用或投掷给 20 尺内友军，回复 4d4+4 点生命值。',
    consumableEffect: {
      effectType: 'heal',
      diceExpr: '4d4+4',
      rangeFt: 20,
      targetDisposition: 'ally',
      isPotion: true,
    },
  },
  {
    name: '极效治疗药水',
    kind: 'consumable',
    quantity: 1,
    summary: '饮用或投掷给 20 尺内友军，回复 8d4+8 点生命值。',
    consumableEffect: {
      effectType: 'heal',
      diceExpr: '8d4+8',
      rangeFt: 20,
      targetDisposition: 'ally',
      isPotion: true,
    },
  },
  {
    name: '解毒剂',
    kind: 'consumable',
    quantity: 1,
    summary: '饮用或喂给 5 尺内友军，立即清除【中毒】状态。',
    consumableEffect: {
      effectType: 'cure_poison',
      rangeFt: 5,
      targetDisposition: 'ally',
      isPotion: true,
    },
  },
  {
    name: '治疗包',
    kind: 'consumable',
    quantity: 3,
    summary: '对 5 尺内 0 HP 濒死队友使用，免医药检定直接使其稳定伤势（脱离死亡豁免）。',
    consumableEffect: {
      effectType: 'stabilize',
      rangeFt: 5,
      targetDisposition: 'ally',
    },
  },
  {
    name: '炽火胶',
    kind: 'consumable',
    quantity: 1,
    summary: '投掷至 20 尺内敌人，造成 1d4 火焰伤害（敏捷豁免 DC 12 避免点燃）。',
    consumableEffect: {
      effectType: 'damage_throw',
      diceExpr: '1d4',
      damageType: '火焰',
      rangeFt: 20,
      targetDisposition: 'enemy',
    },
  },
  {
    name: '强酸瓶',
    kind: 'consumable',
    quantity: 1,
    summary: '投掷至 20 尺内敌人，泼溅造成 2d6 强酸伤害。',
    consumableEffect: {
      effectType: 'damage_throw',
      diceExpr: '2d6',
      damageType: '强酸',
      rangeFt: 20,
      targetDisposition: 'enemy',
    },
  },
  {
    name: '圣水',
    kind: 'consumable',
    quantity: 1,
    summary: '泼洒至 20 尺内不死生物或邪魔，造成 2d6 光耀伤害（对普通生物无效）。',
    consumableEffect: {
      effectType: 'damage_throw',
      diceExpr: '2d6',
      damageType: '光耀',
      rangeFt: 20,
      targetDisposition: 'enemy',
      effectiveVsTypes: ['不死', '亡灵', '邪魔', '恶魔', '魔鬼'],
    },
  },
  {
    name: '英雄气概药水',
    kind: 'consumable',
    quantity: 1,
    summary: '饮用后获得 10 点临时生命值，鼓舞斗志。',
    consumableEffect: {
      effectType: 'temp_hp',
      diceExpr: '10',
      rangeFt: 5,
      targetDisposition: 'ally',
      isPotion: true,
    },
  },
  {
    name: '油脂瓶',
    kind: 'consumable',
    quantity: 1,
    summary: '投掷至 20 尺内敌人脚下，目标须通过 DC 12 敏捷豁免，否则陷入【倒地】。',
    consumableEffect: {
      effectType: 'save_condition',
      rangeFt: 20,
      saveAbility: 'dex',
      saveDc: 12,
      applyConditionOnFail: '倒地',
      targetDisposition: 'enemy',
    },
  },

  // ===================== 护甲与盾牌 (Armor & Shield) =====================
  {
    name: '皮甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 11,
    armorCategory: 'light',
    summary: '轻甲：AC = 11 + 敏捷调整值。',
  },
  {
    name: '镶钉皮甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 12,
    armorCategory: 'light',
    summary: '轻甲：AC = 12 + 敏捷调整值。',
  },
  {
    name: '链甲衫',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 13,
    armorCategory: 'medium',
    summary: '中甲：AC = 13 + 敏捷调整值（至多 +2），不影响隐匿。',
  },
  {
    name: '鳞甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 14,
    armorCategory: 'medium',
    stealthDisadvantage: true,
    summary: '中甲：AC = 14 + 敏捷调整值（至多 +2），隐匿检定劣势。',
  },
  {
    name: '半身板甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 15,
    armorCategory: 'medium',
    stealthDisadvantage: true,
    summary: '中甲：AC = 15 + 敏捷调整值（至多 +2），隐匿检定劣势。',
  },
  {
    name: '链甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 16,
    armorCategory: 'heavy',
    stealthDisadvantage: true,
    summary: '重甲：AC = 16（需力量 13），隐匿检定劣势。',
  },
  {
    name: '板甲',
    kind: 'armor',
    slot: 'armor',
    quantity: 1,
    armorBaseAc: 18,
    armorCategory: 'heavy',
    stealthDisadvantage: true,
    summary: '重甲：AC = 18（需力量 15），隐匿检定劣势。',
  },
  {
    name: '盾牌',
    kind: 'shield',
    slot: 'shield',
    quantity: 1,
    armorCategory: 'shield',
    acBonus: 2,
    summary: '装备于副手后提供 +2 AC。',
  },

  // ===================== 武器 (Weapons) =====================
  {
    name: '长剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '近战 5 尺，1d8 挥砍（力量）。装备后自动加入攻击栏。',
    linkedAttack: {
      name: '长剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d8',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '巨剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '双手近战 5 尺，2d6 挥砍（力量）。装备后自动加入攻击栏。',
    linkedAttack: {
      name: '巨剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '2d6',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '长戟',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '双手触及 10 尺，1d10 挥砍（力量）。装备后自动扩展近战触及至 10 尺。',
    linkedAttack: {
      name: '长戟',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d10',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 10,
    },
  },
  {
    name: '刺剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '灵巧近战 5 尺，1d8 穿刺（敏捷）。装备后自动加入攻击栏。',
    linkedAttack: {
      name: '刺剑',
      attackType: 'melee',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d8',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 5,
    },
  },
  {
    name: '长弓',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '远程 150/600 尺，1d8 穿刺（敏捷）。装备后自动加入攻击栏。',
    linkedAttack: {
      name: '长弓',
      attackType: 'ranged',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d8',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 150,
      longRangeFt: 600,
    },
  },
  {
    name: '+1 魔法长剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '魔法武器：命中与伤害 +1（1d8+1 挥砍），可击穿非魔法物理免疫。',
    linkedAttack: {
      name: '+1 魔法长剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 1,
      damageExpr: '1d8+1',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '镀银长剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '镀银武器：1d8 挥砍，可击穿狼人/鼠人等兽化人的非魔法非银器免疫。',
    linkedAttack: {
      name: '镀银长剑',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d8',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '巨斧',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '双手重型近战 5 尺，1d12 挥砍（力量）。',
    linkedAttack: {
      name: '巨斧',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d12',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '短剑',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '轻型灵巧近战 5 尺，1d6 穿刺（敏捷）。',
    linkedAttack: {
      name: '短剑',
      attackType: 'melee',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 5,
    },
  },
  {
    name: '匕首',
    kind: 'weapon',
    slot: 'offhand',
    quantity: 1,
    summary: '轻型灵巧近战 5 尺 / 投掷 20/60 尺，1d4 穿刺（敏捷）。',
    linkedAttack: {
      name: '匕首',
      attackType: 'melee',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d4',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 5,
    },
  },
  {
    name: '硬头锤',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '简易近战 5 尺，1d6 钝击（力量）。',
    linkedAttack: {
      name: '硬头锤',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '钝击',
      rangeFt: 5,
    },
  },
  {
    name: '弯刀',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '轻型灵巧近战 5 尺，1d6 挥砍（敏捷）。',
    linkedAttack: {
      name: '弯刀',
      attackType: 'melee',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },
  {
    name: '长棍',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '简易近战 5 尺，1d6 钝击（力量）。',
    linkedAttack: {
      name: '长棍',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '钝击',
      rangeFt: 5,
    },
  },
  {
    name: '短弓',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '远程 80/320 尺，1d6 穿刺（敏捷）。',
    linkedAttack: {
      name: '短弓',
      attackType: 'ranged',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 80,
      longRangeFt: 320,
    },
  },
  {
    name: '轻弩',
    kind: 'weapon',
    slot: 'mainhand',
    quantity: 1,
    summary: '简易远程 80/320 尺，1d8 穿刺（敏捷）。',
    linkedAttack: {
      name: '轻弩',
      attackType: 'ranged',
      ability: 'dex',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d8',
      addAbilityToDamage: true,
      damageType: '穿刺',
      rangeFt: 80,
      longRangeFt: 320,
    },
  },
  {
    name: '手斧',
    kind: 'weapon',
    slot: 'offhand',
    quantity: 2,
    summary: '轻型近战 5 尺 / 投掷 20/60 尺，1d6 挥砍（力量）。',
    linkedAttack: {
      name: '手斧',
      attackType: 'melee',
      ability: 'str',
      proficient: true,
      extraAtkBonus: 0,
      damageExpr: '1d6',
      addAbilityToDamage: true,
      damageType: '挥砍',
      rangeFt: 5,
    },
  },

  // ===================== 魔法奇物与饰品 (Wondrous Items) =====================
  {
    name: '防护戒指',
    kind: 'wondrous',
    slot: 'ring',
    requiresAttunement: true,
    quantity: 1,
    acBonus: 1,
    saveBonus: 1,
    summary: '需同调：装备且同调后提供 +1 AC 与全豁免 +1。',
  },
  {
    name: '防护斗篷',
    kind: 'wondrous',
    slot: 'cloak',
    requiresAttunement: true,
    quantity: 1,
    acBonus: 1,
    saveBonus: 1,
    summary: '需同调：装备且同调后提供 +1 AC 与全豁免 +1。',
  },
  {
    name: '疾行靴',
    kind: 'wondrous',
    slot: 'boots',
    requiresAttunement: true,
    quantity: 1,
    speedBonus: 10,
    summary: '需同调：装备且同调后基础移动速度 +10 尺。',
  },
  {
    name: '抗火戒指',
    kind: 'wondrous',
    slot: 'ring',
    requiresAttunement: true,
    quantity: 1,
    resistances: ['火焰'],
    summary: '需同调：装备且同调后获得【火焰伤害抗性】（火焰伤害减半）。',
  },
  {
    name: '精灵斗篷',
    kind: 'wondrous',
    slot: 'cloak',
    requiresAttunement: true,
    quantity: 1,
    summary: '需同调：拉上兜帽后隐匿检定获得优势，敌人察觉你的检定劣势。',
  },
];

export function createStarterInventory(): InventoryItem[] {
  const mk = (name: string, qty: number): InventoryItem => {
    const preset = SRD_EQUIPMENT_CATALOG.find((x) => x.name === name)!;
    return {
      ...preset,
      id: `item-${Math.random().toString(36).slice(2, 9)}`,
      quantity: qty,
      equipped: false,
      attuned: false,
    };
  };
  return [mk('治疗药水', 2), mk('治疗包', 3), mk('炽火胶', 1)];
}

/**
 * Generates authentic 5e PHB starting Equipment (pre-equipped armor, shield & weapons)
 * plus starter Backpack consumables for all 12 core classes!
 */
export function buildStarterInventoryForClass(className: string): InventoryItem[] {
  const mkEquip = (name: string, qty = 1, equipped = true): InventoryItem | null => {
    const preset = SRD_EQUIPMENT_CATALOG.find((x) => x.name === name);
    if (!preset) return null;
    return {
      ...preset,
      id: `init-${Math.random().toString(36).slice(2, 9)}`,
      quantity: qty,
      equipped,
      attuned: false,
    };
  };

  const cls = (className || '').trim();
  const gearNames: Array<[string, number?, boolean?]> = [];

  if (cls.includes('战士')) {
    gearNames.push(['链甲', 1, true], ['盾牌', 1, true], ['长剑', 1, true], ['轻弩', 1, true]);
  } else if (cls.includes('圣武士')) {
    gearNames.push(['链甲', 1, true], ['盾牌', 1, true], ['长剑', 1, true]);
  } else if (cls.includes('野蛮人')) {
    gearNames.push(['巨斧', 1, true], ['手斧', 2, true]);
  } else if (cls.includes('牧师')) {
    gearNames.push(['鳞甲', 1, true], ['盾牌', 1, true], ['硬头锤', 1, true]);
  } else if (cls.includes('游侠')) {
    gearNames.push(['鳞甲', 1, true], ['长弓', 1, true], ['短剑', 1, true]);
  } else if (cls.includes('游荡者')) {
    gearNames.push(['皮甲', 1, true], ['刺剑', 1, true], ['短弓', 1, true], ['匕首', 2, false]);
  } else if (cls.includes('吟游诗人')) {
    gearNames.push(['皮甲', 1, true], ['刺剑', 1, true], ['匕首', 1, false]);
  } else if (cls.includes('德鲁伊')) {
    gearNames.push(['皮甲', 1, true], ['盾牌', 1, true], ['弯刀', 1, true]);
  } else if (cls.includes('武僧')) {
    gearNames.push(['短剑', 1, true], ['匕首', 2, false]);
  } else if (cls.includes('邪术师')) {
    gearNames.push(['皮甲', 1, true], ['轻弩', 1, true], ['匕首', 1, true]);
  } else if (cls.includes('法师') || cls.includes('术士')) {
    gearNames.push(['长棍', 1, true], ['匕首', 1, true]);
  } else {
    gearNames.push(['皮甲', 1, true], ['长剑', 1, true]);
  }

  const equippedItems = gearNames
    .map(([name, qty, eq]) => mkEquip(name, qty ?? 1, eq ?? true))
    .filter((x): x is InventoryItem => Boolean(x));

  return [...equippedItems, ...createStarterInventory()];
}
