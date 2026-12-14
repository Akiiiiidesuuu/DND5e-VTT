import type {
  AbilityKey,
  CharacterAttack,
  CharacterSheet,
  ClassResource,
  HitDieSize,
  SkillKey,
  SpellLevel,
} from '../types/character.js';
import type { ConditionTag, HealthTier } from '../types/combat.js';

export const ABILITY_LIST: Array<{ key: AbilityKey; label: string; short: string }> = [
  { key: 'str', label: '力量', short: 'STR' },
  { key: 'dex', label: '敏捷', short: 'DEX' },
  { key: 'con', label: '体质', short: 'CON' },
  { key: 'int', label: '智力', short: 'INT' },
  { key: 'wis', label: '感知', short: 'WIS' },
  { key: 'cha', label: '魅力', short: 'CHA' },
];

export const SKILL_LIST: Array<{ key: SkillKey; label: string; ability: AbilityKey }> = [
  { key: 'acrobatics', label: '体操', ability: 'dex' },
  { key: 'animalHandling', label: '驯兽', ability: 'wis' },
  { key: 'arcana', label: '奥秘', ability: 'int' },
  { key: 'athletics', label: '运动', ability: 'str' },
  { key: 'deception', label: '欺瞒', ability: 'cha' },
  { key: 'history', label: '历史', ability: 'int' },
  { key: 'insight', label: '洞悉', ability: 'wis' },
  { key: 'intimidation', label: '威吓', ability: 'cha' },
  { key: 'investigation', label: '调查', ability: 'int' },
  { key: 'medicine', label: '医药', ability: 'wis' },
  { key: 'nature', label: '自然', ability: 'int' },
  { key: 'perception', label: '察觉', ability: 'wis' },
  { key: 'performance', label: '表演', ability: 'cha' },
  { key: 'persuasion', label: '游说', ability: 'cha' },
  { key: 'religion', label: '宗教', ability: 'int' },
  { key: 'sleightOfHand', label: '巧手', ability: 'dex' },
  { key: 'stealth', label: '隐匿', ability: 'dex' },
  { key: 'survival', label: '求生', ability: 'wis' },
];

export const CONDITION_TAGS: ConditionTag[] = [
  '专注',
  '倒地',
  '中毒',
  '隐形',
  '眩晕',
  '束缚',
  '魅惑',
  '恐慌',
  '失明',
  '麻痹',
  '昏迷',
  '力竭',
];

export const HEALTH_TIER_META: Record<
  HealthTier,
  { label: string; colorClass: string; barClass: string; barPercent: number }
> = {
  healthy: {
    label: '健康',
    colorClass: 'text-emerald-400',
    barClass: 'bg-emerald-500',
    barPercent: 100,
  },
  injured: {
    label: '轻伤',
    colorClass: 'text-lime-400',
    barClass: 'bg-lime-500',
    barPercent: 68,
  },
  bloodied: {
    label: '重伤',
    colorClass: 'text-amber-400',
    barClass: 'bg-amber-500',
    barPercent: 40,
  },
  critical: {
    label: '濒死',
    colorClass: 'text-rose-400',
    barClass: 'bg-rose-600',
    barPercent: 16,
  },
  dead: {
    label: '倒下',
    colorClass: 'text-zinc-500',
    barClass: 'bg-zinc-700',
    barPercent: 0,
  },
};

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COSTS: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

export interface SrdRacePreset {
  id: string;
  name: string;
  speed: number;
  abilityBonuses: Partial<Record<AbilityKey, number>>;
  bonusSummary: string;
  traits: string;
  languages: string;
}

export const SRD_RACES: SrdRacePreset[] = [
  {
    id: 'human',
    name: '人类',
    speed: 30,
    abilityBonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
    bonusSummary: '全属性 +1',
    traits: '适应力强，均衡成长',
    languages: '通用语、另选一门语言',
  },
  {
    id: 'elf',
    name: '精灵',
    speed: 30,
    abilityBonuses: { dex: 2, int: 1 },
    bonusSummary: '敏捷 +2，智力 +1（高精灵）',
    traits: '黑暗视觉 60 尺、敏锐感官（察觉熟练）、精类血统、出神（4小时长休）',
    languages: '通用语、精灵语',
  },
  {
    id: 'dwarf',
    name: '矮人',
    speed: 25,
    abilityBonuses: { con: 2, str: 2 },
    bonusSummary: '体质 +2，力量 +2（山地矮人）',
    traits: '黑暗视觉 60 尺、矮人体魄（毒伤抗性、对抗中毒豁免优势）、石艺精熟',
    languages: '通用语、矮人语',
  },
  {
    id: 'halfling',
    name: '半身人',
    speed: 25,
    abilityBonuses: { dex: 2, cha: 1 },
    bonusSummary: '敏捷 +2，魅力 +1（轻足）',
    traits: '幸运（攻击/检定/豁免出1可重掷）、勇敢（对抗恐慌豁免优势）、灵活移动',
    languages: '通用语、半身人语',
  },
  {
    id: 'tiefling',
    name: '提夫林',
    speed: 30,
    abilityBonuses: { cha: 2, int: 1 },
    bonusSummary: '魅力 +2，智力 +1',
    traits: '黑暗视觉 60 尺、炼狱抗性（火焰伤害抗性）、炼狱遗赠（奇术戏法）',
    languages: '通用语、炼狱语',
  },
  {
    id: 'dragonborn',
    name: '龙裔',
    speed: 30,
    abilityBonuses: { str: 2, cha: 1 },
    bonusSummary: '力量 +2，魅力 +1',
    traits: '龙族血统、吐息武器（短休恢复）、对应元素伤害抗性',
    languages: '通用语、龙语',
  },
  {
    id: 'gnome',
    name: '侏儒',
    speed: 25,
    abilityBonuses: { int: 2, con: 1 },
    bonusSummary: '智力 +2，体质 +1（岩侏儒）',
    traits: '黑暗视觉 60 尺、侏儒狡黠（对抗魔法的智/感/魅豁免优势）',
    languages: '通用语、侏儒语',
  },
  {
    id: 'half-elf',
    name: '半精灵',
    speed: 30,
    abilityBonuses: { cha: 2, dex: 1, con: 1 },
    bonusSummary: '魅力 +2，敏捷 +1，体质 +1',
    traits: '黑暗视觉 60 尺、精类血统、多才多艺（额外2项技能熟练）',
    languages: '通用语、精灵语、另选一门语言',
  },
  {
    id: 'half-orc',
    name: '半兽人',
    speed: 30,
    abilityBonuses: { str: 2, con: 1 },
    bonusSummary: '力量 +2，体质 +1',
    traits: '黑暗视觉 60 尺、凶恶威吓、坚韧不屈（HP归0时改为1，每日1次）、野蛮重击',
    languages: '通用语、兽人语',
  },
];

export interface SrdClassPreset {
  id: string;
  name: string;
  hitDie: HitDieSize;
  primaryAbility: AbilityKey;
  savingThrows: AbilityKey[];
  spellcastingAbility: AbilityKey | null;
  armorAndWeaponProficiencies: string;
  startingAc: number;
  level1SpellSlots?: Partial<Record<SpellLevel, number>>;
  isPactCaster?: boolean;
  defaultResources: Array<Omit<ClassResource, 'id'>>;
  defaultAttacks: Array<Omit<CharacterAttack, 'id'>>;
  recommendedSkills: SkillKey[];
}

export const SRD_CLASSES: SrdClassPreset[] = [
  {
    id: 'barbarian',
    name: '野蛮人',
    hitDie: 12,
    primaryAbility: 'str',
    savingThrows: ['str', 'con'],
    spellcastingAbility: null,
    armorAndWeaponProficiencies: '轻甲、中甲、盾牌；简易武器、军用武器',
    startingAc: 14,
    defaultResources: [{ name: '狂暴', current: 2, max: 2, resetOn: 'long' }],
    defaultAttacks: [
      {
        name: '巨斧',
        attackType: 'melee',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d12',
        addAbilityToDamage: true,
        damageType: '挥砍',
      },
    ],
    recommendedSkills: ['athletics', 'perception'],
  },
  {
    id: 'bard',
    name: '吟游诗人',
    hitDie: 8,
    primaryAbility: 'cha',
    savingThrows: ['dex', 'cha'],
    spellcastingAbility: 'cha',
    armorAndWeaponProficiencies: '轻甲；简易武器、手弩、长剑、细剑、短剑',
    startingAc: 13,
    level1SpellSlots: { 1: 2 },
    defaultResources: [{ name: '诗人激励 (d6)', current: 3, max: 3, resetOn: 'long' }],
    defaultAttacks: [
      {
        name: '细剑',
        attackType: 'melee',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
    ],
    recommendedSkills: ['persuasion', 'performance', 'deception'],
  },
  {
    id: 'cleric',
    name: '牧师',
    hitDie: 8,
    primaryAbility: 'wis',
    savingThrows: ['wis', 'cha'],
    spellcastingAbility: 'wis',
    armorAndWeaponProficiencies: '轻甲、中甲、盾牌；简易武器',
    startingAc: 16,
    level1SpellSlots: { 1: 2 },
    defaultResources: [{ name: '引导神力', current: 1, max: 1, resetOn: 'short' }],
    defaultAttacks: [
      {
        name: '硬头锤',
        attackType: 'melee',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d6',
        addAbilityToDamage: true,
        damageType: '钝击',
      },
      {
        name: '曳光弹',
        attackType: 'spell',
        ability: 'spell',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '4d6',
        addAbilityToDamage: false,
        damageType: '光耀',
      },
    ],
    recommendedSkills: ['insight', 'religion'],
  },
  {
    id: 'druid',
    name: '德鲁伊',
    hitDie: 8,
    primaryAbility: 'wis',
    savingThrows: ['int', 'wis'],
    spellcastingAbility: 'wis',
    armorAndWeaponProficiencies: '轻甲、中甲、盾牌（非金属）；弯刀、木棒、匕首、飞镖、长矛、法杖等',
    startingAc: 14,
    level1SpellSlots: { 1: 2 },
    defaultResources: [{ name: '荒野形态', current: 2, max: 2, resetOn: 'short' }],
    defaultAttacks: [
      {
        name: '燃火术',
        attackType: 'spell',
        ability: 'spell',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: false,
        damageType: '火焰',
      },
    ],
    recommendedSkills: ['nature', 'perception'],
  },
  {
    id: 'fighter',
    name: '战士',
    hitDie: 10,
    primaryAbility: 'str',
    savingThrows: ['str', 'con'],
    spellcastingAbility: null,
    armorAndWeaponProficiencies: '所有护甲、盾牌；简易武器、军用武器',
    startingAc: 16,
    defaultResources: [
      { name: '回气 (1d10+等级)', current: 1, max: 1, resetOn: 'short' },
      { name: '动作如潮', current: 1, max: 1, resetOn: 'short' },
    ],
    defaultAttacks: [
      {
        name: '长剑',
        attackType: 'melee',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '挥砍',
      },
      {
        name: '轻弩',
        attackType: 'ranged',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
    ],
    recommendedSkills: ['athletics', 'perception'],
  },
  {
    id: 'monk',
    name: '武僧',
    hitDie: 8,
    primaryAbility: 'dex',
    savingThrows: ['str', 'dex'],
    spellcastingAbility: null,
    armorAndWeaponProficiencies: '无护甲熟练（无甲防御）；简易武器、短剑',
    startingAc: 15,
    defaultResources: [{ name: '气点 (Ki)', current: 2, max: 2, resetOn: 'short' }],
    defaultAttacks: [
      {
        name: '徒手打击',
        attackType: 'melee',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d4',
        addAbilityToDamage: true,
        damageType: '钝击',
      },
    ],
    recommendedSkills: ['acrobatics', 'stealth'],
  },
  {
    id: 'paladin',
    name: '圣武士',
    hitDie: 10,
    primaryAbility: 'str',
    savingThrows: ['wis', 'cha'],
    spellcastingAbility: 'cha',
    armorAndWeaponProficiencies: '所有护甲、盾牌；简易武器、军用武器',
    startingAc: 16,
    defaultResources: [{ name: '圣疗池 (5×等级)', current: 5, max: 5, resetOn: 'long' }],
    defaultAttacks: [
      {
        name: '长剑',
        attackType: 'melee',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '挥砍',
      },
    ],
    recommendedSkills: ['athletics', 'persuasion'],
  },
  {
    id: 'ranger',
    name: '游侠',
    hitDie: 10,
    primaryAbility: 'dex',
    savingThrows: ['str', 'dex'],
    spellcastingAbility: 'wis',
    armorAndWeaponProficiencies: '轻甲、中甲、盾牌；简易武器、军用武器',
    startingAc: 15,
    defaultResources: [],
    defaultAttacks: [
      {
        name: '长弓',
        attackType: 'ranged',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
    ],
    recommendedSkills: ['perception', 'stealth', 'survival'],
  },
  {
    id: 'rogue',
    name: '游荡者',
    hitDie: 8,
    primaryAbility: 'dex',
    savingThrows: ['dex', 'int'],
    spellcastingAbility: null,
    armorAndWeaponProficiencies: '轻甲；简易武器、手弩、长剑、细剑、短剑；盗贼工具',
    startingAc: 14,
    defaultResources: [],
    defaultAttacks: [
      {
        name: '短剑',
        attackType: 'melee',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d6',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
      {
        name: '偷袭附加',
        attackType: 'melee',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d6',
        addAbilityToDamage: false,
        damageType: '穿刺',
      },
    ],
    recommendedSkills: ['stealth', 'sleightOfHand', 'perception', 'investigation'],
  },
  {
    id: 'sorcerer',
    name: '术士',
    hitDie: 6,
    primaryAbility: 'cha',
    savingThrows: ['con', 'cha'],
    spellcastingAbility: 'cha',
    armorAndWeaponProficiencies: '匕首、飞镖、投石索、法杖、轻弩',
    startingAc: 12,
    level1SpellSlots: { 1: 2 },
    defaultResources: [{ name: '术法点', current: 2, max: 2, resetOn: 'long' }],
    defaultAttacks: [
      {
        name: '火焰箭',
        attackType: 'spell',
        ability: 'spell',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d10',
        addAbilityToDamage: false,
        damageType: '火焰',
      },
    ],
    recommendedSkills: ['arcana', 'persuasion'],
  },
  {
    id: 'warlock',
    name: '邪术师',
    hitDie: 8,
    primaryAbility: 'cha',
    savingThrows: ['wis', 'cha'],
    spellcastingAbility: 'cha',
    armorAndWeaponProficiencies: '轻甲；简易武器',
    startingAc: 13,
    isPactCaster: true,
    defaultResources: [],
    defaultAttacks: [
      {
        name: '魔能爆',
        attackType: 'spell',
        ability: 'spell',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d10',
        addAbilityToDamage: false,
        damageType: '力场',
      },
    ],
    recommendedSkills: ['arcana', 'deception'],
  },
  {
    id: 'wizard',
    name: '法师',
    hitDie: 6,
    primaryAbility: 'int',
    savingThrows: ['int', 'wis'],
    spellcastingAbility: 'int',
    armorAndWeaponProficiencies: '匕首、飞镖、投石索、法杖、轻弩',
    startingAc: 12,
    level1SpellSlots: { 1: 2 },
    defaultResources: [{ name: '奥术回想', current: 1, max: 1, resetOn: 'short' }],
    defaultAttacks: [
      {
        name: '火焰箭',
        attackType: 'spell',
        ability: 'spell',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d10',
        addAbilityToDamage: false,
        damageType: '火焰',
      },
    ],
    recommendedSkills: ['arcana', 'investigation'],
  },
];

export function calcAbilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function calcProficiencyBonus(level: number): number {
  const clamped = Math.max(1, Math.min(20, Math.floor(level || 1)));
  return Math.ceil(clamped / 4) + 1;
}

export function calcHitDieAverage(hitDie: HitDieSize): number {
  return hitDie / 2 + 1;
}

export function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function calcPointBuySpent(abilities: Record<AbilityKey, number>): number {
  return Object.values(abilities).reduce((acc, score) => {
    const cost = POINT_BUY_COSTS[score];
    return acc + (cost !== undefined ? cost : 0);
  }, 0);
}

export function createEmptySpellSlots(): CharacterSheet['spellSlots'] {
  return {
    1: { max: 0, used: 0 },
    2: { max: 0, used: 0 },
    3: { max: 0, used: 0 },
    4: { max: 0, used: 0 },
    5: { max: 0, used: 0 },
    6: { max: 0, used: 0 },
    7: { max: 0, used: 0 },
    8: { max: 0, used: 0 },
    9: { max: 0, used: 0 },
  };
}

export function createEmptySkills(): CharacterSheet['skills'] {
  return {
    acrobatics: 0,
    animalHandling: 0,
    arcana: 0,
    athletics: 0,
    deception: 0,
    history: 0,
    insight: 0,
    intimidation: 0,
    investigation: 0,
    medicine: 0,
    nature: 0,
    perception: 0,
    performance: 0,
    persuasion: 0,
    religion: 0,
    sleightOfHand: 0,
    stealth: 0,
    survival: 0,
  };
}

export function createDefaultCharacter(name = '无名冒险者'): CharacterSheet {
  const abilities = { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 };
  const conMod = calcAbilityMod(abilities.con);
  const maxHp = 10 + conMod;
  return {
    id: `char-${Date.now()}`,
    name,
    race: '人类',
    className: '战士',
    level: 1,
    background: '士兵',
    alignment: '守序善良',
    hitDie: 10,
    hitDice: { current: 1, max: 1 },
    hp: { current: maxHp, max: maxHp, temp: 0 },
    ac: 16,
    speed: 30,
    initBonusOverride: null,
    proficiencyBonusOverride: null,
    spellcastingAbility: null,
    abilities,
    savingThrows: { str: 1, dex: 0, con: 1, int: 0, wis: 0, cha: 0 },
    skills: {
      ...createEmptySkills(),
      athletics: 1,
      perception: 1,
    },
    spellSlots: createEmptySpellSlots(),
    pactSlots: { level: 1, max: 0, used: 0 },
    resources: [{ id: 'res-second-wind', name: '回气 (1d10+等级)', current: 1, max: 1, resetOn: 'short' }],
    attacks: [
      {
        id: 'atk-longsword',
        name: '长剑',
        attackType: 'melee',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '挥砍',
      },
      {
        id: 'atk-crossbow',
        name: '轻弩',
        attackType: 'ranged',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
    ],
    currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    deathSaves: { successes: 0, failures: 0, stable: false },
    inspiration: false,
    concentrating: false,
    concentrationSpell: '',
    proficienciesText: '所有护甲、盾牌；简易武器、军用武器；通用语',
    equipment: '链甲、长剑、盾牌、探索者套组、火把 x5、口粮 x5',
    featuresAndNotes: '战斗风格：防御（着甲时 AC +1）\n回气：附赠动作恢复 1d10 + 战士等级 HP（短休恢复）',
    updatedAt: Date.now(),
  };
}
