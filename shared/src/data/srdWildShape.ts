import type { MonsterAction } from '../types/monster.js';
import type { WildShapeFormState } from '../types/character.js';

export interface WildShapeBeastPreset {
  id: string;
  name: string;
  englishName: string;
  cr: string;
  crNum: number;
  sizeInCells: 1 | 2;
  sizeLabel: string;
  ac: number;
  maxHp: number;
  speed: number;
  hasSwim?: boolean;
  hasFly?: boolean;
  abilities: { str: number; dex: number; con: number };
  traits: Array<{ name: string; description: string }>;
  actions: MonsterAction[];
  summary: string;
}

export const SRD_WILD_SHAPE_BEASTS: WildShapeBeastPreset[] = [
  {
    id: 'ws-cat',
    name: '猫',
    englishName: 'Cat',
    cr: '0',
    crNum: 0,
    sizeInCells: 1,
    sizeLabel: '微型',
    ac: 12,
    maxHp: 2,
    speed: 40,
    abilities: { str: 3, dex: 15, con: 10 },
    traits: [{ name: '敏锐嗅觉', description: '依赖嗅觉的感知（察觉）检定具有优势。' }],
    actions: [
      { id: 'ws-cat-claw', name: '利爪', actionCost: 'action', attackBonus: 0, range: '近战 5 尺', damageExpr: '1', damageType: '挥砍', description: '近战武器攻击：命中 +0，触及 5 尺，1 点挥砍伤害。' },
    ],
    summary: '极佳侦查潜行形态，移速 40 尺，攀爬 30 尺。',
  },
  {
    id: 'ws-wolf',
    name: '狼',
    englishName: 'Wolf',
    cr: '1/4',
    crNum: 0.25,
    sizeInCells: 1,
    sizeLabel: '中型',
    ac: 13,
    maxHp: 11,
    speed: 40,
    abilities: { str: 12, dex: 15, con: 12 },
    traits: [
      { name: '集群战术', description: '目标 5 尺内有未失能的盟友时，对目标的攻击检定自动具有优势！' },
      { name: '敏锐听嗅觉', description: '依赖听觉或嗅觉的察觉检定具有优势。' },
    ],
    actions: [
      {
        id: 'ws-wolf-bite',
        name: '啃咬',
        actionCost: 'action',
        attackBonus: 4,
        range: '近战 5 尺',
        damageExpr: '2d4+2',
        damageType: '穿刺',
        saveAbility: 'str',
        saveDc: 11,
        applyConditionOnFail: '倒地',
        description: '命中 +4，2d4+2 穿刺伤害；若目标为生物，须通过 DC 11 力量豁免否则陷入【倒地】。',
      },
    ],
    summary: 'CR 1/4 经典近战：40 尺移速 + 集群战术造优 + 咬击击倒。',
  },
  {
    id: 'ws-panther',
    name: '黑豹',
    englishName: 'Panther',
    cr: '1/4',
    crNum: 0.25,
    sizeInCells: 1,
    sizeLabel: '中型',
    ac: 12,
    maxHp: 13,
    speed: 50,
    abilities: { str: 14, dex: 15, con: 10 },
    traits: [{ name: '猛扑', description: '向目标直线移动至少 20 尺并用利爪命中时，目标须过 DC 12 力量豁免否则倒地并可追加附赠啃咬。' }],
    actions: [
      { id: 'ws-panther-bite', name: '啃咬', actionCost: 'action', attackBonus: 4, range: '近战 5 尺', damageExpr: '1d6+2', damageType: '穿刺', description: '命中 +4，1d6+2 穿刺伤害。' },
      { id: 'ws-panther-claw', name: '利爪（猛扑）', actionCost: 'action', attackBonus: 4, range: '近战 5 尺', damageExpr: '1d4+2', damageType: '挥砍', saveAbility: 'str', saveDc: 12, applyConditionOnFail: '倒地', description: '命中 +4，1d4+2 挥砍伤害（猛扑 DC 12 力量豁免否则倒地）。' },
    ],
    summary: 'CR 1/4 高机动突袭：50 尺移速 + 40 尺攀爬 + 猛扑击倒。',
  },
  {
    id: 'ws-giant-badger',
    name: '巨獾',
    englishName: 'Giant Badger',
    cr: '1/4',
    crNum: 0.25,
    sizeInCells: 1,
    sizeLabel: '中型',
    ac: 10,
    maxHp: 13,
    speed: 30,
    abilities: { str: 13, dex: 10, con: 15 },
    traits: [{ name: '掘地', description: '拥有 10 尺掘地速度与 30 尺黑暗视觉。' }],
    actions: [
      { id: 'ws-gbadger-multi', name: '多重攻击（×2：啃咬 + 利爪）', actionCost: 'action', multiattackCount: 2, description: '解锁 2 次攻击（1 次啃咬 + 1 次利爪）。' },
      { id: 'ws-gbadger-bite', name: '啃咬', actionCost: 'action', attackBonus: 3, range: '近战 5 尺', damageExpr: '1d6+1', damageType: '穿刺', description: '命中 +3，1d6+1 穿刺伤害。' },
      { id: 'ws-gbadger-claw', name: '利爪', actionCost: 'action', attackBonus: 3, range: '近战 5 尺', damageExpr: '2d4+1', damageType: '挥砍', description: '命中 +3，2d4+1 挥砍伤害。' },
    ],
    summary: 'CR 1/4 少见二连击野兽，自带掘地能力。',
  },
  {
    id: 'ws-giant-owl',
    name: '巨猫头鹰',
    englishName: 'Giant Owl',
    cr: '1/4',
    crNum: 0.25,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 12,
    maxHp: 19,
    speed: 60,
    hasFly: true,
    abilities: { str: 13, dex: 15, con: 12 },
    traits: [{ name: '飞掠', description: '飞出敌人触及范围时不触发借机攻击！' }],
    actions: [
      { id: 'ws-gowl-talons', name: '利爪', actionCost: 'action', attackBonus: 3, range: '近战 5 尺', damageExpr: '2d6+1', damageType: '挥砍', description: '命中 +3，2d6+1 挥砍伤害。' },
    ],
    summary: 'CR 1/4 飞行坐骑/侦查（需 8 级解锁飞行）：60 尺飞行 + 飞掠免借机。',
  },
  {
    id: 'ws-crocodile',
    name: '鳄鱼',
    englishName: 'Crocodile',
    cr: '1/2',
    crNum: 0.5,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 12,
    maxHp: 19,
    speed: 30,
    hasSwim: true,
    abilities: { str: 15, dex: 10, con: 13 },
    traits: [{ name: '屏息', description: '可在水下屏息 15 分钟，游泳速度 30 尺。' }],
    actions: [
      {
        id: 'ws-croc-bite',
        name: '死亡咬合',
        actionCost: 'action',
        attackBonus: 4,
        range: '近战 5 尺',
        damageExpr: '1d10+2',
        damageType: '穿刺',
        autoApplyConditionOnHit: '被擒抱',
        description: '命中 +4，1d10+2 穿刺伤害，命中自动【擒抱】目标（挣脱 DC 12）并使其束缚。',
      },
    ],
    summary: 'CR 1/2 水陆控场（需 4 级解锁游泳）：命中自动擒抱。',
  },
  {
    id: 'ws-black-bear',
    name: '黑熊',
    englishName: 'Black Bear',
    cr: '1/2',
    crNum: 0.5,
    sizeInCells: 1,
    sizeLabel: '中型',
    ac: 11,
    maxHp: 19,
    speed: 40,
    abilities: { str: 15, dex: 10, con: 14 },
    traits: [{ name: '敏锐嗅觉', description: '依赖嗅觉的察觉检定具有优势。' }],
    actions: [
      { id: 'ws-bbear-multi', name: '多重攻击（×2：啃咬 + 利爪）', actionCost: 'action', multiattackCount: 2, description: '解锁 2 次攻击（1 次啃咬 + 1 次利爪）。' },
      { id: 'ws-bbear-bite', name: '啃咬', actionCost: 'action', attackBonus: 3, range: '近战 5 尺', damageExpr: '1d6+2', damageType: '穿刺', description: '命中 +3，1d6+2 穿刺伤害。' },
      { id: 'ws-bbear-claw', name: '利爪', actionCost: 'action', attackBonus: 3, range: '近战 5 尺', damageExpr: '2d4+2', damageType: '挥砍', description: '命中 +3，2d4+2 挥砍伤害。' },
    ],
    summary: 'CR 1/2 均衡前排：19 HP + 40 尺移速 + 二连击。',
  },
  {
    id: 'ws-brown-bear',
    name: '棕熊',
    englishName: 'Brown Bear',
    cr: '1',
    crNum: 1,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 11,
    maxHp: 34,
    speed: 40,
    abilities: { str: 19, dex: 10, con: 16 },
    traits: [{ name: '敏锐嗅觉', description: '月亮德鲁伊 2 级王牌坦度与高爆发形态！' }],
    actions: [
      { id: 'ws-brbear-multi', name: '多重攻击（×2：啃咬 + 利爪）', actionCost: 'action', multiattackCount: 2, description: '解锁 2 次攻击（1 次啃咬 + 1 次利爪）。' },
      { id: 'ws-brbear-bite', name: '啃咬', actionCost: 'action', attackBonus: 5, range: '近战 5 尺', damageExpr: '1d8+4', damageType: '穿刺', description: '命中 +5，1d8+4 穿刺伤害。' },
      { id: 'ws-brbear-claw', name: '利爪', actionCost: 'action', attackBonus: 5, range: '近战 5 尺', damageExpr: '2d6+4', damageType: '挥砍', description: '命中 +5，2d6+4 挥砍伤害。' },
    ],
    summary: 'CR 1 月亮德鲁伊 2 级神形态：34 HP 大型身躯 + 凶猛二连击！',
  },
  {
    id: 'ws-dire-wolf',
    name: '恐狼',
    englishName: 'Dire Wolf',
    cr: '1',
    crNum: 1,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 14,
    maxHp: 37,
    speed: 50,
    abilities: { str: 17, dex: 15, con: 15 },
    traits: [
      { name: '集群战术', description: '目标 5 尺内有未失能盟友时，攻击检定自动具有优势！' },
      { name: '敏锐听嗅觉', description: '依赖听觉或嗅觉的察觉检定具有优势。' },
    ],
    actions: [
      {
        id: 'ws-dwolf-bite',
        name: '撕咬击倒',
        actionCost: 'action',
        attackBonus: 5,
        range: '近战 5 尺',
        damageExpr: '2d6+3',
        damageType: '穿刺',
        saveAbility: 'str',
        saveDc: 13,
        applyConditionOnFail: '倒地',
        description: '命中 +5，2d6+3 穿刺伤害；生物须过 DC 13 力量豁免否则【倒地】。',
      },
    ],
    summary: 'CR 1 顶级前排：AC 14 + 37 HP + 50 尺移速 + 集群战术 + 击倒！',
  },
  {
    id: 'ws-giant-spider',
    name: '巨蜘蛛',
    englishName: 'Giant Spider',
    cr: '1',
    crNum: 1,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 14,
    maxHp: 26,
    speed: 30,
    abilities: { str: 14, dex: 16, con: 12 },
    traits: [{ name: '蛛行', description: '可攀爬垂直表面与天花板，30 尺攀爬，10 尺盲视。' }],
    actions: [
      {
        id: 'ws-gspider-bite',
        name: '剧毒啃咬',
        actionCost: 'action',
        attackBonus: 5,
        range: '近战 5 尺',
        damageExpr: '1d8+3',
        damageType: '穿刺',
        saveAbility: 'con',
        saveDc: 11,
        extraSaveDamageExpr: '2d8',
        extraSaveDamageType: '毒素',
        saveHalfOnSuccess: true,
        description: '命中 +5，1d8+3 穿刺伤害，并触发 DC 11 体质豁免（失败额外 2d8 毒素，成功减半）。',
      },
      {
        id: 'ws-gspider-web',
        name: '喷射蛛网（充能 5-6）',
        actionCost: 'action',
        attackBonus: 5,
        range: '远程 30/60 尺',
        autoApplyConditionOnHit: '束缚',
        description: '远程武器攻击命中 +5，命中使目标陷入【束缚】（挣脱 DC 12 力量）。',
      },
    ],
    summary: 'CR 1 战术控场：AC 14 + 剧毒咬击 + 远程蛛网束缚！',
  },
  {
    id: 'ws-giant-eagle',
    name: '巨鹰',
    englishName: 'Giant Eagle',
    cr: '1',
    crNum: 1,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 13,
    maxHp: 26,
    speed: 80,
    hasFly: true,
    abilities: { str: 16, dex: 17, con: 13 },
    traits: [{ name: '敏锐视觉', description: '依赖视觉的察觉检定具有优势，飞行速度 80 尺！' }],
    actions: [
      { id: 'ws-geagle-multi', name: '多重攻击（×2：喙啄 + 利爪）', actionCost: 'action', multiattackCount: 2, description: '解锁 2 次攻击（1 次喙啄 + 1 次利爪）。' },
      { id: 'ws-geagle-beak', name: '喙啄', actionCost: 'action', attackBonus: 5, range: '近战 5 尺', damageExpr: '1d6+3', damageType: '穿刺', description: '命中 +5，1d6+3 穿刺伤害。' },
      { id: 'ws-geagle-talons', name: '利爪', actionCost: 'action', attackBonus: 5, range: '近战 5 尺', damageExpr: '2d6+3', damageType: '挥砍', description: '命中 +5，2d6+3 挥砍伤害。' },
    ],
    summary: 'CR 1 制空王牌（需 8 级解锁飞行）：80 尺飞行 + 强力二连击。',
  },
  {
    id: 'ws-saber-toothed-tiger',
    name: '剑齿虎',
    englishName: 'Saber-Toothed Tiger',
    cr: '2',
    crNum: 2,
    sizeInCells: 2,
    sizeLabel: '大型',
    ac: 12,
    maxHp: 52,
    speed: 40,
    abilities: { str: 18, dex: 14, con: 15 },
    traits: [{ name: '猛扑', description: '直线突进 20 尺爪击命中时，目标过 DC 14 力量豁免否则倒地。' }],
    actions: [
      { id: 'ws-stt-bite', name: '利齿撕咬', actionCost: 'action', attackBonus: 6, range: '近战 5 尺', damageExpr: '1d10+5', damageType: '穿刺', description: '命中 +6，1d10+5 穿刺伤害。' },
      { id: 'ws-stt-claw', name: '猛扑利爪', actionCost: 'action', attackBonus: 6, range: '近战 5 尺', damageExpr: '2d6+5', damageType: '挥砍', saveAbility: 'str', saveDc: 14, applyConditionOnFail: '倒地', description: '命中 +6，2d6+5 挥砍伤害（DC 14 力量豁免否则倒地）。' },
    ],
    summary: 'CR 2 月亮德鲁伊 6 级进阶形态：52 HP + 高命中重击扑杀。',
  },
];

export interface WildShapeEligibility5e {
  canWildShape: boolean;
  isMoonDruid: boolean;
  actionCost: 'action' | 'bonus';
  maxCr: number;
  allowSwim: boolean;
  allowFly: boolean;
  reason?: string;
}

/**
 * 5e PHB p.66–69 Druid Wild Shape CR & Movement Eligibility.
 * Standard Druid: Action; Lv.2 CR 1/4, Lv.4 CR 1/2 (+swim), Lv.8 CR 1 (+fly).
 * Circle of the Moon: Bonus Action; Lv.2 CR 1, Lv.6+ CR floor(level / 3); swim at Lv.4, fly at Lv.8.
 */
export function getWildShapeEligibility5e(
  className: string,
  level: number,
  subclass?: string
): WildShapeEligibility5e {
  const isDruid = /德鲁伊|druid/i.test(className || '');
  if (!isDruid || level < 2) {
    return {
      canWildShape: false,
      isMoonDruid: false,
      actionCost: 'action',
      maxCr: 0,
      allowSwim: false,
      allowFly: false,
      reason: '需 2 级及以上德鲁伊方可解锁荒野形态',
    };
  }
  const isMoonDruid = /月亮|moon/i.test(subclass || '');
  const allowSwim = level >= 4;
  const allowFly = level >= 8;
  let maxCr = 0.25;
  if (isMoonDruid) {
    maxCr = level >= 6 ? Math.floor(level / 3) : 1;
  } else {
    if (level >= 8) maxCr = 1;
    else if (level >= 4) maxCr = 0.5;
    else maxCr = 0.25;
  }
  return {
    canWildShape: true,
    isMoonDruid,
    actionCost: isMoonDruid ? 'bonus' : 'action',
    maxCr,
    allowSwim,
    allowFly,
  };
}

export function canDruidPickBeast5e(
  beast: WildShapeBeastPreset,
  elig: WildShapeEligibility5e
): { allowed: boolean; reason?: string } {
  if (!elig.canWildShape) return { allowed: false, reason: elig.reason };
  if (beast.crNum > elig.maxCr) {
    return { allowed: false, reason: `CR ${beast.cr} 超出当前上限 (≤ CR ${elig.maxCr})` };
  }
  if (beast.hasSwim && !elig.allowSwim) {
    return { allowed: false, reason: '需德鲁伊 4 级方可解锁游泳野兽' };
  }
  if (beast.hasFly && !elig.allowFly) {
    return { allowed: false, reason: '需德鲁伊 8 级方可解锁飞行野兽' };
  }
  return { allowed: true };
}

export function createWildShapeFormFromPreset(preset: WildShapeBeastPreset): WildShapeFormState {
  return {
    beastId: preset.id,
    name: preset.name,
    cr: preset.cr,
    hp: preset.maxHp,
    maxHp: preset.maxHp,
    ac: preset.ac,
    speed: preset.speed,
    sizeInCells: preset.sizeInCells,
    abilities: { ...preset.abilities },
    traits: preset.traits.map((t) => ({ ...t })),
    actions: preset.actions.map((a) => ({ ...a })),
  };
}
