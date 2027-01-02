import type { ModuleEntity } from '../types/module.js';
import type { MonsterAction, MonsterCategory, MonsterStatBlock, TurnEconomy } from '../types/monster.js';
import { SRD_BESTIARY_EXTRA } from './srdBestiaryExtra.js';

export const MONSTER_CATEGORIES: MonsterCategory[] = [
  '野兽',
  '类人',
  '不死生物',
  '怪兽',
  '泥怪与构装',
  '巨人',
  '邪魔与精类',
  '元素与异怪',
  '龙类',
  'NPC',
];

export function parseCrValue(cr: string): number {
  const trimmed = (cr || '0').trim();
  if (trimmed.includes('/')) {
    const [a, b] = trimmed.split('/').map(Number);
    return b ? a / b : 0;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : 0;
}

export function inferMonsterSizeInCells(sizeAndType?: string, explicitSize?: number): number {
  if (explicitSize && explicitSize >= 1) return explicitSize;
  const s = sizeAndType || '';
  if (s.includes('超巨型') || /gargantuan/i.test(s)) return 4;
  if (s.includes('巨型') || /huge/i.test(s)) return 3;
  if (s.includes('大型') || /large/i.test(s)) return 2;
  return 1;
}

export function initMonsterSpellSlots(
  statBlock?: MonsterStatBlock
): Record<number, { max: number; used: number }> | undefined {
  if (!statBlock?.spellSlots) return undefined;
  const out: Record<number, { max: number; used: number }> = {};
  for (const [lvlStr, max] of Object.entries(statBlock.spellSlots)) {
    const lvl = Number(lvlStr);
    if (lvl >= 1 && lvl <= 9 && max > 0) {
      out[lvl] = { max, used: 0 };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function createDefaultTurnEconomy(speed = 30): TurnEconomy {
  return {
    actions: 1,
    maxActions: 1,
    bonusActions: 1,
    maxBonusActions: 1,
    reactions: 1,
    maxReactions: 1,
    movementRemaining: speed,
    maxMovement: speed,
  };
}

const CORE_SRD_MONSTERS: MonsterStatBlock[] = [
  {
    id: 'srd-goblin',
    name: '哥布林',
    englishName: 'Goblin',
    category: '类人',
    sizeInCells: 1,
    cr: '1/4',
    sizeAndType: '小型类人生物（哥布林类）',
    ac: 15,
    hp: 7,
    speed: 30,
    initBonus: 2,
    abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
    skills: [{ key: 'stealth', label: '隐匿', bonus: 6 }],
    senses: '黑暗视觉 60 尺，被动察觉 9',
    traits: [
      {
        name: '敏捷逃脱（Nimble Escape）',
        description: '哥布林在自己的每个回合中都可以用附赠动作执行撤离或躲藏动作。',
      },
    ],
    actions: [
      {
        id: 'gob-scimitar',
        name: '弯刀',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '1d6+2',
        damageType: '挥砍',
        range: '近战 5 尺',
      },
      {
        id: 'gob-shortbow',
        name: '短弓',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '1d6+2',
        damageType: '穿刺',
        range: '远程 80/320 尺',
      },
      {
        id: 'gob-hide',
        name: '敏捷逃脱：躲藏',
        actionCost: 'bonus',
        description: '使用附赠动作躲入掩体（自动掷隐匿 +6）。',
      },
      {
        id: 'gob-disengage',
        name: '敏捷逃脱：撤离',
        actionCost: 'bonus',
        description: '使用附赠动作撤离，本回合移动不触发借机攻击。',
      },
    ],
  },
  {
    id: 'srd-goblin-boss',
    name: '哥布林头目',
    englishName: 'Goblin Boss',
    category: '类人',
    sizeInCells: 1,
    cr: '1',
    sizeAndType: '小型类人生物（哥布林类）',
    ac: 17,
    hp: 21,
    speed: 30,
    initBonus: 2,
    abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 8, cha: 10 },
    skills: [{ key: 'stealth', label: '隐匿', bonus: 6 }],
    senses: '黑暗视觉 60 尺，被动察觉 9',
    traits: [
      { name: '多重攻击', description: '用弯刀发动两次攻击（第二次攻击具有劣势）。' },
      { name: '敏捷逃脱', description: '每回合可用附赠动作执行撤离或躲藏。' },
    ],
    actions: [
      {
        id: 'gb-multi',
        name: '多重攻击（×2 弯刀）',
        actionCost: 'action',
        multiattackCount: 2,
        description: '发动两次弯刀攻击（第二次攻击具有劣势），点此解锁 2 次武器攻击。',
      },
      {
        id: 'gb-scimitar',
        name: '弯刀',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '1d6+2',
        damageType: '挥砍',
        range: '近战 5 尺',
      },
      {
        id: 'gb-javelin',
        name: '标枪',
        actionCost: 'action',
        attackBonus: 2,
        damageExpr: '1d6',
        damageType: '穿刺',
        range: '近战 5 尺 / 投掷 30/120 尺',
      },
      {
        id: 'gb-hide',
        name: '敏捷逃脱：躲藏',
        actionCost: 'bonus',
        description: '附赠动作躲藏（自动掷隐匿 +6）。',
      },
      {
        id: 'gb-disengage',
        name: '敏捷逃脱：撤离',
        actionCost: 'bonus',
        description: '附赠动作撤离，不触发借机攻击。',
      },
      {
        id: 'gb-redirect',
        name: '借刀挡箭（Redirect Attack）',
        actionCost: 'reaction',
        description: '可见敌人攻击头目时，以反应与 5 尺内一名哥布林互换位置由其承伤。',
      },
    ],
  },
  {
    id: 'srd-kobold',
    name: '狗头人',
    englishName: 'Kobold',
    category: '类人',
    sizeInCells: 1,
    cr: '1/8',
    sizeAndType: '小型类人生物（狗头人）',
    ac: 12,
    hp: 5,
    speed: 30,
    initBonus: 2,
    abilities: { str: 7, dex: 15, con: 9, int: 8, wis: 7, cha: 8 },
    senses: '黑暗视觉 60 尺，被动察觉 8',
    immunities: ['毒素'],
    traits: [
      { name: '集群战术', description: '目标 5 尺内有未失能盟友时，攻击检定具有优势。' },
      { name: '日照敏感', description: '身处阳光下攻击与视觉察觉检定劣势。' },
    ],
    actions: [
      { id: 'kob-dagger', name: '匕首', actionCost: 'action', attackBonus: 4, damageExpr: '1d4+2', damageType: '穿刺', range: '近战 5 尺' },
      { id: 'kob-sling', name: '投石索', actionCost: 'action', attackBonus: 4, damageExpr: '1d4+2', damageType: '钝击', range: '远程 30/120 尺' },
    ],
  },
  {
    id: 'srd-hobgoblin',
    name: '大地精',
    englishName: 'Hobgoblin',
    category: '类人',
    sizeInCells: 1,
    cr: '1/2',
    sizeAndType: '中型类人生物（哥布林类）',
    ac: 18,
    hp: 11,
    speed: 30,
    initBonus: 1,
    abilities: { str: 13, dex: 12, con: 12, int: 10, wis: 10, cha: 9 },
    senses: '黑暗视觉 60 尺，被动察觉 10',
    traits: [
      { name: '军事优势（Martial Advantage）', description: '每回合一次，命中 5 尺内有大地精盟友的目标时额外造成 2d6 伤害！' },
    ],
    actions: [
      { id: 'hg-longsword', name: '长剑', actionCost: 'action', attackBonus: 3, damageExpr: '1d8+1', damageType: '挥砍', range: '近战 5 尺' },
      { id: 'hg-longbow', name: '长弓', actionCost: 'action', attackBonus: 3, damageExpr: '1d8+1', damageType: '穿刺', range: '远程 150/600 尺' },
      { id: 'hg-martial', name: '军事优势附加伤害', actionCost: 'free', damageExpr: '2d6', damageType: '额外伤害', description: '目标 5 尺内有盟友时每回合触发一次。' },
    ],
  },
  {
    id: 'srd-bugbear',
    name: '熊地精',
    englishName: 'Bugbear',
    category: '类人',
    sizeInCells: 1,
    cr: '1',
    sizeAndType: '中型类人生物（哥布林类）',
    ac: 16,
    hp: 27,
    speed: 30,
    initBonus: 2,
    abilities: { str: 15, dex: 14, con: 13, int: 8, wis: 11, cha: 9 },
    skills: [
      { key: 'stealth', label: '隐匿', bonus: 6 },
      { key: 'survival', label: '求生', bonus: 2 },
    ],
    senses: '黑暗视觉 60 尺，被动察觉 10',
    traits: [
      { name: '残暴（Brute）', description: '近战武器命中额外造成一颗武器骰（已计入钉头锤 2d8）。' },
      { name: '突袭攻击', description: '战斗首轮命中受突袭目标额外造成 2d6 伤害。' },
    ],
    actions: [
      { id: 'bb-morningstar', name: '钉头锤', actionCost: 'action', attackBonus: 4, damageExpr: '2d8+2', damageType: '穿刺', range: '近战 5 尺' },
      { id: 'bb-javelin', name: '标枪', actionCost: 'action', attackBonus: 4, damageExpr: '2d6+2', damageType: '穿刺', range: '近战 5 尺 / 投掷 30/120 尺' },
      { id: 'bb-surprise', name: '突袭额外伤害', actionCost: 'free', damageExpr: '2d6', damageType: '穿刺', description: '命中受突袭生物时触发。' },
    ],
  },
  {
    id: 'srd-bandit',
    name: '强盗',
    englishName: 'Bandit',
    category: 'NPC',
    role: 'Monster',
    sizeInCells: 1,
    cr: '1/8',
    sizeAndType: '中型类人生物',
    ac: 12,
    hp: 11,
    speed: 30,
    initBonus: 1,
    abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
    senses: '被动察觉 10',
    traits: [],
    actions: [
      { id: 'ban-scimitar', name: '弯刀', actionCost: 'action', attackBonus: 3, damageExpr: '1d6+1', damageType: '挥砍', range: '近战 5 尺' },
      { id: 'ban-crossbow', name: '轻弩', actionCost: 'action', attackBonus: 3, damageExpr: '1d8+1', damageType: '穿刺', range: '远程 80/320 尺' },
    ],
  },
  {
    id: 'srd-bandit-captain',
    name: '强盗首领',
    englishName: 'Bandit Captain',
    category: 'NPC',
    role: 'Monster',
    sizeInCells: 1,
    cr: '2',
    sizeAndType: '中型类人生物',
    ac: 15,
    hp: 65,
    speed: 30,
    initBonus: 3,
    abilities: { str: 15, dex: 16, con: 14, int: 14, wis: 11, cha: 14 },
    savingThrows: { str: 4, dex: 5, wis: 2 },
    skills: [
      { key: 'athletics', label: '运动', bonus: 4 },
      { key: 'deception', label: '欺瞒', bonus: 4 },
    ],
    senses: '被动察觉 10',
    traits: [{ name: '多重攻击', description: '发动 3 次近战攻击（2 次弯刀 + 1 次匕首）或 2 次投掷匕首。' }],
    actions: [
      {
        id: 'bc-multi',
        name: '多重攻击（×3 次攻击）',
        actionCost: 'action',
        multiattackCount: 3,
        description: '发动 3 次近战攻击（2 次弯刀 + 1 次匕首）或 2 次投掷匕首。',
      },
      { id: 'bc-scimitar', name: '弯刀', actionCost: 'action', attackBonus: 5, damageExpr: '1d6+3', damageType: '挥砍', range: '近战 5 尺' },
      { id: 'bc-dagger', name: '匕首（近战/投掷）', actionCost: 'action', attackBonus: 5, damageExpr: '1d4+3', damageType: '穿刺', range: '5 尺 / 20/60 尺' },
      { id: 'bc-parry', name: '格挡（Parry +2 AC）', actionCost: 'reaction', tempAcBonus: 2, description: '面对可见近战攻击时以反应令自身临时 AC +2。' },
    ],
  },
  {
    id: 'srd-wolf',
    name: '荒野恶狼',
    englishName: 'Wolf',
    category: '野兽',
    sizeInCells: 1,
    cr: '1/4',
    sizeAndType: '中型野兽',
    ac: 13,
    hp: 11,
    speed: 40,
    initBonus: 2,
    abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
    skills: [
      { key: 'perception', label: '察觉', bonus: 3 },
      { key: 'stealth', label: '隐匿', bonus: 4 },
    ],
    senses: '被动察觉 13',
    traits: [
      { name: '集群战术', description: '目标 5 尺内有未失能盟友时攻击优势。' },
      { name: '敏锐听嗅', description: '听觉/嗅觉察觉优势。' },
    ],
    actions: [
      {
        id: 'wolf-bite',
        name: '啃咬（DC 11 力量防倒地）',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '2d4+2',
        damageType: '穿刺',
        range: '近战 5 尺',
        saveAbility: 'str',
        saveDc: 11,
        applyConditionOnFail: '倒地',
        description: '命中生物须过 DC 11 力量豁免，否则倒地。',
      },
    ],
  },
  {
    id: 'srd-dire-wolf',
    name: '恐狼',
    englishName: 'Dire Wolf',
    category: '野兽',
    sizeInCells: 2,
    cr: '1',
    sizeAndType: '大型野兽',
    ac: 14,
    hp: 37,
    speed: 50,
    initBonus: 2,
    abilities: { str: 17, dex: 15, con: 15, int: 3, wis: 12, cha: 7 },
    skills: [
      { key: 'perception', label: '察觉', bonus: 3 },
      { key: 'stealth', label: '隐匿', bonus: 4 },
    ],
    senses: '被动察觉 13',
    traits: [{ name: '集群战术', description: '目标 5 尺内有未失能盟友时攻击优势。' }],
    actions: [
      {
        id: 'dw-bite',
        name: '重咬（DC 13 力量防倒地）',
        actionCost: 'action',
        attackBonus: 5,
        damageExpr: '2d6+3',
        damageType: '穿刺',
        range: '近战 5 尺',
        saveAbility: 'str',
        saveDc: 13,
        applyConditionOnFail: '倒地',
        description: '命中生物须过 DC 13 力量豁免，否则倒地。',
      },
    ],
  },
  {
    id: 'srd-skeleton',
    name: '骷髅战士',
    englishName: 'Skeleton',
    category: '不死生物',
    sizeInCells: 1,
    cr: '1/4',
    sizeAndType: '中型不死生物',
    ac: 13,
    hp: 13,
    speed: 30,
    initBonus: 2,
    abilities: { str: 10, dex: 14, con: 15, int: 6, wis: 8, cha: 5 },
    senses: '黑暗视觉 60 尺，被动察觉 9',
    vulnerabilities: ['钝击'],
    immunities: ['毒素'],
    conditionImmunities: ['中毒', '力竭'],
    traits: [{ name: '易伤与免疫', description: '钝击易伤；免疫毒素伤害、中毒与力竭。' }],
    actions: [
      { id: 'sk-shortsword', name: '短剑', actionCost: 'action', attackBonus: 4, damageExpr: '1d6+2', damageType: '穿刺', range: '近战 5 尺' },
      { id: 'sk-shortbow', name: '短弓', actionCost: 'action', attackBonus: 4, damageExpr: '1d6+2', damageType: '穿刺', range: '远程 80/320 尺' },
    ],
  },
  {
    id: 'srd-zombie',
    name: '僵尸',
    englishName: 'Zombie',
    category: '不死生物',
    sizeInCells: 1,
    cr: '1/4',
    sizeAndType: '中型不死生物',
    ac: 8,
    hp: 22,
    speed: 20,
    initBonus: -2,
    abilities: { str: 13, dex: 6, con: 16, int: 3, wis: 6, cha: 5 },
    savingThrows: { wis: 0 },
    senses: '黑暗视觉 60 尺，被动察觉 8',
    immunities: ['毒素'],
    conditionImmunities: ['中毒'],
    undeadFortitude: true,
    traits: [
      { name: '不死坚韧（Undead Fortitude）', description: '受非光耀/非重击伤害致 HP 归 0 时，体质豁免 DC = 5 + 伤害值，成功则改留 1 HP！' },
    ],
    actions: [
      { id: 'zom-slam', name: '猛击', actionCost: 'action', attackBonus: 3, damageExpr: '1d6+1', damageType: '钝击', range: '近战 5 尺' },
    ],
  },
  {
    id: 'srd-ghoul',
    name: '食尸鬼',
    englishName: 'Ghoul',
    category: '不死生物',
    sizeInCells: 1,
    cr: '1',
    sizeAndType: '中型不死生物',
    ac: 12,
    hp: 22,
    speed: 30,
    initBonus: 2,
    abilities: { str: 13, dex: 15, con: 10, int: 7, wis: 10, cha: 6 },
    senses: '黑暗视觉 60 尺，被动察觉 10',
    immunities: ['毒素'],
    conditionImmunities: ['魅惑', '力竭', '中毒'],
    traits: [{ name: '不死免疫', description: '免疫毒素伤害，免疫魅惑、力竭、中毒。' }],
    actions: [
      { id: 'gh-bite', name: '撕咬', actionCost: 'action', attackBonus: 2, damageExpr: '2d6+2', damageType: '穿刺', range: '近战 5 尺' },
      {
        id: 'gh-claws',
        name: '麻痹利爪（DC 10 体质防麻痹）',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '2d4+2',
        damageType: '挥砍',
        range: '近战 5 尺',
        saveAbility: 'con',
        saveDc: 10,
        applyConditionOnFail: '麻痹',
        description: '命中非精灵/非不死生物须过 DC 10 体质豁免，失败陷入【麻痹】1 分钟（每回合末重掷）。',
      },
    ],
  },
  {
    id: 'srd-orc',
    name: '兽人狂战士',
    englishName: 'Orc',
    category: '类人',
    sizeInCells: 1,
    cr: '1/2',
    sizeAndType: '中型类人生物（兽人）',
    ac: 13,
    hp: 15,
    speed: 30,
    initBonus: 1,
    abilities: { str: 16, dex: 12, con: 16, int: 7, wis: 11, cha: 10 },
    skills: [{ key: 'intimidation', label: '威吓', bonus: 2 }],
    senses: '黑暗视觉 60 尺，被动察觉 10',
    traits: [{ name: '好斗（Aggressive）', description: '附赠动作向可见敌人冲锋至多等于其移速的距离。' }],
    actions: [
      { id: 'orc-greataxe', name: '巨斧', actionCost: 'action', attackBonus: 5, damageExpr: '1d12+3', damageType: '挥砍', range: '近战 5 尺' },
      { id: 'orc-javelin', name: '标枪', actionCost: 'action', attackBonus: 5, damageExpr: '1d6+3', damageType: '穿刺', range: '5 尺 / 30/120 尺' },
      { id: 'orc-aggro', name: '好斗冲锋（+30尺向敌移动）', actionCost: 'bonus', grantMoveFt: 30, description: '向一名可见敌人移动至多 30 尺。' },
    ],
  },
  {
    id: 'srd-ogre',
    name: '食人魔',
    englishName: 'Ogre',
    category: '巨人',
    sizeInCells: 2,
    cr: '2',
    sizeAndType: '大型巨人',
    ac: 11,
    hp: 59,
    speed: 40,
    initBonus: -1,
    abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
    senses: '黑暗视觉 60 尺，被动察觉 8',
    traits: [],
    actions: [
      { id: 'ogre-club', name: '巨棒', actionCost: 'action', attackBonus: 6, damageExpr: '2d8+4', damageType: '钝击', range: '近战 5 尺' },
      { id: 'ogre-javelin', name: '巨型标枪', actionCost: 'action', attackBonus: 6, damageExpr: '2d6+4', damageType: '穿刺', range: '5 尺 / 30/120 尺' },
    ],
  },
  {
    id: 'srd-owlbear',
    name: '枭熊',
    englishName: 'Owlbear',
    category: '怪兽',
    sizeInCells: 2,
    cr: '3',
    sizeAndType: '大型怪兽',
    ac: 13,
    hp: 59,
    speed: 40,
    initBonus: 1,
    abilities: { str: 20, dex: 12, con: 17, int: 3, wis: 12, cha: 7 },
    skills: [{ key: 'perception', label: '察觉', bonus: 3 }],
    senses: '黑暗视觉 60 尺，被动察觉 13',
    traits: [
      { name: '多重攻击', description: '每回合发动 1 次喙啄与 1 次利爪攻击。' },
      { name: '敏锐视觉与嗅觉', description: '视觉与嗅觉察觉检定优势。' },
    ],
    actions: [
      {
        id: 'owl-multi',
        name: '多重攻击（喙啄 + 利爪）',
        actionCost: 'action',
        multiattackCount: 2,
        description: '消耗 1 动作解锁 1 次喙啄 + 1 次利爪攻击。',
      },
      { id: 'owl-beak', name: '喙啄', actionCost: 'action', attackBonus: 7, damageExpr: '1d10+5', damageType: '穿刺', range: '近战 5 尺' },
      { id: 'owl-claws', name: '利爪', actionCost: 'action', attackBonus: 7, damageExpr: '2d8+5', damageType: '挥砍', range: '近战 5 尺' },
    ],
  },
  {
    id: 'srd-young-red-dragon',
    name: '幼红龙',
    englishName: 'Young Red Dragon',
    category: '龙类',
    sizeInCells: 2,
    cr: '10',
    sizeAndType: '大型龙类',
    ac: 18,
    hp: 178,
    speed: 80,
    initBonus: 0,
    abilities: { str: 23, dex: 10, con: 21, int: 14, wis: 11, cha: 19 },
    savingThrows: { dex: 4, con: 9, wis: 4, cha: 8 },
    skills: [
      { key: 'perception', label: '察觉', bonus: 8 },
      { key: 'stealth', label: '隐匿', bonus: 4 },
    ],
    senses: '盲视 30 尺，黑暗视觉 120 尺，被动察觉 18',
    immunities: ['火焰'],
    traits: [
      { name: '多重攻击', description: '发动 1 次啃咬与 2 次利爪攻击。' },
      { name: '火焰免疫 & 飞行 80 尺', description: '免疫火焰伤害。' },
    ],
    actions: [
      {
        id: 'yrd-multi',
        name: '多重攻击（龙噬 + 龙爪×2）',
        actionCost: 'action',
        multiattackCount: 3,
        description: '消耗 1 动作解锁 3 次攻击（1 次龙噬 + 2 次龙爪）。',
      },
      { id: 'yrd-bite', name: '龙噬（含 1d6 火焰）', actionCost: 'action', attackBonus: 10, damageExpr: '2d10+6', damageType: '穿刺', bonusDamageExpr: '1d6', bonusDamageType: '火焰', range: '近战 10 尺' },
      { id: 'yrd-claw', name: '龙爪', actionCost: 'action', attackBonus: 10, damageExpr: '2d6+6', damageType: '挥砍', range: '近战 5 尺' },
      {
        id: 'yrd-breath',
        name: '火焰吐息（充能 5-6 · DC 17 敏）',
        actionCost: 'action',
        rechargeMin: 5,
        damageExpr: '16d6',
        damageType: '火焰',
        range: '30 尺锥状',
        saveAbility: 'dex',
        saveDc: 17,
        saveHalfOnSuccess: true,
        targetSpec: { mode: 'aoe', targetDisposition: 'enemy', aoeShape: 'cone', aoeSizeFt: 30, aoeOrigin: 'self' },
        description: '30 尺锥状烈焰，敏捷豁免 DC 17 失败受 16d6 火焰伤害，成功减半。',
      },
    ],
  },
];

export const SRD_MONSTERS: MonsterStatBlock[] = [...CORE_SRD_MONSTERS, ...SRD_BESTIARY_EXTRA];

export function findSrdMonsterById(id?: string): MonsterStatBlock | undefined {
  if (!id) return undefined;
  return SRD_MONSTERS.find((m) => m.id === id);
}

/**
 * Deep-clones a MonsterStatBlock so spawned instances NEVER share mutable nested objects
 * or arrays (`abilities`, `actions`, `resistances`, `spellSlots`, etc.) with siblings or SRD templates!
 */
export function cloneMonsterStatBlock(sb: MonsterStatBlock): MonsterStatBlock {
  return {
    ...sb,
    abilities: { ...sb.abilities },
    savingThrows: sb.savingThrows ? { ...sb.savingThrows } : undefined,
    skills: sb.skills ? sb.skills.map((s) => ({ ...s })) : undefined,
    resistances: sb.resistances ? [...sb.resistances] : undefined,
    immunities: sb.immunities ? [...sb.immunities] : undefined,
    vulnerabilities: sb.vulnerabilities ? [...sb.vulnerabilities] : undefined,
    damageAbsorption: sb.damageAbsorption ? [...sb.damageAbsorption] : undefined,
    conditionImmunities: sb.conditionImmunities ? [...sb.conditionImmunities] : undefined,
    legendaryActions: sb.legendaryActions
      ? sb.legendaryActions.map((la) => ({
          ...la,
          applySelfConditions: la.applySelfConditions ? [...la.applySelfConditions] : undefined,
          targetSpec: la.targetSpec ? { ...la.targetSpec } : undefined,
        }))
      : undefined,
    deathBurst: sb.deathBurst ? { ...sb.deathBurst } : undefined,
    spellSlots: sb.spellSlots ? { ...sb.spellSlots } : undefined,
    regeneration: sb.regeneration
      ? {
          ...sb.regeneration,
          suppressedBy: [...sb.regeneration.suppressedBy],
        }
      : undefined,
    traits: (sb.traits || []).map((t) => ({ ...t })),
    actions: (sb.actions || []).map((a) => ({
      ...a,
      applySelfConditions: a.applySelfConditions ? [...a.applySelfConditions] : undefined,
      targetSpec: a.targetSpec ? { ...a.targetSpec } : undefined,
    })),
  };
}

/**
 * Allocates collision-free sequential instance names (`地精 #1`, `地精 #2`, ...) across
 * multiple spawn waves on the same map/initiative list.
 */
export function allocateMonsterInstanceNames(
  baseName: string,
  count: number,
  existingNames: string[]
): string[] {
  const cleanBase = (baseName || '怪物').trim();
  const safeCount = Math.max(1, Math.floor(count || 1));
  const escaped = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const numberedRegex = new RegExp(`^${escaped}\\s*#?(\\d+)$`);
  let hasExact = false;
  let maxNum = 0;

  for (const raw of existingNames) {
    const trimmed = (raw || '').trim();
    if (trimmed === cleanBase) {
      hasExact = true;
      if (maxNum < 1) maxNum = 1;
      continue;
    }
    const m = numberedRegex.exec(trimmed);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  if (safeCount === 1 && !hasExact && maxNum === 0) {
    return [cleanBase];
  }

  const start = maxNum > 0 ? maxNum + 1 : 1;
  const out: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    out.push(`${cleanBase} #${start + i}`);
  }
  return out;
}

/**
 * Resolves a full MonsterStatBlock for any monster combatant, even if it was added without an explicit statBlock.
 * Always returns a deep-cloned independent instance!
 */
export function resolveMonsterStatBlock(input: {
  id: string;
  name: string;
  hp?: number;
  maxHp?: number;
  ac?: number;
  initBonus?: number;
  statBlock?: MonsterStatBlock;
}): MonsterStatBlock {
  if (input.statBlock && input.statBlock.actions && input.statBlock.actions.length > 0) {
    return cloneMonsterStatBlock({
      ...input.statBlock,
      name: input.name || input.statBlock.name,
      hp: input.maxHp ?? input.hp ?? input.statBlock.hp,
      ac: input.ac ?? input.statBlock.ac,
      initBonus: input.initBonus ?? input.statBlock.initBonus,
    });
  }

  const strippedName = input.name.replace(/\s*#?\d+\s*$/, '').trim();
  const lowerName = strippedName.toLowerCase();
  // Prefer longest matching monster name first (e.g. "哥布林头目" before "哥布林")
  const sorted = [...SRD_MONSTERS].sort((a, b) => b.name.length - a.name.length);
  const matched =
    sorted.find((m) => strippedName === m.name || input.name === m.name) ||
    sorted.find((m) => strippedName.includes(m.name) || input.name.includes(m.name)) ||
    sorted.find((m) => m.englishName && lowerName.includes(m.englishName.toLowerCase()));
  if (matched) {
    return cloneMonsterStatBlock({
      ...matched,
      id: input.id,
      name: input.name,
      hp: input.maxHp ?? input.hp ?? matched.hp,
      ac: input.ac ?? matched.ac,
      initBonus: input.initBonus ?? matched.initBonus,
    });
  }

  const fallbackInit = input.initBonus ?? 1;
  const dexScore = Math.max(6, Math.min(20, 10 + fallbackInit * 2));
  return {
    id: input.id,
    name: input.name,
    cr: '自定义',
    sizeAndType: '自定义怪物',
    ac: input.ac ?? 13,
    hp: input.maxHp ?? input.hp ?? 15,
    speed: 30,
    initBonus: fallbackInit,
    abilities: { str: 14, dex: dexScore, con: 12, int: 8, wis: 10, cha: 8 },
    traits: [{ name: '通用怪物模板', description: '可直接在下方点击标准 5e 战斗动作或追加自定义动作。' }],
    actions: [
      {
        id: `${input.id}-melee`,
        name: '近战挥击',
        actionCost: 'action',
        attackBonus: 4,
        damageExpr: '1d8+2',
        damageType: '挥砍',
        range: '近战 5 尺',
      },
      {
        id: `${input.id}-ranged`,
        name: '远程投射',
        actionCost: 'action',
        attackBonus: 3,
        damageExpr: '1d6+1',
        damageType: '穿刺',
        range: '远程 60 尺',
      },
    ],
  };
}

/**
 * Builds a usable MonsterStatBlock from a ModuleEntity (even if it only has plain-text `actions`).
 */
export function buildStatBlockFromEntity(entity: ModuleEntity): MonsterStatBlock {
  if (entity.statBlock) return cloneMonsterStatBlock(entity.statBlock);

  const sorted = [...SRD_MONSTERS].sort((a, b) => b.name.length - a.name.length);
  const matched = sorted.find((m) => entity.name.includes(m.name));
  if (matched) {
    return cloneMonsterStatBlock({
      ...matched,
      id: entity.id,
      name: entity.name,
      hp: entity.hp,
      ac: entity.ac,
      initBonus: entity.initBonus,
    });
  }

  const parsedActions: MonsterAction[] = [];
  const segments = (entity.actions || '').split(/[；;\n]+/).filter((s) => s.trim());
  segments.forEach((seg, idx) => {
    const trimmed = seg.trim();
    const isBonus = /附赠/.test(trimmed);
    const isReaction = /反应/.test(trimmed);
    const namePart = trimmed.split(/[：:]/)[0]?.trim() || `动作 ${idx + 1}`;
    const atkMatch = /([+-]\d+)\s*命中/.exec(trimmed);
    const dmgMatch = /(\d+d\d+(?:[+-]\d+)?)\s*([\u4e00-\u9fa5]{1,4})?/.exec(trimmed);

    parsedActions.push({
      id: `${entity.id}-act-${idx}`,
      name: namePart.slice(0, 22),
      actionCost: isReaction ? 'reaction' : isBonus ? 'bonus' : 'action',
      attackBonus: atkMatch ? parseInt(atkMatch[1], 10) : undefined,
      damageExpr: dmgMatch ? dmgMatch[1] : undefined,
      damageType: dmgMatch?.[2] || undefined,
      description: trimmed,
    });
  });

  if (parsedActions.length === 0) {
    parsedActions.push({
      id: `${entity.id}-basic`,
      name: '近战攻击',
      actionCost: 'action',
      attackBonus: 4,
      damageExpr: '1d6+2',
      damageType: '挥砍',
    });
  }

  const dexScore = Math.max(6, Math.min(20, 10 + entity.initBonus * 2));
  return {
    id: entity.id,
    name: entity.name,
    cr: '自定义',
    sizeAndType: entity.role === 'NPC' ? '中型类人 NPC' : '模组怪物',
    ac: entity.ac,
    hp: entity.hp,
    speed: 30,
    initBonus: entity.initBonus,
    abilities: { str: 12, dex: dexScore, con: 12, int: 10, wis: 10, cha: 10 },
    traits: entity.personality ? [{ name: '性格与战术', description: entity.personality }] : [],
    actions: parsedActions,
  };
}
