import type {
  AbilityKey,
  CharacterAttack,
  CharacterSheet,
  ClassResource,
  HitDieSize,
  SkillKey,
  SpellLevel,
} from '../types/character.js';
import type { ConditionTag, CustomBuff, HealthTier } from '../types/combat.js';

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
  '耳聋',
  '麻痹',
  '石化',
  '失能',
  '昏迷',
  '力竭',
  '回避',
  '狂暴',
  '被擒抱',
  '妖火',
  '祝福',
  '灾祸',
  '曳光',
  '受惊',
  '沉默',
];

export const INCAPACITATING_CONDITIONS: ConditionTag[] = ['昏迷', '麻痹', '眩晕', '石化', '失能'];

/** DMG p.200 Spell Scroll fixed Save DC & Spell Attack Bonus table by spell level (0..9) */
export const DMG_SPELL_SCROLL_STATS: Record<number, { saveDc: number; attackBonus: number; rarity: string }> = {
  0: { saveDc: 13, attackBonus: 5, rarity: '普通' },
  1: { saveDc: 13, attackBonus: 5, rarity: '普通' },
  2: { saveDc: 13, attackBonus: 5, rarity: '非普通' },
  3: { saveDc: 15, attackBonus: 7, rarity: '非普通' },
  4: { saveDc: 15, attackBonus: 7, rarity: '珍稀' },
  5: { saveDc: 17, attackBonus: 9, rarity: '珍稀' },
  6: { saveDc: 17, attackBonus: 9, rarity: '极珍稀' },
  7: { saveDc: 18, attackBonus: 10, rarity: '极珍稀' },
  8: { saveDc: 18, attackBonus: 10, rarity: '极珍稀' },
  9: { saveDc: 19, attackBonus: 11, rarity: '传说' },
};

/** 5e Ready-to-Use DM Buff / Debuff Presets (can be customized freely before applying) */
export const DM_BUFF_PRESETS: Array<Omit<CustomBuff, 'id' | 'sourceName'>> = [
  {
    name: '祝福术 (Bless)',
    polarity: 'buff',
    attackBonusExpr: '+1d4',
    saveBonusExpr: '+1d4',
    durationMode: 'rounds',
    durationRounds: 10,
    note: '攻击检定与豁免检定自动叠加 +1d4（1 分钟 = 10 轮）',
  },
  {
    name: '信仰之盾 (Shield of Faith)',
    polarity: 'buff',
    acBonus: 2,
    durationMode: 'rounds',
    durationRounds: 100,
    note: '护甲等级 AC 临时 +2（10 分钟）',
  },
  {
    name: '护盾术 (Shield)',
    polarity: 'buff',
    acBonus: 5,
    durationMode: 'rounds',
    durationRounds: 1,
    note: 'AC 临时 +5，持续至下回合开始',
  },
  {
    name: '加速术 (Haste)',
    polarity: 'buff',
    acBonus: 2,
    saveAdvantage: 'advantage',
    durationMode: 'rounds',
    durationRounds: 10,
    note: 'AC +2、豁免优势、速度翻倍与额外动作（1 分钟 = 10 轮）',
  },
  {
    name: '神导术 (Guidance)',
    polarity: 'buff',
    checkBonusExpr: '+1d4',
    durationMode: 'rounds',
    durationRounds: 10,
    note: '属性与技能检定自动叠加 +1d4（1 分钟 = 10 轮）',
  },
  {
    name: '树皮术/石肤术抗性',
    polarity: 'buff',
    acBonus: 3,
    resistances: ['钝击', '穿刺', '挥砍'],
    durationMode: 'rounds',
    durationRounds: 10,
    note: 'AC +3 且获得钝击/穿刺/挥砍物理伤害抗性',
  },
  {
    name: '神圣鼓舞 (攻击优势)',
    polarity: 'buff',
    attackAdvantage: 'advantage',
    durationMode: 'rounds',
    durationRounds: 3,
    note: '所有攻击检定自动获得优势',
  },
  {
    name: '灾祸术 (Bane)',
    polarity: 'debuff',
    attackBonusExpr: '-1d4',
    saveBonusExpr: '-1d4',
    durationMode: 'rounds',
    durationRounds: 10,
    note: '攻击检定与豁免检定自动扣除 -1d4（1 分钟 = 10 轮）',
  },
  {
    name: '虚弱诅咒 (攻击劣势)',
    polarity: 'debuff',
    attackAdvantage: 'disadvantage',
    acBonus: -2,
    durationMode: 'rounds',
    durationRounds: 5,
    note: '攻击检定劣势且 AC -2',
  },
];

export interface ConditionRuleInfo {
  summary: string;
  breaksConcentration?: boolean;
  recoveryCheck?: {
    kind: 'save' | 'skill' | 'instant';
    ability?: AbilityKey;
    skill?: SkillKey;
    label: string;
    defaultDc?: number;
  };
}

export const CONDITION_RULES: Record<ConditionTag, ConditionRuleInfo> = {
  专注: {
    summary: '维持法术专注：受伤时须过体质豁免 DC = max(10, ⌊伤害/2⌋)；陷入失能（昏迷/麻痹/眩晕）时自动中断。',
    recoveryCheck: { kind: 'save', ability: 'con', label: '体质豁免维持专注', defaultDc: 10 },
  },
  倒地: {
    summary: '5尺内近战对你攻击优势，5尺外攻击劣势；你的攻击检定劣势；消耗一半移动速度即可起身。',
    recoveryCheck: { kind: 'instant', label: '消耗半速起身' },
  },
  中毒: {
    summary: '你的攻击检定与属性检定均处于劣势。',
    recoveryCheck: { kind: 'save', ability: 'con', label: '体质豁免摆脱中毒', defaultDc: 12 },
  },
  隐形: {
    summary: '无法被常规视觉看见；你的攻击检定优势，敌人对你的攻击检定劣势。',
    recoveryCheck: { kind: 'instant', label: '现身解除隐形' },
  },
  眩晕: {
    summary: '陷入失能无法执行动作或反应；力量与敏捷豁免自动失败；对你攻击优势。',
    breaksConcentration: true,
    recoveryCheck: { kind: 'save', ability: 'con', label: '体质豁免摆脱眩晕', defaultDc: 13 },
  },
  束缚: {
    summary: '移动速度降为 0；对你攻击优势，你的攻击与敏捷豁免劣势。',
    recoveryCheck: { kind: 'skill', skill: 'athletics', label: '运动检定挣脱束缚', defaultDc: 12 },
  },
  魅惑: {
    summary: '无法攻击施魅者或将其作为有害法术目标；施魅者对你进行社交检定具有优势。',
    recoveryCheck: { kind: 'save', ability: 'wis', label: '感知豁免摆脱魅惑', defaultDc: 13 },
  },
  恐慌: {
    summary: '恐惧源在视野内时，你的属性检定与攻击检定劣势，且无法主动靠近恐惧源。',
    recoveryCheck: { kind: 'save', ability: 'wis', label: '感知豁免摆脱恐慌', defaultDc: 13 },
  },
  失明: {
    summary: '依赖视觉的检定自动失败；你的攻击检定劣势，对你攻击优势。',
    recoveryCheck: { kind: 'save', ability: 'con', label: '体质豁免恢复视力', defaultDc: 12 },
  },
  耳聋: {
    summary: '无法听见任何声音，所有依赖听觉的属性检定自动失败。',
    recoveryCheck: { kind: 'save', ability: 'con', label: '体质豁免恢复听力', defaultDc: 12 },
  },
  麻痹: {
    summary: '失能无法移动或说话；力/敏豁免自动失败；对你攻击优势，5尺内命中必为重击！',
    breaksConcentration: true,
    recoveryCheck: { kind: 'save', ability: 'wis', label: '感知豁免摆脱麻痹', defaultDc: 13 },
  },
  石化: {
    summary: '化为无生命石像：失能且移速归 0、断专注；力/敏豁免自动失败；对你攻击优势；获得全类型伤害抗性并免疫毒素与疾病！',
    breaksConcentration: true,
    recoveryCheck: { kind: 'save', ability: 'con', label: '高等复原术或解除石化', defaultDc: 15 },
  },
  失能: {
    summary: '无法执行任何动作、附赠动作或反应，并自动中断法术专注。',
    breaksConcentration: true,
    recoveryCheck: { kind: 'instant', label: '恢复行动能力' },
  },
  昏迷: {
    summary: '失能且倒地、松开手持物；力/敏豁免自动失败；5尺内命中必为重击；自动中断专注。',
    breaksConcentration: true,
    recoveryCheck: { kind: 'instant', label: '恢复意识' },
  },
  力竭: {
    summary: '1级属性检定劣势，2级速度减半，3级攻击/豁免劣势，4级HP上限减半，5级移速为0，6级死亡。',
    recoveryCheck: { kind: 'instant', label: '长休恢复 1 级力竭' },
  },
  回避: {
    summary: '直到你下回合开始前，能看见你的攻击者对你攻击检定劣势，且你的敏捷豁免检定具有优势。',
    recoveryCheck: { kind: 'instant', label: '解除回避状态' },
  },
  狂暴: {
    summary: '钝击/穿刺/挥砍伤害抗性（半伤）；力量近战攻击伤害 +2/+3/+4；力量检定与力量豁免优势；期间无法施法或专注。',
    breaksConcentration: true,
    recoveryCheck: { kind: 'instant', label: '结束狂暴' },
  },
  被擒抱: {
    summary: '移动速度降为 0；消耗 1 动作通过运动或体操检定对抗擒抱者以挣脱。',
    recoveryCheck: { kind: 'skill', skill: 'athletics', label: '运动/体操挣脱擒抱', defaultDc: 12 },
  },
  妖火: {
    summary: '全身泛起魔法辉光：无法受益于【隐形】，所有能看见你的攻击者对你攻击检定自动具有优势！',
    recoveryCheck: { kind: 'instant', label: '施法者失专注时自动解除' },
  },
  祝福: {
    summary: '神圣加持：你的每次攻击检定与豁免检定自动叠加 +1d4！',
    recoveryCheck: { kind: 'instant', label: '施法者失专注时自动解除' },
  },
  灾祸: {
    summary: '厄运缠身：你的每次攻击检定与豁免检定自动减去 -1d4！',
    recoveryCheck: { kind: 'instant', label: '施法者失专注时自动解除' },
  },
  曳光: {
    summary: '曳光弹辉光标记：下一名盟友对你的攻击检定自动具有优势（攻击后自动消耗）。',
    recoveryCheck: { kind: 'instant', label: '被攻击后自动消耗' },
  },
  受惊: {
    summary: '突袭受惊（PHB p.189）：首轮第一回合无法移动或执行任何动作，且在首回合结束前无法使用反应。',
    recoveryCheck: { kind: 'instant', label: '首回合结束后自动解除' },
  },
  沉默: {
    summary: '身处魔法静默领域：无法发出声音（无法施放含言语成分 V 的法术），免疫雷鸣伤害并处于耳聋状态。',
    recoveryCheck: { kind: 'instant', label: '离开沉默区域自动解除' },
  },
};

export interface SrdBackgroundPreset {
  id: string;
  name: string;
  skills: SkillKey[];
  summary: string;
}

export const SRD_BACKGROUNDS: SrdBackgroundPreset[] = [
  { id: 'soldier', name: '士兵', skills: ['athletics', 'intimidation'], summary: '擅长运动与威吓，熟悉军衔与军旅补给。' },
  { id: 'acolyte', name: '侍僧', skills: ['insight', 'religion'], summary: '擅长洞悉与宗教，可在同信仰神殿获得庇护。' },
  { id: 'criminal', name: '罪犯', skills: ['deception', 'stealth'], summary: '擅长欺瞒与隐匿，拥有地下线人渠道。' },
  { id: 'sage', name: '学者', skills: ['arcana', 'history'], summary: '擅长奥秘与历史，知晓如何检索秘辛典籍。' },
  { id: 'folk-hero', name: '平民英雄', skills: ['animalHandling', 'survival'], summary: '擅长驯兽与求生，深受乡野百姓爱戴。' },
  { id: 'noble', name: '贵族', skills: ['history', 'persuasion'], summary: '擅长历史与游说，享有上流社会特权。' },
  { id: 'outlander', name: '化外之民', skills: ['athletics', 'survival'], summary: '擅长运动与求生，在荒野中不易迷路且能觅食。' },
  { id: 'charlatan', name: '骗子', skills: ['deception', 'sleightOfHand'], summary: '擅长欺瞒与巧手，精于伪造身份与文书。' },
  { id: 'entertainer', name: '艺人', skills: ['acrobatics', 'performance'], summary: '擅长体操与表演，可凭演出换取免费食宿。' },
  { id: 'guild-artisan', name: '公会工匠', skills: ['insight', 'persuasion'], summary: '擅长洞悉与游说，背靠行会人脉与商路。' },
  { id: 'hermit', name: '隐士', skills: ['medicine', 'religion'], summary: '擅长医药与宗教，隐居期间曾领悟独特秘密。' },
  { id: 'sailor', name: '水手', skills: ['athletics', 'perception'], summary: '擅长运动与察觉，能凭旧交情搭乘船只。' },
  { id: 'urchin', name: '流浪儿', skills: ['sleightOfHand', 'stealth'], summary: '擅长巧手与隐匿，熟悉城市暗巷捷径。' },
];

export const SRD_ALIGNMENTS: string[] = [
  '守序善良',
  '中立善良',
  '混乱善良',
  '守序中立',
  '绝对中立',
  '混乱中立',
  '守序邪恶',
  '中立邪恶',
  '混乱邪恶',
];

export const SRD_ATTACK_PRESETS: Array<Omit<CharacterAttack, 'id'>> = [
  { name: '长剑', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', versatileDamageExpr: '1d10', weaponProperties: ['versatile'], addAbilityToDamage: true, damageType: '挥砍', rangeFt: 5 },
  { name: '巨剑', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '2d6', weaponProperties: ['two-handed', 'heavy'], addAbilityToDamage: true, damageType: '挥砍', rangeFt: 5 },
  { name: '巨斧', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '1d12', weaponProperties: ['two-handed', 'heavy'], addAbilityToDamage: true, damageType: '挥砍', rangeFt: 5 },
  { name: '戟 / 长柄刀 (触及)', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '1d10', weaponProperties: ['two-handed', 'heavy', 'reach'], addAbilityToDamage: true, damageType: '挥砍', rangeFt: 10 },
  { name: '细剑 (灵巧)', attackType: 'melee', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', weaponProperties: ['finesse'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 5 },
  { name: '短剑 (灵巧)', attackType: 'melee', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d6', weaponProperties: ['finesse', 'light'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 5 },
  { name: '匕首 (灵巧/投掷)', attackType: 'melee', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d4', weaponProperties: ['finesse', 'light', 'thrown'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 20, longRangeFt: 60 },
  { name: '硬头锤', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '1d6', weaponProperties: [], addAbilityToDamage: true, damageType: '钝击', rangeFt: 5 },
  { name: '战锤', attackType: 'melee', ability: 'str', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', versatileDamageExpr: '1d10', weaponProperties: ['versatile'], addAbilityToDamage: true, damageType: '钝击', rangeFt: 5 },
  { name: '长弓', attackType: 'ranged', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', weaponProperties: ['two-handed', 'heavy', 'ammunition'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 150, longRangeFt: 600 },
  { name: '短弓', attackType: 'ranged', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d6', weaponProperties: ['two-handed', 'ammunition'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 80, longRangeFt: 320 },
  { name: '轻弩', attackType: 'ranged', ability: 'dex', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', weaponProperties: ['two-handed', 'ammunition', 'loading'], addAbilityToDamage: true, damageType: '穿刺', rangeFt: 80, longRangeFt: 320 },
  { name: '火焰箭 (戏法)', attackType: 'spell', ability: 'spell', proficient: true, extraAtkBonus: 0, damageExpr: '1d10', addAbilityToDamage: false, damageType: '火焰', rangeFt: 120 },
  { name: '魔能爆 (戏法)', attackType: 'spell', ability: 'spell', proficient: true, extraAtkBonus: 0, damageExpr: '1d10', addAbilityToDamage: false, damageType: '力场', rangeFt: 120 },
  { name: '冷冻射线 (戏法)', attackType: 'spell', ability: 'spell', proficient: true, extraAtkBonus: 0, damageExpr: '1d8', addAbilityToDamage: false, damageType: '寒冷', rangeFt: 60 },
  { name: '曳光弹 (1环)', attackType: 'spell', ability: 'spell', proficient: true, extraAtkBonus: 0, damageExpr: '4d6', addAbilityToDamage: false, damageType: '光耀', rangeFt: 120 },
  { name: '灼热射线 (2环)', attackType: 'spell', ability: 'spell', proficient: true, extraAtkBonus: 0, damageExpr: '2d6', addAbilityToDamage: false, damageType: '火焰', rangeFt: 120 },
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

export interface SrdSubracePreset {
  id: string;
  raceId: string;
  name: string;
  abilityBonuses: Partial<Record<AbilityKey, number>>;
  speedOverride?: number;
  hpPerLevelAdd?: number;
  chooseTwoAbilities?: boolean;
  bonusSkillCount?: number;
  bonusLv1Feat?: boolean;
  bonusWizardCantrip?: boolean;
  bonusSpellIds?: string[];
  armorProficiencies?: string;
  resistances?: string[];
  summary: string;
}

export const SRD_SUBRACES: Record<string, SrdSubracePreset[]> = {
  human: [
    {
      id: 'human-standard',
      raceId: 'human',
      name: '标准人类',
      abilityBonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
      summary: '全六维属性 +1，全面均衡。',
    },
    {
      id: 'human-variant',
      raceId: 'human',
      name: '变体人类',
      abilityBonuses: {},
      chooseTwoAbilities: true,
      bonusSkillCount: 1,
      bonusLv1Feat: true,
      summary: '任选两项不同属性 +1、任选 1 项技能熟练，并在 1 级直接获得 1 项专长！',
    },
  ],
  elf: [
    {
      id: 'elf-high',
      raceId: 'elf',
      name: '高精灵',
      abilityBonuses: { dex: 2, int: 1 },
      bonusWizardCantrip: true,
      summary: '敏捷 +2、智力 +1；精灵武器训练；1 级额外习得 1 道法师戏法。',
    },
    {
      id: 'elf-wood',
      raceId: 'elf',
      name: '木精灵',
      abilityBonuses: { dex: 2, wis: 1 },
      speedOverride: 35,
      summary: '敏捷 +2、感知 +1；健步如飞（基础移速 35 尺）；野外轻度遮蔽即可躲藏。',
    },
    {
      id: 'elf-drow',
      raceId: 'elf',
      name: '卓尔精灵',
      abilityBonuses: { dex: 2, cha: 1 },
      bonusSpellIds: ['sp-faerie-fire', 'sp-darkness'],
      summary: '敏捷 +2、魅力 +1；高等黑暗视觉 120 尺；卓尔天生施法（妖火/黑暗术）。',
    },
  ],
  dwarf: [
    {
      id: 'dwarf-mountain',
      raceId: 'dwarf',
      name: '山地矮人',
      abilityBonuses: { con: 2, str: 2 },
      armorProficiencies: '轻甲、中甲',
      summary: '体质 +2、力量 +2；自动获得轻甲与中甲熟练。',
    },
    {
      id: 'dwarf-hill',
      raceId: 'dwarf',
      name: '丘陵矮人',
      abilityBonuses: { con: 2, wis: 1 },
      hpPerLevelAdd: 1,
      summary: '体质 +2、感知 +1；矮人坚韧（每级最大 HP 额外 +1）。',
    },
  ],
  halfling: [
    {
      id: 'halfling-lightfoot',
      raceId: 'halfling',
      name: '轻足半身人',
      abilityBonuses: { dex: 2, cha: 1 },
      summary: '敏捷 +2、魅力 +1；天生隐秘（可躲在比自己大的生物身后躲藏）。',
    },
    {
      id: 'halfling-stout',
      raceId: 'halfling',
      name: '敦实半身人',
      abilityBonuses: { dex: 2, con: 1 },
      resistances: ['毒素'],
      summary: '敏捷 +2、体质 +1；敦实体魄（毒素伤害抗性与对抗毒素豁免优势）。',
    },
  ],
  gnome: [
    {
      id: 'gnome-rock',
      raceId: 'gnome',
      name: '岩侏儒',
      abilityBonuses: { int: 2, con: 1 },
      summary: '智力 +2、体质 +1；工匠学识与发条巧手。',
    },
    {
      id: 'gnome-forest',
      raceId: 'gnome',
      name: '森林侏儒',
      abilityBonuses: { int: 2, dex: 1 },
      bonusSpellIds: ['sp-minor-illusion'],
      summary: '智力 +2、敏捷 +1；天生习得【次级幻象】戏法，可与小型野兽交流。',
    },
  ],
};

export interface DragonbornAncestryPreset {
  id: string;
  label: string;
  damageType: string;
  saveAbility: 'dex' | 'con';
  shape: string;
}

export const DRAGONBORN_ANCESTRIES: DragonbornAncestryPreset[] = [
  { id: 'fire', label: '红龙 / 金龙 / 黄铜龙（火焰 · 敏豁）', damageType: '火焰', saveAbility: 'dex', shape: '15 尺锥状' },
  { id: 'cold', label: '白龙 / 银龙（寒冷 · 体豁）', damageType: '寒冷', saveAbility: 'con', shape: '15 尺锥状' },
  { id: 'lightning', label: '蓝龙 / 青铜龙（闪电 · 敏豁）', damageType: '闪电', saveAbility: 'dex', shape: '30×5 尺线状' },
  { id: 'acid', label: '黑龙 / 赤铜龙（强酸 · 敏豁）', damageType: '强酸', saveAbility: 'dex', shape: '30×5 尺线状' },
  { id: 'poison', label: '绿龙（毒素 · 体豁）', damageType: '毒素', saveAbility: 'con', shape: '15 尺锥状' },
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
    defaultResources: [
      {
        name: '狂暴',
        current: 2,
        max: 2,
        resetOn: 'long',
        actionCost: 'bonus',
        effectKind: 'rage',
        description: '附赠动作进入狂暴：物理抗性，近战力量伤害 +2',
      },
    ],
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
    defaultResources: [
      {
        name: '诗人激励 (d6)',
        current: 3,
        max: 3,
        resetOn: 'long',
        actionCost: 'bonus',
        effectKind: 'bardicInspiration',
        description: '附赠动作赋予 60 尺内盟友一枚激励骰（1-4级 d6 / 5级 d8 / 10级 d10 / 15级 d12）',
      },
    ],
    defaultAttacks: [
      {
        name: '细剑',
        attackType: 'melee',
        actionCost: 'action',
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
    // PHB 5e: Channel Divinity unlocks at Lv.2, NOT Lv.1!
    defaultResources: [],
    defaultAttacks: [
      {
        name: '硬头锤',
        attackType: 'melee',
        actionCost: 'action',
        ability: 'str',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d6',
        addAbilityToDamage: true,
        damageType: '钝击',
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
    // PHB 5e: Wild Shape unlocks at Lv.2, NOT Lv.1!
    defaultResources: [],
    defaultAttacks: [
      {
        name: '燃火术',
        attackType: 'spell',
        actionCost: 'action',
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
    // PHB 5e: Lv.1 Fighter ONLY has Second Wind! Action Surge unlocks at Lv.2!
    defaultResources: [
      {
        name: '回气 (1d10+等级)',
        current: 1,
        max: 1,
        resetOn: 'short',
        actionCost: 'bonus',
        effectKind: 'secondWind',
        description: '附赠动作恢复 1d10 + 战士等级 HP（短休恢复）',
      },
    ],
    defaultAttacks: [
      {
        name: '长剑',
        attackType: 'melee',
        actionCost: 'action',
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
        actionCost: 'action',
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
    // PHB 5e: Ki points unlock at Lv.2, NOT Lv.1!
    defaultResources: [],
    defaultAttacks: [
      {
        name: '徒手打击',
        attackType: 'melee',
        actionCost: 'action',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d4',
        addAbilityToDamage: true,
        damageType: '钝击',
      },
      {
        name: '武艺附赠徒手打击',
        attackType: 'melee',
        actionCost: 'bonus',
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
    defaultResources: [
      {
        name: '圣疗池 (5×等级)',
        current: 5,
        max: 5,
        resetOn: 'long',
        actionCost: 'action',
        effectKind: 'layOnHands',
        description: '动作触及生物消耗点数治疗等额 HP（每次点击默认消耗 5 点或剩余全部）',
      },
    ],
    defaultAttacks: [
      {
        name: '长剑',
        attackType: 'melee',
        actionCost: 'action',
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
        actionCost: 'action',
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
        actionCost: 'action',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d6',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
      {
        name: '偷袭附加伤害',
        attackType: 'melee',
        actionCost: 'free',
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
    // PHB 5e: Sorcery Points (Font of Magic) unlock at Lv.2, NOT Lv.1!
    defaultResources: [],
    defaultAttacks: [
      {
        name: '火焰箭',
        attackType: 'spell',
        actionCost: 'action',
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
        actionCost: 'action',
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
    defaultResources: [
      {
        name: '奥术回想',
        current: 1,
        max: 1,
        resetOn: 'long',
        actionCost: 'free',
        effectKind: 'arcaneRecovery',
        description: '每日一次短休时恢复总环阶 ≤ ⌈法师等级/2⌉ 的已消耗法术位',
      },
    ],
    defaultAttacks: [
      {
        name: '火焰箭',
        attackType: 'spell',
        actionCost: 'action',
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
    resources: [
      {
        id: 'res-second-wind',
        name: '回气 (1d10+等级)',
        current: 1,
        max: 1,
        resetOn: 'short',
        actionCost: 'bonus',
        effectKind: 'secondWind',
        description: '附赠动作恢复 1d10 + 战士等级 HP',
      },
    ],
    attacks: [
      {
        id: 'atk-longsword',
        name: '长剑',
        attackType: 'melee',
        actionCost: 'action',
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
        actionCost: 'action',
        ability: 'dex',
        proficient: true,
        extraAtkBonus: 0,
        damageExpr: '1d8',
        addAbilityToDamage: true,
        damageType: '穿刺',
      },
    ],
    knownSpells: [],
    featureActions: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    deathSaves: { successes: 0, failures: 0, stable: false },
    inspiration: false,
    concentrating: false,
    concentrationSpell: '',
    conditions: [],
    proficienciesText: '所有护甲、盾牌；简易武器、军用武器；通用语',
    equipment: '链甲、长剑、盾牌、探索者套组、火把 x5、口粮 x5',
    featuresAndNotes: '战斗风格：防御（着甲时 AC +1）\n回气：附赠动作恢复 1d10 + 战士等级 HP（短休恢复）',
    updatedAt: Date.now(),
  };
}
