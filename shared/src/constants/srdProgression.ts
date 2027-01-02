import type {
  AbilityKey,
  CharacterSheet,
  CharacterSpell,
  ClassResource,
  SkillKey,
  SpellLevel,
} from '../types/character.js';

export interface ClassSkillRule {
  chooseCount: number;
  allowedSkills: SkillKey[];
}

export const CLASS_SKILL_RULES: Record<string, ClassSkillRule> = {
  barbarian: {
    chooseCount: 2,
    allowedSkills: ['animalHandling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'],
  },
  bard: {
    chooseCount: 3,
    allowedSkills: [
      'acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history',
      'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
      'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival',
    ],
  },
  cleric: {
    chooseCount: 2,
    allowedSkills: ['history', 'insight', 'medicine', 'persuasion', 'religion'],
  },
  druid: {
    chooseCount: 2,
    allowedSkills: ['arcana', 'animalHandling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'],
  },
  fighter: {
    chooseCount: 2,
    allowedSkills: ['acrobatics', 'animalHandling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'],
  },
  monk: {
    chooseCount: 2,
    allowedSkills: ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth'],
  },
  paladin: {
    chooseCount: 2,
    allowedSkills: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'],
  },
  ranger: {
    chooseCount: 3,
    allowedSkills: ['animalHandling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'],
  },
  rogue: {
    chooseCount: 4,
    allowedSkills: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleightOfHand', 'stealth'],
  },
  sorcerer: {
    chooseCount: 2,
    allowedSkills: ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion'],
  },
  warlock: {
    chooseCount: 2,
    allowedSkills: ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion'],
  },
  wizard: {
    chooseCount: 2,
    allowedSkills: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'],
  },
};

export interface SrdOptionPreset {
  id: string;
  name: string;
  summary: string;
  acBonus?: number;
  /** Optional minimum class level prerequisite (e.g. Warlock Eldritch Invocations) */
  minLevel?: number;
  /** Optional Pact Boon prerequisite id (e.g. 'pact-blade' | 'pact-tome' | 'pact-chain') */
  requiredPactBoon?: string;
}

export const FIGHTING_STYLES: SrdOptionPreset[] = [
  { id: 'defense', name: '防御（Defense）', summary: '着甲时护甲等级 AC 永久 +1。', acBonus: 1 },
  { id: 'archery', name: '箭术（Archery）', summary: '远程武器攻击检定获得 +2 加值。' },
  { id: 'dueling', name: '对决（Dueling）', summary: '单手持近战武器且副手不持武器时，伤害掷骰 +2。' },
  { id: 'gwf', name: '巨武器战斗（Great Weapon Fighting）', summary: '双手近战武器伤害骰掷出 1 或 2 时可重掷一次。' },
  { id: 'protection', name: '护卫（Protection）', summary: '持盾时可用反应令攻击 5 尺内盟友的敌人攻击劣势。' },
  { id: 'twf', name: '双武器战斗（Two-Weapon Fighting）', summary: '双持副手附赠攻击的伤害可加上属性调整值。' },
];

export const CLASS_FIGHTING_STYLES: Record<string, string[]> = {
  fighter: ['defense', 'archery', 'dueling', 'gwf', 'protection', 'twf'],
  paladin: ['defense', 'dueling', 'gwf', 'protection'],
  ranger: ['archery', 'defense', 'dueling', 'twf'],
};

export const ELDRITCH_INVOCATIONS: SrdOptionPreset[] = [
  { id: 'agonizing-blast', name: '苦痛魔爆（Agonizing Blast）', summary: '每束魔能爆命中时额外加上你的魅力调整值伤害！' },
  { id: 'devils-sight', name: '魔鬼视界（Devil\'s Sight）', summary: '120 尺黑暗视觉，且能看穿魔法黑暗与普通黑暗！' },
  { id: 'armor-of-shadows', name: '阴影护甲（Armor of Shadows）', summary: '随意对自己施放「法师护甲」，无需消耗法术位或材料。' },
  { id: 'repelling-blast', name: '斥力魔爆（Repelling Blast）', summary: '每束魔能爆命中生物时，可将其沿直线推离 10 尺。' },
  { id: 'mask-of-many-faces', name: '千面之貌（Mask of Many Faces）', summary: '随意施放「易容术」，不消耗法术位。' },
  { id: 'eldritch-spear', name: '魔能之矛（Eldritch Spear）', summary: '魔能爆射程大幅延长至 300 尺。' },
  { id: 'beguiling-influence', name: '诡诈影响（Beguiling Influence）', summary: '获得欺瞒与游说两项技能熟练。' },
  { id: 'fiendish-vigor', name: '邪魔活力（Fiendish Vigor）', summary: '随意以 1 环施放「虚假生命」获取临时生命值。' },
  { id: 'book-of-ancient-secrets', name: '远古秘典（Book of Ancient Secrets）', summary: '需契约之书：习得 2 道 1 环仪式法术，并可将发现的仪式法术抄入契约之书。', minLevel: 3, requiredPactBoon: 'pact-tome' },
  { id: 'thirsting-blade', name: '嗜血魔刃（Thirsting Blade）', summary: '需 5 级与契约之刃：使用契约武器执行攻击动作时可发动两次攻击。', minLevel: 5, requiredPactBoon: 'pact-blade' },
  { id: 'one-with-shadows', name: '影暗合一（One with Shadows）', summary: '需 5 级：在微光或黑暗中可以动作进入隐形直至移动或采取动作。', minLevel: 5 },
];

export const WARLOCK_PACT_BOONS: SrdOptionPreset[] = [
  { id: 'pact-chain', name: '契约之链（Pact of the Chain）', summary: '习得寻获魔宠，可召唤小魔鬼/伪龙/夸塞魔/林精作为强化魔宠。' },
  { id: 'pact-blade', name: '契约之刃（Pact of the Blade）', summary: '以动作在空手中凝聚一把契约近战魔法武器并自动获得熟练。' },
  { id: 'pact-tome', name: '契约之书（Pact of the Tome）', summary: '获赠阴影之书，额外习得任意职业的 3 道戏法。' },
];

export const SORCERER_METAMAGIC: SrdOptionPreset[] = [
  { id: 'quickened', name: '瞬发法术（Quickened Spell · 2点）', summary: '将 1 个动作施法的法术改为 1 个附赠动作施放！' },
  { id: 'twinned', name: '孪生法术（Twinned Spell · 环阶点）', summary: '令单体目标法术同时作用于射程内的第二个目标！' },
  { id: 'subtle', name: '精妙法术（Subtle Spell · 1点）', summary: '施法无需言语或姿势成分（免疫沉默术与常规法术反制）。' },
  { id: 'empowered', name: '强效法术（Empowered Spell · 1点）', summary: '重掷至多等于魅力调整值数量的法术伤害骰。' },
  { id: 'careful', name: '谨慎法术（Careful Spell · 1点）', summary: '范围法术令指定盟友自动通过豁免检定。' },
  { id: 'distant', name: '远距法术（Distant Spell · 1点）', summary: '法术射程翻倍（触及改为 30 尺）。' },
];

export const RANGER_FAVORED_ENEMIES: SrdOptionPreset[] = [
  { id: 'fe-beasts', name: '野兽（Beasts）', summary: '追踪野兽的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-undead', name: '不死生物（Undead）', summary: '追踪不死生物的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-fiends', name: '邪魔（Fiends）', summary: '追踪邪魔的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-dragons', name: '龙类（Dragons）', summary: '追踪龙类的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-monstrosities', name: '怪兽（Monstrosities）', summary: '追踪怪兽的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-aberrations', name: '异怪（Aberrations）', summary: '追踪异怪的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-fey', name: '精类（Fey）', summary: '追踪精类的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-giants', name: '巨人（Giants）', summary: '追踪巨人的求生检定与回忆相关知识检定具有优势。' },
  { id: 'fe-humanoids', name: '类人生物（两支种族）', summary: '选定两支类人种族（如地精与兽人），追踪与知识检定具有优势。' },
];

export const RANGER_FAVORED_TERRAINS: SrdOptionPreset[] = [
  { id: 'ft-forest', name: '森林（Forest）', summary: '在森林地形的智力/感知检定熟练加值翻倍，行军不受非魔法困难地形减速。' },
  { id: 'ft-mountain', name: '山地（Mountain）', summary: '在山地地形的智力/感知检定熟练加值翻倍，行军不易迷路且觅食产量翻倍。' },
  { id: 'ft-underdark', name: '幽暗地域（Underdark）', summary: '在幽暗地域的智力/感知检定熟练加值翻倍，敏锐应对地底潜伏危险。' },
  { id: 'ft-grassland', name: '草原（Grassland）', summary: '在草原地形的智力/感知检定熟练加值翻倍，追踪时可获悉精确数量与体型。' },
  { id: 'ft-swamp', name: '沼泽（Swamp）', summary: '在沼泽地形的智力/感知检定熟练加值翻倍，行军不受泥沼困难地形减速。' },
  { id: 'ft-arctic', name: '极地（Arctic）', summary: '在极地地形的智力/感知检定熟练加值翻倍，严寒环境中擅长追踪与觅食。' },
  { id: 'ft-desert', name: '沙漠（Desert）', summary: '在沙漠地形的智力/感知检定熟练加值翻倍，擅长在荒漠辨向与寻找水源。' },
  { id: 'ft-coast', name: '海岸（Coast）', summary: '在海岸地形的智力/感知检定熟练加值翻倍，熟悉潮汐、礁石与沿岸追踪。' },
];

export interface SrdSpellPreset extends CharacterSpell {
  classes: string[];
}

export const SRD_SPELLS: SrdSpellPreset[] = [
  // 0 环戏法
  { id: 'sp-fire-bolt', name: '火焰箭', level: 0, actionCost: 'action', attackType: 'spell', damageExpr: '1d10', damageType: '火焰', range: '120 尺', targetSpec: { mode: 'single' }, classes: ['wizard', 'sorcerer'], summary: '远程法术攻击，命中造成 1d10 火焰伤害（5/11/17级升 2d10/3d10/4d10）。' },
  { id: 'sp-eldritch-blast', name: '魔能爆', level: 0, actionCost: 'action', attackType: 'spell', damageExpr: '1d10', damageType: '力场', range: '120 尺', targetSpec: { mode: 'single', strikeCount: 1 }, classes: ['warlock'], summary: '远程法术攻击，每束 1d10 力场伤害（5/11/17级射出 2/3/4 束，可分射不同目标）。' },
  { id: 'sp-ray-of-frost', name: '冷冻射线', level: 0, actionCost: 'action', attackType: 'spell', damageExpr: '1d8', damageType: '寒冷', range: '60 尺', targetSpec: { mode: 'single' }, classes: ['wizard', 'sorcerer'], summary: '远程法术攻击，造成 1d8 寒冷伤害并令目标移速降低 10 尺（随等级升骰）。' },
  { id: 'sp-chill-touch', name: '颤栗之触', level: 0, actionCost: 'action', attackType: 'spell', damageExpr: '1d8', damageType: '暗蚀', range: '120 尺', targetSpec: { mode: 'single' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '远程法术攻击 1d8 暗蚀伤害，目标下回合前无法恢复生命值（随等级升骰）。' },
  { id: 'sp-sacred-flame', name: '圣火术', level: 0, actionCost: 'action', attackType: 'save', saveAbility: 'dex', damageExpr: '1d8', damageType: '光耀', range: '60 尺', targetSpec: { mode: 'single' }, classes: ['cleric'], summary: '单体目标敏捷豁免失败受 1d8 光耀伤害，无视掩体（随等级升骰）。' },
  { id: 'sp-vicious-mockery', name: '恶意嘲讽', level: 0, actionCost: 'action', attackType: 'save', saveAbility: 'wis', damageExpr: '1d4', damageType: '心灵', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['bard'], summary: '单体目标感知豁免失败受 1d4 心灵伤害且下次攻击劣势（随等级升骰）。' },
  { id: 'sp-produce-flame', name: '燃火术', level: 0, actionCost: 'action', attackType: 'spell', damageExpr: '1d8', damageType: '火焰', range: '30 尺', targetSpec: { mode: 'single' }, classes: ['druid'], summary: '远程法术攻击造成 1d8 火焰伤害（随等级升骰）。' },
  { id: 'sp-guidance', name: '神导术', level: 0, actionCost: 'action', concentration: true, attackType: 'utility', isMarkBuff: true, range: '触及', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['cleric', 'druid'], summary: '专注 1 分钟，令 1 名盟友在一次属性检定中额外加上 1d4（增益法术，不会造成伤害）。' },
  { id: 'sp-minor-illusion', name: '次级幻象', level: 0, actionCost: 'action', attackType: 'utility', components: { s: true, m: '少量羊毛' }, range: '30 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '制造一段声音或 5 尺立方以内的静止幻象物体。' },
  { id: 'sp-light', name: '光亮术', level: 0, actionCost: 'action', attackType: 'utility', components: { v: true, m: '萤火虫或磷光苔藓' }, range: '触及', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer', 'cleric', 'bard'], summary: '触及物体绽放 20 尺明亮光照与额外 20 尺微光，持续 1 小时。' },
  { id: 'sp-thaumaturgy', name: '奇术', level: 0, actionCost: 'action', attackType: 'utility', components: { v: true }, range: '30 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['cleric'], summary: '显现微弱神迹：洪亮嗓音、火焰变色、无害震颤或瞬开关门窗。' },

  // 1 环法术
  { id: 'sp-magic-missile', name: '魔法飞弹', level: 1, actionCost: 'action', attackType: 'utility', damageExpr: '1d4+1', damageType: '力场', range: '120 尺', targetSpec: { mode: 'single', strikeCount: 3 }, classes: ['wizard', 'sorcerer'], summary: '必中！射出 3 发力场飞弹（每升1环+1发），每发 1d4+1 力场伤害，可分射不同目标！' },
  { id: 'sp-shield', name: '护盾术', level: 1, actionCost: 'reaction', attackType: 'utility', range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer'], summary: '反应施放：直到你下回合开始 AC 临时 +5，并免疫魔法飞弹。' },
  { id: 'sp-absorb-elements', name: '吸收元素', level: 1, actionCost: 'reaction', attackType: 'utility', range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'druid', 'ranger'], summary: '受到强酸/寒冷/火焰/闪电/雷鸣伤害时以反应施放：本次该元素伤害减半，且下回合首次近战命中额外附带 +1d6 该元素伤害。' },
  { id: 'sp-mage-armor', name: '法师护甲', level: 1, actionCost: 'action', attackType: 'utility', range: '触及', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer'], summary: '8 小时内未着甲基础 AC 变为 13 + 敏捷调整值。' },
  { id: 'sp-burning-hands', name: '燃烧之手', level: 1, actionCost: 'action', attackType: 'save', saveAbility: 'dex', saveHalfOnSuccess: true, damageExpr: '3d6', damageType: '火焰', range: '15 尺锥状', targetSpec: { mode: 'aoe', aoeShape: 'cone', aoeSizeFt: 15, aoeOrigin: 'self', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer'], summary: '15 尺锥状烈焰：敏捷豁免失败受 3d6 火焰伤害，成功减半。' },
  { id: 'sp-armor-of-agathys', name: '艾嘉西斯之铠', level: 1, actionCost: 'action', attackType: 'utility', range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['warlock'], summary: '获得 5 点临时 HP（每升一环 +5），存续期间近战击中你者受等额寒冷反伤！' },
  { id: 'sp-hellish-rebuke', name: '炼狱叱喝', level: 1, actionCost: 'reaction', attackType: 'save', saveAbility: 'dex', saveHalfOnSuccess: true, damageExpr: '2d10', damageType: '火焰', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['warlock'], summary: '受伤时以反应反击单体！目标敏捷豁免失败受 2d10 火焰伤害，成功减半。' },
  { id: 'sp-hex', name: '脆弱诅咒 (Hex)', level: 1, actionCost: 'bonus', concentration: true, attackType: 'utility', isMarkBuff: true, damageExpr: '1d6', damageType: '暗蚀', range: '90 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['warlock'], summary: '附赠动作专注标记 1 名敌人：之后你每次攻击命中该目标自动追加 1d6 暗蚀伤害！' },
  { id: 'sp-cure-wounds', name: '疗伤术', level: 1, actionCost: 'action', attackType: 'heal', damageExpr: '1d8', damageType: '治疗', range: '触及', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['cleric', 'bard', 'druid', 'paladin', 'ranger'], summary: '触及 1 名盟友：恢复 1d8 + 施法属性调整值点生命值。' },
  { id: 'sp-healing-word', name: '治愈真言', level: 1, actionCost: 'bonus', attackType: 'heal', damageExpr: '1d4', damageType: '治疗', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['cleric', 'bard', 'druid'], summary: '附赠动作远程急救 1 名盟友：恢复 1d4 + 施法属性调整值 HP。' },
  { id: 'sp-guiding-bolt', name: '曳光弹', level: 1, actionCost: 'action', attackType: 'spell', damageExpr: '4d6', damageType: '光耀', range: '120 尺', targetSpec: { mode: 'single' }, classes: ['cleric'], summary: '远程法术攻击 4d6 光耀伤害，命中自动赋予【曳光】使下一次对该目标攻击获优势！' },
  { id: 'sp-bless', name: '祝福术', level: 1, actionCost: 'action', concentration: true, attackType: 'utility', isMarkBuff: true, range: '30 尺', targetSpec: { mode: 'multi', maxTargets: 3, targetDisposition: 'ally' }, classes: ['cleric', 'paladin'], summary: '专注：30 尺内至多 3 名盟友（升环 +1）获得【祝福】，攻击与豁免检定自动 +1d4！' },
  { id: 'sp-bane', name: '灾祸术', level: 1, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'cha', applyConditionOnFail: '灾祸', range: '30 尺', targetSpec: { mode: 'multi', maxTargets: 3, targetDisposition: 'enemy' }, classes: ['cleric', 'bard'], summary: '专注：30 尺内至多 3 名敌人（升环 +1）魅力豁免失败陷入【灾祸】，攻击与豁免自动 -1d4！' },
  { id: 'sp-faerie-fire', name: '妖火', level: 1, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'dex', applyConditionOnFail: '妖火', range: '60 尺', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['bard', 'druid'], summary: '专注：60 尺内 20 尺立方敏捷豁免失败者获得【妖火】发光破隐，对其攻击全员自动优势！' },
  { id: 'sp-hunters-mark', name: '猎人印记', level: 1, actionCost: 'bonus', concentration: true, attackType: 'utility', isMarkBuff: true, damageExpr: '1d6', damageType: '额外伤害', range: '90 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['ranger'], summary: '附赠动作专注标记 1 名敌对猎物：之后每次武器命中该猎物自动追加 1d6 伤害！' },
  { id: 'sp-thunderwave', name: '雷鸣波', level: 1, actionCost: 'action', attackType: 'save', saveAbility: 'con', saveHalfOnSuccess: true, damageExpr: '2d8', damageType: '雷鸣', range: '15 尺立方', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 15, aoeOrigin: 'self', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'bard', 'druid'], summary: '自身起 15 尺立方：体质豁免失败受 2d8 雷鸣伤害并推离 10 尺，成功减半。' },
  { id: 'sp-sleep', name: '睡眠术', level: 1, actionCost: 'action', attackType: 'utility', damageExpr: '5d8', damageType: '催眠生命池', range: '90 尺（半径 20 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'bard'], summary: '掷 5d8（每升1环 +2d8）生命值池，按当前 HP 从低到高依次令目标陷入【昏迷】（精灵/半精灵与不死生物免疫，受伤即醒）。' },
  { id: 'sp-shield-of-faith', name: '信仰护盾', level: 1, actionCost: 'bonus', concentration: true, attackType: 'utility', components: { v: true, s: true, m: '一小段写有圣文的羊皮纸' }, range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['cleric', 'paladin'], summary: '附赠动作专注：令 60 尺内 1 名盟友在持续期间 AC +2！' },
  { id: 'sp-feather-fall', name: '羽落术', level: 1, actionCost: 'reaction', attackType: 'utility', components: { v: true, m: '一根羽毛' }, range: '60 尺', targetSpec: { mode: 'multi', maxTargets: 5, targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer', 'bard'], summary: '反应施放：60 尺内至多 5 名坠落生物缓缓飘落，落地免受全部坠落伤害。' },
  { id: 'sp-grease', name: '油腻术', level: 1, actionCost: 'action', attackType: 'save', saveAbility: 'dex', applyConditionOnFail: '倒地', components: { v: true, s: true, m: '猪油或黄油' }, range: '60 尺（10 尺方形）', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 10, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard'], summary: '60 尺内 10 尺方形持久困难地形（1分钟）：施法及进入/结束回合须过敏捷豁免否则【倒地】！' },
  { id: 'sp-detect-magic', name: '侦测魔法', level: 1, actionCost: 'action', concentration: true, ritual: true, attackType: 'utility', components: { v: true, s: true }, range: '自身 30 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'cleric', 'bard', 'druid', 'paladin', 'ranger'], summary: '仪式 / 专注 10 分钟：感知 30 尺内一切魔法灵光与学派。' },
  { id: 'sp-comprehend-languages', name: '通晓语言', level: 1, actionCost: 'action', ritual: true, attackType: 'utility', components: { v: true, s: true, m: '煤灰与盐' }, range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '仪式 / 1 小时：听懂一切口头语言并读懂直白书面文字。' },
  { id: 'sp-disguise-self', name: '易容术', level: 1, actionCost: 'action', attackType: 'utility', components: { v: true, s: true }, range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'bard'], summary: '1 小时内以幻象改变自身外貌、装束与随身装备。' },
  { id: 'sp-false-life', name: '虚假生命', level: 1, actionCost: 'action', attackType: 'utility', damageExpr: '1d4+4', damageType: '临时生命', components: { v: true, s: true, m: '少量烈酒' }, range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer'], summary: '获得 1d4+4 点临时生命值（每升一环 +5），持续 1 小时。' },

  // 2 环法术
  { id: 'sp-moonbeam', name: '月华之光', level: 2, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'con', saveHalfOnSuccess: true, damageExpr: '2d10', damageType: '光耀', components: { v: true, s: true, m: '月见草种子与乳白长石' }, range: '120 尺（半径 5 尺光柱）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 5, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['druid'], summary: '专注：召唤半径 5 尺、高 40 尺银白月光柱，进入或在其中开始回合须过体质豁免否则受 2d10 光耀伤害（升环+1d10，成功减半，变形生物劣势）。' },
  { id: 'sp-misty-step', name: '迷踪步', level: 2, actionCost: 'bonus', attackType: 'utility', range: '自身 30 尺瞬移', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '附赠动作瞬间传送至 30 尺内可见未占据空间。' },
  { id: 'sp-scorching-ray', name: '灼热射线', level: 2, actionCost: 'action', attackType: 'spell', damageExpr: '2d6', damageType: '火焰', range: '120 尺', targetSpec: { mode: 'single', strikeCount: 3 }, classes: ['wizard', 'sorcerer'], summary: '发射 3 道火焰射线（每升1环+1道），每道独立法术攻击 2d6 火焰伤害，可分射不同目标！' },
  { id: 'sp-hold-person', name: '定身类人', level: 2, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', applyConditionOnFail: '麻痹', range: '60 尺', targetSpec: { mode: 'multi', maxTargets: 1, interTargetMaxFt: 30, targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'cleric', 'bard', 'druid', 'warlock'], summary: '专注：60 尺内 1 名敌对类人生物（升环 +1，目标间距 ≤30尺）感知豁免失败陷入【麻痹】！' },
  { id: 'sp-spiritual-weapon', name: '灵体武器', level: 2, actionCost: 'bonus', attackType: 'spell', damageExpr: '1d8', addSpellModToDamage: true, damageType: '力场', range: '60 尺', targetSpec: { mode: 'single' }, classes: ['cleric'], summary: '无需专注！附赠动作法术攻击造成 1d8 + 施法修正力场伤害（每高2环+1d8）。' },
  { id: 'sp-invisibility', name: '隐形术', level: 2, actionCost: 'action', concentration: true, attackType: 'utility', range: '触及', targetSpec: { mode: 'multi', maxTargets: 1, targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '专注 1 小时：触及 1 名盟友（升环 +1）隐形，直到攻击或施法。' },
  { id: 'sp-darkness', name: '黑暗术', level: 2, actionCost: 'action', concentration: true, attackType: 'utility', range: '60 尺', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 15, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '专注：60 尺内半径 15 尺魔法黑暗，配合魔鬼视界单方面优势！' },
  { id: 'sp-pass-without-trace', name: '行动无踪', level: 2, actionCost: 'action', concentration: true, attackType: 'utility', components: { v: true, s: true, m: '槲寄生灰烬' }, range: '自身 30 尺', targetSpec: { mode: 'aoe', aoeShape: 'aura', aoeSizeFt: 30, aoeOrigin: 'self', targetDisposition: 'ally' }, classes: ['druid', 'ranger'], summary: '专注：自身 30 尺内全队盟友隐匿检定 +10！' },
  { id: 'sp-web', name: '蛛网术', level: 2, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'dex', applyConditionOnFail: '束缚', components: { v: true, s: true, m: '一缕蛛丝' }, range: '60 尺（20 尺立方）', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer'], summary: '专注：60 尺内 20 尺立方持久粘性蛛网（困难地形），进入或回合始敏豁失败陷入【束缚】！' },
  { id: 'sp-silence', name: '沉默术', level: 2, actionCost: 'action', concentration: true, ritual: true, attackType: 'utility', components: { v: true, s: true }, range: '120 尺（半径 20 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['cleric', 'bard', 'ranger'], summary: '仪式 / 专注：半径 20 尺绝对静默领域，领域内免疫雷鸣、耳聋且无法施放含言语成分(V)法术！' },

  // 3 环法术
  { id: 'sp-fireball', name: '火球术', level: 3, actionCost: 'action', attackType: 'save', saveAbility: 'dex', saveHalfOnSuccess: true, damageExpr: '8d6', damageType: '火焰', range: '150 尺（半径 20 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer'], summary: '150 尺内半径 20 尺火球：敏捷豁免失败受 8d6 火焰伤害，成功减半。' },
  { id: 'sp-counterspell', name: '法术反制', level: 3, actionCost: 'reaction', attackType: 'utility', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '以反应直接打断 60 尺内 3 环及以下敌方法术。' },
  { id: 'sp-haste', name: '加速术', level: 3, actionCost: 'action', concentration: true, attackType: 'utility', range: '30 尺', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer'], summary: '专注：30 尺内 1 名自愿盟友移速翻倍、AC +2、敏豁优势，每回合额外获得 1 动作！' },
  { id: 'sp-spirit-guardians', name: '灵体卫士', level: 3, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', saveHalfOnSuccess: true, damageExpr: '3d8', damageType: '光耀', range: '自身 15 尺', targetSpec: { mode: 'aoe', aoeShape: 'aura', aoeSizeFt: 15, aoeOrigin: 'self', targetDisposition: 'enemy' }, classes: ['cleric'], summary: '专注：自身 15 尺半径内敌人移速减半，感知豁免失败受 3d8 光耀伤害，成功减半。' },
  { id: 'sp-hunger-of-hadar', name: '哈达之饥', level: 3, actionCost: 'action', concentration: true, attackType: 'utility', saveAbility: 'dex', damageExpr: '2d6', damageType: '寒冷', range: '150 尺（半径 20 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['warlock'], summary: '专注：150 尺内半径 20 尺漆黑球体，回合始必受 2d6 寒冷、回合末敏豁失败受 2d6 强酸。' },
  { id: 'sp-hypnotic-pattern', name: '催眠图纹', level: 3, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', applyConditionOnFail: '魅惑', range: '120 尺', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 30, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '专注：120 尺内 30 尺立方感知豁免失败者被魅惑失能、移速归 0！' },
  { id: 'sp-revivify', name: '回生术', level: 3, actionCost: 'action', attackType: 'heal', damageExpr: '1', damageType: '复活', components: { v: true, s: true, m: '价值 300gp 钻石', materialCostGp: 300, materialConsumed: true }, range: '触及 5 尺', targetSpec: { mode: 'single', targetDisposition: 'ally_other' }, classes: ['cleric', 'paladin'], summary: '触及 5 尺内 1 名阵亡未满 1 分钟的生物（含 3 次死亡豁免失败），使其以 1 点生命值复活（需价值 300gp 钻石）。' },
  { id: 'sp-lightning-bolt', name: '闪电束', level: 3, actionCost: 'action', attackType: 'save', saveAbility: 'dex', saveHalfOnSuccess: true, damageExpr: '8d6', damageType: '闪电', components: { v: true, s: true, m: '毛皮与琥珀棒' }, range: '自身（100×5 尺线形）', targetSpec: { mode: 'aoe', aoeShape: 'line', aoeSizeFt: 100, aoeWidthFt: 5, aoeOrigin: 'self', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer'], summary: '自自身射出长 100 尺宽 5 尺闪电线：敏捷豁免失败受 8d6 闪电伤害（升环+1d6），成功减半！' },
  { id: 'sp-slow', name: '缓慢术', level: 3, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', components: { v: true, s: true, m: '一滴糖蜜' }, range: '120 尺（40 尺立方）', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 40, aoeOrigin: 'point', maxTargets: 6, targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer'], summary: '专注：40 尺立方内至多 6 敌感知豁免失败陷入【缓慢】（移速减半、AC-2、敏豁-2、禁反应、每回合动作/附赠二选一）！' },
  { id: 'sp-dispel-magic', name: '解除魔法', level: 3, actionCost: 'action', attackType: 'utility', components: { v: true, s: true }, range: '120 尺', targetSpec: { mode: 'single', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'warlock', 'cleric', 'bard', 'druid', 'paladin'], summary: '终止 120 尺内目标身上所有 3 环及以下（或升环环阶以下）法术增益/减益；更高环法术须过施法属性检定。' },
  { id: 'sp-fly', name: '飞行术', level: 3, actionCost: 'action', concentration: true, attackType: 'utility', components: { v: true, s: true, m: '禽类翅羽' }, range: '触及', targetSpec: { mode: 'multi', maxTargets: 1, targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '专注 10 分钟：令 1 名自愿盟友（升环 +1 目标）获得 60 尺飞行速度！' },
  { id: 'sp-conjure-animals', name: '召唤动物', level: 3, actionCost: 'action', concentration: true, attackType: 'utility', components: { v: true, s: true }, range: '60 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['druid', 'ranger'], summary: '专注 1 小时：在 60 尺内召唤精类野兽协助战斗（1只CR2 / 2只CR1 / 4只CR1/2 / 8只CR1/4）。' },

  // 4-9 环高环经典法术
  { id: 'sp-polymorph', name: '变形术', level: 4, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'bard', 'druid'], summary: '专注：60 尺内单体感知豁免，将生物变形为野兽。' },
  { id: 'sp-dimension-door', name: '次元门', level: 4, actionCost: 'action', attackType: 'utility', range: '500 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '瞬移自身与 1 名自愿盟友至 500 尺内任意位置。' },
  { id: 'sp-greater-invisibility', name: '高等隐形术', level: 4, actionCost: 'action', concentration: true, attackType: 'utility', range: '触及', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['wizard', 'sorcerer', 'bard'], summary: '专注 1 分钟：触及 1 名盟友隐形，攻击或施法也不会现形！' },
  { id: 'sp-banishment', name: '放逐术', level: 4, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'cha', components: { v: true, s: true, m: '令目标厌恶之物' }, range: '60 尺', targetSpec: { mode: 'multi', maxTargets: 1, targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'warlock', 'cleric', 'paladin'], summary: '专注：60 尺内敌对单体（升环 +1）魅力豁免失败者被放逐至异位面（暂离战场失能，失专注回归）。' },
  { id: 'sp-confusion', name: '困惑术', level: 4, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', applyConditionOnFail: '失能', components: { v: true, s: true, m: '三个坚果壳' }, range: '90 尺（半径 10 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 10, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'bard', 'druid'], summary: '专注：半径 10 尺内生物感知豁免失败陷入困惑失控（禁反应，回合末复豁免）！' },
  { id: 'sp-wall-of-fire', name: '火墙术', level: 4, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'dex', saveHalfOnSuccess: true, damageExpr: '5d8', damageType: '火焰', components: { v: true, s: true, m: '一小块磷' }, range: '120 尺（60×5 尺烈焰墙）', targetSpec: { mode: 'aoe', aoeShape: 'line', aoeSizeFt: 60, aoeWidthFt: 5, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'druid'], summary: '专注：创造持续炽热火墙（5d8 火焰敏豁半伤），经过或滞留火墙侧的敌人每回合承受炙烤！' },
  { id: 'sp-hold-monster', name: '怪物定身术', level: 5, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', applyConditionOnFail: '麻痹', range: '90 尺', targetSpec: { mode: 'multi', maxTargets: 1, interTargetMaxFt: 30, targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '专注：90 尺内 1 名敌对生物（升环 +1，间距 ≤30尺）感知豁免失败陷入【麻痹】！' },
  { id: 'sp-wall-of-force', name: '力墙术', level: 5, actionCost: 'action', concentration: true, attackType: 'utility', range: '120 尺', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard'], summary: '专注：创造不可摧毁的隐形力场墙分割战场。' },
  { id: 'sp-mass-cure-wounds', name: '群体疗伤术', level: 5, actionCost: 'action', attackType: 'heal', damageExpr: '3d8', damageType: '治疗', range: '60 尺', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 30, aoeOrigin: 'point', maxTargets: 6, targetDisposition: 'ally' }, classes: ['cleric', 'bard', 'druid'], summary: '60 尺内半径 30 尺球体：为至多 6 名盟友恢复 3d8 + 施法修正 HP。' },
  { id: 'sp-disintegrate', name: '解离术', level: 6, actionCost: 'action', attackType: 'save', saveAbility: 'dex', damageExpr: '10d6+40', damageType: '力场', range: '60 尺', targetSpec: { mode: 'single' }, classes: ['wizard', 'sorcerer'], summary: '60 尺内单体敏捷豁免失败受 10d6+40 力场伤害，归 0 直接化灰！' },
  { id: 'sp-circle-of-death', name: '死亡法阵', level: 6, actionCost: 'action', attackType: 'save', saveAbility: 'con', saveHalfOnSuccess: true, damageExpr: '8d6', damageType: '暗蚀', range: '150 尺（半径 60 尺）', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 60, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'warlock'], summary: '150 尺内半径 60 尺暗蚀波：体质豁免失败受 8d6 暗蚀伤害（升环+2d6），成功减半。' },
  { id: 'sp-heal', name: '医疗术', level: 6, actionCost: 'action', attackType: 'heal', damageExpr: '70', damageType: '治疗', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'ally' }, classes: ['cleric', 'druid'], summary: '60 尺内 1 名盟友瞬间恢复 70 点生命值并治愈失明、耳聋与疾病。' },
  { id: 'sp-forcecage', name: '力场监牢', level: 7, actionCost: 'action', attackType: 'utility', range: '100 尺', targetSpec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: 20, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'warlock', 'bard'], summary: '无需专注！100 尺内 20 尺立方将敌人囚禁在不可破坏的力场牢笼中。' },
  { id: 'sp-sunburst', name: '阳炎爆', level: 8, actionCost: 'action', attackType: 'save', saveAbility: 'con', saveHalfOnSuccess: true, applyConditionOnFail: '失明', damageExpr: '12d6', damageType: '光耀', range: '150 尺', targetSpec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: 60, aoeOrigin: 'point', targetDisposition: 'any' }, classes: ['wizard', 'sorcerer', 'druid'], summary: '150 尺内半径 60 尺球体：体质豁免失败受 12d6 光耀伤害并致盲 1 分钟，成功减半。' },
  { id: 'sp-dominate-monster', name: '支配怪物', level: 8, actionCost: 'action', concentration: true, attackType: 'save', saveAbility: 'wis', applyConditionOnFail: '魅惑', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '专注：60 尺内单体生物感知豁免失败被你魅惑并受你精神支配（1小时）。' },
  { id: 'sp-wish', name: '祈愿术', level: 9, actionCost: 'action', attackType: 'utility', range: '自身', targetSpec: { mode: 'self', targetDisposition: 'self' }, classes: ['wizard', 'sorcerer'], summary: '凡人所能施展的最强法术：复制任意 8 环及以下法术或改写现实。' },
  { id: 'sp-power-word-kill', name: '律令死亡', level: 9, actionCost: 'action', attackType: 'utility', range: '60 尺', targetSpec: { mode: 'single', targetDisposition: 'enemy' }, classes: ['wizard', 'sorcerer', 'warlock', 'bard'], summary: '对 60 尺内 1 名当前 HP ≤ 100 的可见生物发出一道真言，令其瞬间死亡（无豁免）。' },
];

export interface SubclassOption {
  id: string;
  name: string;
  summary: string;
}

export const CLASS_SUBCLASSES: Record<string, { unlockLevel: number; options: SubclassOption[] }> = {
  barbarian: {
    unlockLevel: 3,
    options: [
      { id: 'berserker', name: '狂战士道途', summary: '狂暴中可进入狂热，每回合以附赠动作发动一次近战武器攻击。' },
      { id: 'totem', name: '图腾勇士道途（熊）', summary: '狂暴期间除心灵伤害外，对所有类型伤害均具有抗性！' },
    ],
  },
  bard: {
    unlockLevel: 3,
    options: [
      { id: 'lore', name: '逸闻学院', summary: '额外获得 3 项技能熟练，可用反应「语出惊人」削弱敌人检定。' },
      { id: 'valor', name: '勇气学院', summary: '获得中甲、盾牌与军用武器熟练，激励骰可加在伤害或 AC 上。' },
    ],
  },
  cleric: {
    unlockLevel: 1,
    options: [
      { id: 'life', name: '生命领域', summary: '重甲熟练，施放治疗法术额外恢复 2 + 法术环阶 HP。' },
      { id: 'light', name: '光明领域', summary: '获得守卫闪光（反应令敌人攻击劣势）及火焰/光耀领域法术。' },
    ],
  },
  druid: {
    unlockLevel: 2,
    options: [
      { id: 'moon', name: '月亮结社', summary: '附赠动作施展战斗荒野形态，可变形为高 CR 强力野兽。' },
      { id: 'land', name: '大地结社', summary: '自然回想短休恢复法术位，获得常备地形结社法术。' },
    ],
  },
  fighter: {
    unlockLevel: 3,
    options: [
      { id: 'champion', name: '冠军勇士', summary: '武器攻击掷出 19 或 20 均视为重击（暴击率翻倍）！' },
      { id: 'battlemaster', name: '战斗大师', summary: '获得 4 枚 d8 卓越骰（短休恢复），施展摔绊/精准/反击战技。' },
      { id: 'eldritch-knight', name: '奥法骑士', summary: '解锁三分之一施法者法术位，习得护盾术/魔法飞弹等法师法术！' },
    ],
  },
  monk: {
    unlockLevel: 3,
    options: [
      { id: 'open-hand', name: '散打宗', summary: '疾风连击命中时可将敌人击倒、推离 15 尺或禁止其使用反应。' },
      { id: 'shadow', name: '暗影宗', summary: '消耗 2 气点施放黑暗术/行动无踪/沉默术，暗影潜行专家。' },
    ],
  },
  paladin: {
    unlockLevel: 3,
    options: [
      { id: 'devotion', name: '奉献之誓', summary: '引导神力赋予武器魅力调整值的命中加值并散发圣光。' },
      { id: 'vengeance', name: '复仇之誓', summary: '仇敌誓言（附赠动作）令你对指定目标的攻击全部获得优势！' },
    ],
  },
  ranger: {
    unlockLevel: 3,
    options: [
      { id: 'hunter', name: '猎人（巨像杀手）', summary: '每回合命中已受伤敌人时额外造成 1d8 伤害！' },
      { id: 'gloomstalker', name: '幽域追踪者', summary: '先攻加感知调整值，首轮额外增加 10 尺移速与 1 次 +1d8 攻击。' },
    ],
  },
  rogue: {
    unlockLevel: 3,
    options: [
      { id: 'thief', name: '盗贼', summary: '快手（附赠动作使用物品/巧手），攀爬不消耗额外移速。' },
      { id: 'assassin', name: '刺客', summary: '对尚未行动的目标攻击优势；命中受突袭敌人必定重击！' },
      { id: 'arcane-trickster', name: '诡术师', summary: '解锁三分之一施法者法术位，习得法师之手与幻术/惑控法术！' },
    ],
  },
  sorcerer: {
    unlockLevel: 1,
    options: [
      { id: 'draconic', name: '龙族血脉', summary: '每级最大 HP +1，未着甲时基础 AC = 13 + 敏捷调整值。' },
      { id: 'wild-magic', name: '狂野魔法', summary: '混沌之潮可自选为一次检定赋予优势，伴随狂野魔法浪涌。' },
    ],
  },
  warlock: {
    unlockLevel: 1,
    options: [
      { id: 'fiend', name: '邪魔宗主', summary: '击杀敌对生物时立即获得 魅力调整值 + 邪术师等级 的临时 HP！' },
      { id: 'great-old-one', name: '旧日支配者', summary: '心灵感应 30 尺，精通精神控制与秘闻法术。' },
    ],
  },
  wizard: {
    unlockLevel: 2,
    options: [
      { id: 'evocation', name: '塑能学派', summary: '法术塑形：施放火球术等范围塑能法术时保护队友免受伤害！' },
      { id: 'abjuration', name: '防护学派', summary: '奥术结界吸收伤害，大幅提升法师战场生存力。' },
    ],
  },
};

export interface SrdFeatPreset {
  id: string;
  name: string;
  summary: string;
  initBonusAdd?: number;
  hpPerLevelAdd?: number;
  speedBonusAdd?: number;
  chooseSaveAbility?: boolean;
}

export const SRD_FEATS: SrdFeatPreset[] = [
  { id: 'alert', name: '警觉（Alert）', summary: '先攻加值永久 +5；清醒时不会受突袭；隐形敌人对你攻击不获优势。', initBonusAdd: 5 },
  { id: 'tough', name: '健壮（Tough）', summary: '最大生命值立刻增加 2 × 当前等级，之后每次升级额外 +2 HP。', hpPerLevelAdd: 2 },
  { id: 'resilient', name: '强韧（Resilient）', summary: '自选一项属性 +1（上限 20），并永久获得该属性的豁免检定熟练！', chooseSaveAbility: true },
  { id: 'mobile', name: '移动（Mobile）', summary: '移动速度永久 +10 尺；疾走无视困难地形；近战攻击过的目标本回合无法对你借机攻击。', speedBonusAdd: 10 },
  { id: 'war-caster', name: '战地施法者（War Caster）', summary: '维持法术专注的体质豁免具有优势；可用反应以法术发动借机攻击。' },
  { id: 'gwm', name: '巨武器大师（GWM）', summary: '重型武器攻击可自愿承受 -5 命中换取 +10 伤害；重击或击杀可附赠追加一击。' },
  { id: 'sharpshooter', name: '神射手（Sharpshooter）', summary: '远程武器攻击可承受 -5 命中换取 +10 伤害，无视半/四分之三掩体。' },
  { id: 'pam', name: '长柄武器大师（PAM）', summary: '长柄武器攻击后可用附赠动作以杖尾发动 1d4 打击；敌人进入触及范围时可借机攻击。' },
  { id: 'sentinel', name: '哨兵（Sentinel）', summary: '借机攻击命中令敌人移速归 0；即使敌人撤离也可借机攻击；5 尺内敌人攻击盟友时可以反应反击。' },
  { id: 'lucky', name: '幸运（Lucky）', summary: '拥有 3 点幸运点（长休恢复），可在任意攻击/检定/豁免时额外掷 d20 择优或逆转重判。' },
  { id: 'heavy-armor-master', name: '重甲大师（Heavy Armor Master）', summary: '力量 +1（上限 20）；穿着重甲时承受的非魔法钝击/穿刺/挥砍伤害自动减免 3 点！' },
  { id: 'medium-armor-master', name: '中甲大师（Medium Armor Master）', summary: '穿着中甲不再引起隐匿检定劣势，且中甲敏捷 AC 加值上限由 +2 提升至 +3！' },
  { id: 'shield-master', name: '盾牌大师（Shield Master）', summary: '攻击动作后可用附赠动作盾击推撞 5 尺敌人；单体敏捷豁免自动叠加盾牌 AC 加值，敏捷豁免成功时可以反应免伤。' },
  { id: 'dual-wielder', name: '双持客（Dual Wielder）', summary: '双手各持近战武器时 AC 自动 +1；双持不再限定轻型武器（允许双持长剑/细剑/战锤等单手近战武器）。' },
  { id: 'crossbow-expert', name: '弩手专家（Crossbow Expert）', summary: '无视弩类武器【装填】限制（支持多打连射）；5 尺内有敌人时远程攻击不再具有劣势；手弩可附赠射击。' },
];

// =========================================================================
// Exact D&D 5e PHB Lv.1-20 Spell Slot Tables
// =========================================================================
const FULL_CASTER_SLOTS: Record<number, Partial<Record<SpellLevel, number>>> = {
  1: { 1: 2 },
  2: { 1: 3 },
  3: { 1: 4, 2: 2 },
  4: { 1: 4, 2: 3 },
  5: { 1: 4, 2: 3, 3: 2 },
  6: { 1: 4, 2: 3, 3: 3 },
  7: { 1: 4, 2: 3, 3: 3, 4: 1 },
  8: { 1: 4, 2: 3, 3: 3, 4: 2 },
  9: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 1 },
  10: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2 },
  11: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 },
  12: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 },
  13: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1 },
  14: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1 },
  15: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1 },
  16: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1 },
  17: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1 },
  18: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 1, 7: 1, 8: 1, 9: 1 },
  19: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2, 7: 1, 8: 1, 9: 1 },
  20: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2, 7: 2, 8: 1, 9: 1 },
};

const HALF_CASTER_SLOTS: Record<number, Partial<Record<SpellLevel, number>>> = {
  1: {},
  2: { 1: 2 },
  3: { 1: 3 },
  4: { 1: 3 },
  5: { 1: 4, 2: 2 },
  6: { 1: 4, 2: 2 },
  7: { 1: 4, 2: 3 },
  8: { 1: 4, 2: 3 },
  9: { 1: 4, 2: 3, 3: 2 },
  10: { 1: 4, 2: 3, 3: 2 },
  11: { 1: 4, 2: 3, 3: 3 },
  12: { 1: 4, 2: 3, 3: 3 },
  13: { 1: 4, 2: 3, 3: 3, 4: 1 },
  14: { 1: 4, 2: 3, 3: 3, 4: 1 },
  15: { 1: 4, 2: 3, 3: 3, 4: 2 },
  16: { 1: 4, 2: 3, 3: 3, 4: 2 },
  17: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 1 },
  18: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 1 },
  19: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2 },
  20: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2 },
};

const THIRD_CASTER_SLOTS: Record<number, Partial<Record<SpellLevel, number>>> = {
  3: { 1: 2 },
  4: { 1: 3 },
  5: { 1: 3 },
  6: { 1: 3 },
  7: { 1: 4, 2: 2 },
  8: { 1: 4, 2: 2 },
  9: { 1: 4, 2: 2 },
  10: { 1: 4, 2: 3 },
  11: { 1: 4, 2: 3 },
  12: { 1: 4, 2: 3 },
  13: { 1: 4, 2: 3, 3: 2 },
  14: { 1: 4, 2: 3, 3: 2 },
  15: { 1: 4, 2: 3, 3: 2 },
  16: { 1: 4, 2: 3, 3: 3 },
  17: { 1: 4, 2: 3, 3: 3 },
  18: { 1: 4, 2: 3, 3: 3 },
  19: { 1: 4, 2: 3, 3: 3, 4: 1 },
  20: { 1: 4, 2: 3, 3: 3, 4: 1 },
};

export interface SpellProgressionResult {
  slots: Partial<Record<SpellLevel, number>>;
  pact?: { level: number; max: number };
  maxSpellLevel: number;
  spellClassListId: string;
}

export function getSpellProgressionForLevel(
  classId: string,
  level: number,
  subclass?: string
): SpellProgressionResult {
  const clamped = Math.max(1, Math.min(20, Math.floor(level || 1)));

  if (classId === 'warlock') {
    const pactMax = clamped === 1 ? 1 : clamped <= 10 ? 2 : clamped <= 16 ? 3 : 4;
    const pactLevel = Math.min(5, Math.ceil(clamped / 2));
    // Mystic Arcanum grants 1/long-rest 6th/7th/8th/9th slots at levels 11/13/15/17
    const arcanum: Partial<Record<SpellLevel, number>> = {};
    if (clamped >= 11) arcanum[6] = 1;
    if (clamped >= 13) arcanum[7] = 1;
    if (clamped >= 15) arcanum[8] = 1;
    if (clamped >= 17) arcanum[9] = 1;
    const maxSpellLevel = Math.max(pactLevel, ...Object.keys(arcanum).map(Number));
    return {
      slots: arcanum,
      pact: { level: pactLevel, max: pactMax },
      maxSpellLevel,
      spellClassListId: 'warlock',
    };
  }

  if (['wizard', 'cleric', 'bard', 'druid', 'sorcerer'].includes(classId)) {
    const slots = FULL_CASTER_SLOTS[clamped] || {};
    const maxSpellLevel = Math.max(0, ...Object.keys(slots).map(Number));
    return { slots, maxSpellLevel, spellClassListId: classId };
  }

  if (['paladin', 'ranger'].includes(classId)) {
    const slots = HALF_CASTER_SLOTS[clamped] || {};
    const maxSpellLevel = Math.max(0, ...Object.keys(slots).map(Number));
    return { slots, maxSpellLevel, spellClassListId: classId };
  }

  // Third-casters: Eldritch Knight & Arcane Trickster
  if (
    (classId === 'fighter' && subclass === '奥法骑士') ||
    (classId === 'rogue' && subclass === '诡术师')
  ) {
    const slots = THIRD_CASTER_SLOTS[clamped] || {};
    const maxSpellLevel = Math.max(0, ...Object.keys(slots).map(Number));
    return { slots, maxSpellLevel, spellClassListId: 'wizard' };
  }

  return { slots: {}, maxSpellLevel: 0, spellClassListId: classId };
}

/**
 * Computes exact updated spellSlots & pactSlots for a class + level (used on both Class Change & Level Up!)
 */
export function buildSpellSlotsForClassLevel(
  className: string,
  level: number,
  subclass: string | undefined,
  prevSlots: CharacterSheet['spellSlots'],
  prevPact: CharacterSheet['pactSlots']
): { spellSlots: CharacterSheet['spellSlots']; pactSlots: CharacterSheet['pactSlots'] } {
  const classId = resolveClassIdByName(className);
  const prog = getSpellProgressionForLevel(classId, level, subclass);
  const nextSlots = { ...prevSlots };

  for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]) {
    const targetMax = prog.slots[lvl] ?? 0;
    nextSlots[lvl] = {
      max: targetMax,
      used: Math.min(prevSlots[lvl]?.used ?? 0, targetMax),
    };
  }

  const nextPact = prog.pact
    ? {
        level: prog.pact.level,
        max: prog.pact.max,
        used: Math.min(prevPact?.used ?? 0, prog.pact.max),
      }
    : { level: 1, max: 0, used: 0 };

  return { spellSlots: nextSlots, pactSlots: nextPact };
}

export interface LevelUpInfo {
  features: Array<{ name: string; description: string }>;
  unlocksSubclass: boolean;
  unlocksAsiOrFeat: boolean;
  unlocksFightingStyle: boolean;
  fightingStyleClassId?: string;
  expertiseChoicesCount: number;
  invocationChoicesCount: number;
  unlocksPactBoon: boolean;
  metamagicChoicesCount: number;
  maneuverChoicesCount: number;
  canSwapSpell: boolean;
  magicalSecretsCount: number;
  loreBonusSkillsCount: number;
  mysticArcanumLevel?: SpellLevel;
  favoredEnemyCount: number;
  favoredTerrainCount: number;
  monkSpeedIncrement: number;
  monkDiamondSoul: boolean;
  newResources: Array<Omit<ClassResource, 'id'>>;
}

export function getClassLevelUpInfo(
  classId: string,
  newLevel: number,
  subclass?: string
): LevelUpInfo {
  const features: Array<{ name: string; description: string }> = [];
  const newResources: Array<Omit<ClassResource, 'id'>> = [];

  const sub = CLASS_SUBCLASSES[classId];
  const unlocksSubclass = Boolean(sub && sub.unlockLevel === newLevel);

  const unlocksAsiOrFeat =
    [4, 8, 12, 16, 19].includes(newLevel) ||
    (classId === 'fighter' && (newLevel === 6 || newLevel === 14)) ||
    (classId === 'rogue' && newLevel === 10);

  const unlocksFightingStyle =
    (classId === 'paladin' && newLevel === 2) ||
    (classId === 'ranger' && newLevel === 2) ||
    (classId === 'fighter' && subclass === '冠军勇士' && newLevel === 10);

  const fightingStyleClassId = unlocksFightingStyle ? classId : undefined;

  const expertiseChoicesCount =
    (classId === 'rogue' && newLevel === 6) ||
    (classId === 'bard' && (newLevel === 3 || newLevel === 10))
      ? 2
      : 0;

  const invocationChoicesCount =
    classId === 'warlock'
      ? newLevel === 2
        ? 2
        : [5, 7, 9, 12, 15, 18].includes(newLevel)
          ? 1
          : 0
      : 0;

  const unlocksPactBoon = classId === 'warlock' && newLevel === 3;

  const metamagicChoicesCount =
    classId === 'sorcerer'
      ? newLevel === 3
        ? 2
        : newLevel === 10 || newLevel === 17
          ? 1
          : 0
      : 0;

  const maneuverChoicesCount =
    classId === 'fighter' && subclass === '战斗大师'
      ? newLevel === 3
        ? 3
        : [7, 10, 15].includes(newLevel)
          ? 2
          : 0
      : 0;

  // Known casters can swap 1 old spell for 1 new spell on every level-up (PHB)
  const canSwapSpell =
    ['bard', 'sorcerer', 'warlock', 'ranger'].includes(classId) ||
    (classId === 'fighter' && subclass === '奥法骑士' && newLevel >= 4) ||
    (classId === 'rogue' && subclass === '诡术师' && newLevel >= 4);

  const magicalSecretsCount =
    classId === 'bard' &&
    ((subclass === '逸闻学院' && newLevel === 6) || [10, 14, 18].includes(newLevel))
      ? 2
      : 0;

  const loreBonusSkillsCount =
    classId === 'bard' && subclass === '逸闻学院' && newLevel === 3 ? 3 : 0;

  const mysticArcanumLevel: SpellLevel | undefined =
    classId === 'warlock'
      ? newLevel === 11
        ? 6
        : newLevel === 13
          ? 7
          : newLevel === 15
            ? 8
            : newLevel === 17
              ? 9
              : undefined
      : undefined;

  const monkSpeedIncrement =
    classId === 'monk'
      ? newLevel === 2
        ? 10
        : [6, 10, 14, 18].includes(newLevel)
          ? 5
          : 0
      : 0;

  const monkDiamondSoul = classId === 'monk' && newLevel === 14;
  const favoredEnemyCount = classId === 'ranger' && (newLevel === 1 || newLevel === 6 || newLevel === 14) ? 1 : 0;
  const favoredTerrainCount = classId === 'ranger' && (newLevel === 1 || newLevel === 6 || newLevel === 10) ? 1 : 0;

  // Complete Lv.2-20 class features
  if (classId === 'fighter') {
    if (newLevel === 2) {
      features.push({ name: '动作如潮', description: '你的回合内可额外获得 1 个标准动作（短休恢复）。' });
      newResources.push({ name: '动作如潮', current: 1, max: 1, resetOn: 'short', actionCost: 'free', effectKind: 'actionSurge', description: '立即获得 +1 标准动作' });
    }
    if (newLevel === 5) features.push({ name: '额外攻击 (×2)', description: '执行攻击动作时可发动 2 次攻击。' });
    if (newLevel === 9) {
      features.push({ name: '不屈', description: '豁免检定失败时可重掷一次（长休恢复）。' });
      newResources.push({ name: '不屈重掷', current: 1, max: 1, resetOn: 'long', actionCost: 'free', description: '重掷一次失败的豁免检定' });
    }
    if (newLevel === 11) features.push({ name: '额外攻击 (×3)', description: '执行攻击动作时可发动 3 次攻击。' });
    if (newLevel === 13) features.push({ name: '不屈 (×2)', description: '不屈重掷次数提升至每长休 2 次。' });
    if (newLevel === 15 && subclass === '冠军勇士') features.push({ name: '卓越重击 (18–20)', description: '武器攻击掷出 18、19、20 均视为重击！' });
    if (newLevel === 17) features.push({ name: '动作如潮 (×2) 与 不屈 (×3)', description: '每短休可使用 2 次动作如潮，每长休 3 次不屈重掷。' });
    if (newLevel === 20) features.push({ name: '额外攻击 (×4)', description: '执行攻击动作时可发动 4 次攻击！' });
  } else if (classId === 'barbarian') {
    if (newLevel === 2) features.push({ name: '鲁莽攻击 & 危机感应', description: '近战力量攻击可自愿获优势；可见效果的敏捷豁免优势。' });
    if (newLevel === 5) features.push({ name: '额外攻击 & 快速移动', description: '攻击动作可发动 2 次攻击；未着重甲时移动速度 +10 尺。' });
    if (newLevel === 7) features.push({ name: '野性直觉', description: '先攻检定具有优势。' });
    if (newLevel === 9) features.push({ name: '凶蛮重击 & 狂暴增伤 (+3)', description: '近战重击额外多掷 1 颗武器伤害骰，狂暴伤害提升至 +3。' });
    if (newLevel === 11) features.push({ name: '无情狂暴', description: '狂暴中 HP 归 0 时通过 DC 10 体质豁免改留 1 HP。' });
    if (newLevel === 15) features.push({ name: '不息狂暴', description: '除非陷入昏迷或主动结束，否则狂暴不会提前终止。' });
    if (newLevel === 16) features.push({ name: '狂暴增伤 (+4)', description: '力量近战攻击狂暴伤害提升至 +4。' });
    if (newLevel === 20) features.push({ name: '原初斗士', description: '力量与体质上限提升至 24（各 +4），狂暴次数变为无限！' });
  } else if (classId === 'rogue') {
    const sneakDice = Math.ceil(newLevel / 2);
    if (newLevel % 2 === 1 && newLevel >= 3) {
      features.push({ name: `偷袭伤害提升至 ${sneakDice}d6`, description: '每回合一次灵巧/远程攻击额外附加偷袭伤害骰。' });
    }
    if (newLevel === 2) features.push({ name: '灵巧动作', description: '每回合可用附赠动作执行疾走、撤离或躲藏。' });
    if (newLevel === 5) features.push({ name: '直觉闪避', description: '被可见攻击命中时以反应令本次伤害减半。' });
    if (newLevel === 7) features.push({ name: '反射闪避', description: '敏捷豁免减半伤害自动变为：成功 0 伤、失败半伤！' });
    if (newLevel === 11) features.push({ name: '可靠才能', description: '熟练技能检定 d20 掷出 9 及以下自动保底视为 10！' });
    if (newLevel === 14) features.push({ name: '盲视感官', description: '能听见时可察觉 10 尺内所有隐藏或隐形生物位置。' });
    if (newLevel === 15) features.push({ name: '滑溜心智', description: '永久获得感知豁免检定熟练。' });
    if (newLevel === 18) features.push({ name: '飘忽不定', description: '未失能时，任何攻击检定对你无法获得优势。' });
    if (newLevel === 20) features.push({ name: '神来之笔', description: '每短休一次，将失手攻击直接改为命中或检定 d20 视为 20。' });
  } else if (classId === 'monk') {
    if (newLevel === 2) {
      features.push({ name: '气（Ki）与无甲移动 (+10尺)', description: '解锁气点（等于武僧等级，短休恢复）与疾风连击/健步如风/忍耐防御。' });
      newResources.push({ name: '气点 (Ki)', current: 2, max: 2, resetOn: 'short', actionCost: 'bonus', effectKind: 'ki', description: '消耗 1 气施展疾风连击 / 健步如风 / 忍耐防御' });
    }
    if (newLevel === 3) features.push({ name: '拨挡飞箭', description: '以反应减少远程武器伤害 1d10 + 敏捷调整值 + 武僧等级。' });
    if (newLevel === 4) features.push({ name: '轻身坠', description: '以反应减少坠落伤害（5 × 武僧等级）。' });
    if (newLevel === 5) features.push({ name: '额外攻击、震慑拳 & 武艺骰 d6', description: '攻击动作发动 2 次攻击；近战命中耗 1 气触发震慑拳；徒手伤害升为 1d6。' });
    if (newLevel === 6) features.push({ name: '真气贯击 & 无甲移动 (+15尺)', description: '徒手打击视为魔法武器；移动速度再 +5 尺。' });
    if (newLevel === 7) features.push({ name: '反射闪避 & 心如止水', description: '敏捷半伤豁免自动成功 0 伤、失败半伤；动作解除自身魅惑或恐慌。' });
    if (newLevel === 10) features.push({ name: '百毒不侵 & 无甲移动 (+20尺)', description: '免疫疾病与毒素；移动速度再 +5 尺。' });
    if (newLevel === 11) features.push({ name: '武艺骰提升至 d8', description: '徒手打击与武僧武器基础骰升至 1d8。' });
    if (newLevel === 14) features.push({ name: '金刚魂 & 无甲移动 (+25尺)', description: '永久获得全部六维豁免熟练（含死亡豁免），并可耗 1 气重掷失败豁免！' });
    if (newLevel === 17) features.push({ name: '武艺骰提升至 d10', description: '徒手打击与武僧武器基础骰升至 1d10。' });
    if (newLevel === 18) features.push({ name: '空身 & 无甲移动 (+30尺)', description: '耗 4 气隐形且除力场外全伤害抗性；移动速度再 +5 尺。' });
    if (newLevel === 20) features.push({ name: '完美之躯', description: '投掷先攻时若无剩余气点，立刻恢复 4 点气。' });
  } else if (classId === 'paladin') {
    if (newLevel === 2) features.push({ name: '至圣斩与施法', description: '解锁 1 环法术位；近战命中可消耗法术位追加光耀伤害。' });
    if (newLevel === 3) features.push({ name: '神圣健康与神圣誓言', description: '免疫疾病，解锁誓言与引导神力。' });
    if (newLevel === 5) features.push({ name: '额外攻击', description: '攻击动作可发动 2 次攻击。' });
    if (newLevel === 6) features.push({ name: '守护灵光', description: '你与 10 尺内盟友的所有豁免检定自动加上你的魅力调整值（至少 +1）！' });
    if (newLevel === 10) features.push({ name: '勇气灵光', description: '你与 10 尺内盟友免疫恐慌状态。' });
    if (newLevel === 11) features.push({ name: '精通至圣斩', description: '所有近战武器攻击命中时额外附带 1d8 光耀伤害。' });
    if (newLevel === 14) features.push({ name: '净化之触', description: '动作终止自身或自愿盟友身上的一项法术效果。' });
    if (newLevel === 18) features.push({ name: '灵光强化', description: '守护灵光与勇气灵光范围扩大至 30 尺。' });
  } else if (classId === 'ranger') {
    if (newLevel === 1) features.push({ name: '宿敌与自然探索者', description: '选择你的宿敌类型与偏好地形，获得追踪、知识与野外行军优势。' });
    if (newLevel === 2) features.push({ name: '游侠施法 & 战斗风格', description: '解锁 1 环法术位并选择一项游侠战斗风格。' });
    if (newLevel === 5) features.push({ name: '额外攻击', description: '攻击动作可发动 2 次攻击。' });
    if (newLevel === 6) features.push({ name: '宿敌强化 & 新增偏好地形', description: '额外选择 1 项宿敌类型与 1 项偏好地形。' });
    if (newLevel === 8) features.push({ name: '大地行者', description: '穿越非魔法困难地形不消耗额外移动力。' });
    if (newLevel === 10) features.push({ name: '隐藏身形 & 新增偏好地形', description: '额外选择 1 项偏好地形，并可花费 1 分钟伪装隐蔽。' });
    if (newLevel === 14) features.push({ name: '隐匿行踪 & 宿敌强化', description: '可用附赠动作执行躲藏，并额外选择 1 项宿敌类型。' });
    if (newLevel === 18) features.push({ name: '野性感知', description: '对抗不可见目标攻击不再劣势，可察觉 30 尺内隐形生物。' });
  } else if (classId === 'warlock') {
    if (newLevel === 2) features.push({ name: '魔能祈唤', description: '契约法术位增至 2 格（短休恢复），选择 2 项魔能祈唤。' });
    if (newLevel === 3) features.push({ name: '魔契恩赐与 2 环契约位', description: '所有契约法术位自动升为 2 环，选择契约之链/之刃/之书。' });
    if (newLevel === 5) features.push({ name: '3 环契约位 & 魔能爆 2 束', description: '契约位升至 3 环，额外习得 1 项魔能祈唤。' });
    if (newLevel === 7) features.push({ name: '4 环契约位 & 新增祈唤', description: '契约位升至 4 环，额外习得 1 项魔能祈唤。' });
    if (newLevel === 9) features.push({ name: '5 环契约位 & 新增祈唤', description: '契约位升至 5 环，额外习得 1 项魔能祈唤。' });
    if (newLevel === 11) features.push({ name: '秘法奥义 (6 环) & 3 格契约位', description: '契约位增至 3 格，并挑选 1 道 6 环秘法奥义法术（每长休免费施放 1 次）。' });
    if (newLevel === 13) features.push({ name: '秘法奥义 (7 环)', description: '挑选 1 道 7 环秘法奥义法术。' });
    if (newLevel === 15) features.push({ name: '秘法奥义 (8 环) & 新增祈唤', description: '挑选 1 道 8 环秘法奥义法术与 1 项魔能祈唤。' });
    if (newLevel === 17) features.push({ name: '秘法奥义 (9 环) & 4 格契约位', description: '契约位增至 4 格，并挑选 1 道 9 环秘法奥义法术。' });
    if (newLevel === 20) features.push({ name: '魔能大师', description: '每日一次花费 1 分钟向宗主祈求恢复全部契约法术位。' });
  } else if (classId === 'sorcerer') {
    if (newLevel === 2) {
      features.push({ name: '魔力源泉（术法点）', description: '获得等于术士等级的术法点（长休恢复）。' });
      newResources.push({ name: '术法点', current: 2, max: 2, resetOn: 'long', actionCost: 'bonus', effectKind: 'sorceryPoints', description: '用于施展超魔法或转化为法术位' });
    }
    if (newLevel === 3) features.push({ name: '超魔法 (选 2 项)', description: '选择 2 项超魔法强化施法方式。' });
    if (newLevel === 10) features.push({ name: '超魔法强化 (+1 项)', description: '额外习得 1 项超魔法。' });
    if (newLevel === 17) features.push({ name: '超魔法大师 (+1 项)', description: '额外习得 1 项超魔法并解锁 9 环法术。' });
    if (newLevel === 20) features.push({ name: '魔力复苏', description: '每次短休自动恢复 4 点术法点。' });
  } else if (classId === 'bard') {
    if (newLevel === 2) features.push({ name: '万事通与休憩曲', description: '所有未熟练属性检定（含先攻）自动加上熟练加值的一半！' });
    if (newLevel === 5) features.push({ name: '激励之泉 (d8)', description: '诗人激励骰升为 d8，且短休即可全部恢复。' });
    if (newLevel === 6 && subclass === '逸闻学院') features.push({ name: '额外魔法秘密', description: '从任意职业法术列表中跨职业习得 2 道法术！' });
    if (newLevel === 10) features.push({ name: '魔法秘密、专精与 d10 激励', description: '跨职业任选 2 道法术，新增 2 项专精，激励骰升为 d10。' });
    if (newLevel === 14) features.push({ name: '魔法秘密 (14 级)', description: '再次从任意职业法术列表习得 2 道法术。' });
    if (newLevel === 15) features.push({ name: '诗人激励升为 d12', description: '激励骰提升至 d12。' });
    if (newLevel === 18) features.push({ name: '魔法秘密 (18 级)', description: '再次从任意职业法术列表习得 2 道最高 9 环法术！' });
    if (newLevel === 20) features.push({ name: '卓越激励', description: '投掷先攻时若无剩余激励，立刻恢复 1 次激励。' });
  } else if (classId === 'cleric') {
    if (newLevel === 2) {
      features.push({ name: '引导神力（驱散不死生物）', description: '短休恢复的引导神力，令 30 尺内不死生物过感知豁免。' });
      newResources.push({ name: '引导神力', current: 1, max: 1, resetOn: 'short', actionCost: 'action', effectKind: 'channelDivinity', description: '动作引导神力：驱散不死生物或发动领域神力' });
    }
    if (newLevel === 5) features.push({ name: '摧毁不死生物 (CR 1/2)', description: '豁免失败的低 CR 不死生物直接被摧毁。' });
    if (newLevel === 6) features.push({ name: '引导神力 (×2)', description: '每短休引导神力次数提升至 2 次。' });
    if (newLevel === 8) features.push({ name: '摧毁不死生物 (CR 1) & 领域强化', description: '神圣打击或强效施法解锁。' });
    if (newLevel === 10) features.push({ name: '神圣干预', description: '祈求神明直接介入战场（d100 ≤ 牧师等级即成功）。' });
    if (newLevel === 18) features.push({ name: '引导神力 (×3)', description: '每短休引导神力次数提升至 3 次。' });
  } else if (classId === 'druid') {
    if (newLevel === 2) {
      features.push({ name: '荒野形态', description: '每短休 2 次变身为野兽，并选择你的德鲁伊结社。' });
      newResources.push({ name: '荒野形态', current: 2, max: 2, resetOn: 'short', actionCost: 'action', effectKind: 'wildShape', description: '变身为曾见过的野兽形态' });
    }
    if (newLevel === 4) features.push({ name: '荒野形态强化 (游泳)', description: '可变身为具有游泳速度的野兽（最高 CR 1/2）。' });
    if (newLevel === 8) features.push({ name: '荒野形态强化 (飞行)', description: '可变身为具有飞行速度的野兽（最高 CR 1）。' });
    if (newLevel === 18) features.push({ name: '野兽施法与永驻容颜', description: '荒野形态中也可自由施放德鲁伊法术。' });
    if (newLevel === 20) features.push({ name: '大德鲁伊', description: '荒野形态变为无限次数！' });
  } else if (classId === 'wizard') {
    if (newLevel === 2) features.push({ name: '奥术传统', description: '选择专精学派并解锁学派特性。' });
    if (newLevel === 5) features.push({ name: '解锁 3 环法术', description: '可抄录火球术、法术反制、加速术等核心法术。' });
    if (newLevel === 18) features.push({ name: '法术掌控', description: '指定 1 道 1 环与 1 道 2 环法术可无限免费施放。' });
    if (newLevel === 20) features.push({ name: '招牌法术', description: '2 道 3 环法术永久准备且每短休各免费施放 1 次。' });
  }

  if (unlocksAsiOrFeat) {
    features.push({ name: '属性值提升 (+2) 或 专长', description: '自选属性总计 +2（上限 20），或习得一项专长。' });
  }

  return {
    features,
    unlocksSubclass,
    unlocksAsiOrFeat,
    unlocksFightingStyle,
    fightingStyleClassId,
    expertiseChoicesCount,
    invocationChoicesCount,
    unlocksPactBoon,
    metamagicChoicesCount,
    maneuverChoicesCount,
    canSwapSpell,
    magicalSecretsCount,
    loreBonusSkillsCount,
    mysticArcanumLevel,
    favoredEnemyCount,
    favoredTerrainCount,
    monkSpeedIncrement,
    monkDiamondSoul,
    newResources,
  };
}

export function resolveClassIdByName(className: string): string {
  const map: Record<string, string> = {
    野蛮人: 'barbarian',
    吟游诗人: 'bard',
    牧师: 'cleric',
    德鲁伊: 'druid',
    战士: 'fighter',
    武僧: 'monk',
    圣武士: 'paladin',
    游侠: 'ranger',
    游荡者: 'rogue',
    术士: 'sorcerer',
    邪术师: 'warlock',
    法师: 'wizard',
  };
  return map[className] || 'fighter';
}

export function getExtraAttackCountForClassLevel(className: string, level: number): number {
  const id = resolveClassIdByName(className);
  if (id === 'fighter') {
    if (level >= 20) return 4;
    if (level >= 11) return 3;
    if (level >= 5) return 2;
    return 1;
  }
  if (['barbarian', 'paladin', 'ranger', 'monk'].includes(id) && level >= 5) {
    return 2;
  }
  return 1;
}

export function getBarbarianRageMax(level: number): number {
  if (level >= 20) return 99;
  if (level >= 17) return 6;
  if (level >= 12) return 5;
  if (level >= 6) return 4;
  if (level >= 3) return 3;
  return 2;
}

/**
 * Computes the primary class's individual level.
 * Compatible with BOTH `multiclassLevels` formats:
 * - Full list including primary class entry (as saved by LevelUpModal)
 * - Secondary-only list (legacy / unit test shorthand)
 */
export function getPrimaryClassLevel5e(
  character: Pick<CharacterSheet, 'level' | 'multiclassLevels'> & { className?: string }
): number {
  const entries = character.multiclassLevels || [];
  if (entries.length === 0) {
    return Math.max(1, Math.floor(character.level || 1));
  }
  if (character.className) {
    const primaryId = resolveClassIdByName(character.className);
    const matched = entries.find(
      (m) => m.className === character.className || resolveClassIdByName(m.className) === primaryId
    );
    if (matched) {
      return Math.max(1, Math.floor(matched.level || 1));
    }
  }
  const secSum = entries.reduce((sum, m) => sum + Math.max(0, Math.floor(m.level || 0)), 0);
  return Math.max(1, Math.floor(character.level || 1) - secSum);
}

/** PHB p.164 Multiclass Extra Attack: does NOT stack; returns highest granted by any single class */
export function getMulticlassExtraAttackCount5e(
  character: Pick<CharacterSheet, 'className' | 'level' | 'multiclassLevels'>
): number {
  const primaryLevel = getPrimaryClassLevel5e(character);
  let best = getExtraAttackCountForClassLevel(character.className, primaryLevel);
  for (const mc of character.multiclassLevels || []) {
    best = Math.max(best, getExtraAttackCountForClassLevel(mc.className, mc.level));
  }
  return best;
}

/** PHB p.164 Multiclassing Proficiencies Gained when taking 1st level in a new class */
export const MULTICLASS_PROFICIENCIES_5E: Record<string, string> = {
  野蛮人: '盾牌；简易武器、军用武器',
  吟游诗人: '轻甲；任选 1 项技能、1 种乐器',
  牧师: '轻甲、中甲、盾牌',
  德鲁伊: '轻甲、中甲、盾牌（非金属）',
  战士: '轻甲、中甲、盾牌；简易武器、军用武器',
  武僧: '简易武器、短剑',
  圣武士: '轻甲、中甲、盾牌；简易武器、军用武器',
  游侠: '轻甲、中甲、盾牌；简易武器、军用武器；任选 1 项游侠技能',
  游荡者: '轻甲；盗贼工具；任选 1 项游荡者技能',
  术士: '',
  邪术师: '轻甲；简易武器',
  法师: '',
};

export function getBardInspirationDie(level: number): number {
  if (level >= 15) return 12;
  if (level >= 10) return 10;
  if (level >= 5) return 8;
  return 6;
}

export function getMonkMartialArtsDie(level: number): number {
  if (level >= 17) return 10;
  if (level >= 11) return 8;
  if (level >= 5) return 6;
  return 4;
}

export function getCantripScalingMultiplier(level: number): number {
  if (level >= 17) return 4;
  if (level >= 11) return 3;
  if (level >= 5) return 2;
  return 1;
}

export interface SpellLearningQuota {
  cantrips: number;
  leveledSpells: number;
  note: string;
}

/**
 * Exact D&D 5e PHB quota for newly learned Cantrips & Leveled Spells at a given level (1 = creation, >=2 = level-up).
 */
export function getSpellLearningQuota(
  classId: string,
  level: number,
  subclass?: string
): SpellLearningQuota {
  if (level === 1) {
    if (classId === 'wizard') return { cantrips: 3, leveledSpells: 6, note: '1级法师起始：3 戏法 + 6 道 1环法术（法术书）' };
    if (classId === 'sorcerer') return { cantrips: 4, leveledSpells: 2, note: '1级术士起始：4 戏法 + 2 道 1环已知法术' };
    if (classId === 'warlock') return { cantrips: 2, leveledSpells: 2, note: '1级邪术师起始：2 戏法 + 2 道 1环已知法术' };
    if (classId === 'bard') return { cantrips: 2, leveledSpells: 4, note: '1级吟游诗人起始：2 戏法 + 4 道 1环已知法术' };
    if (classId === 'cleric') return { cantrips: 3, leveledSpells: 3, note: '1级牧师起始：3 戏法 + 预选 3 道 1环常用神术' };
    if (classId === 'druid') return { cantrips: 2, leveledSpells: 3, note: '1级德鲁伊起始：2 戏法 + 预选 3 道 1环常用自然法术' };
    return { cantrips: 0, leveledSpells: 0, note: '1级非施法职业' };
  }

  // Level-up quotas (Lv.2..20)
  if (classId === 'wizard') {
    const cantrips = level === 4 || level === 10 ? 1 : 0;
    return { cantrips, leveledSpells: 2, note: `法师每级抄录 2 道新法术${cantrips ? ' + 1 道新戏法' : ''}` };
  }
  if (classId === 'sorcerer') {
    const cantrips = level === 4 || level === 10 ? 1 : 0;
    const leveledSpells = level <= 11 || [13, 15, 17].includes(level) ? 1 : 0;
    return { cantrips, leveledSpells, note: `术士 Lv.${level}：+${leveledSpells} 已知法术${cantrips ? ' + 1 戏法' : ''}` };
  }
  if (classId === 'warlock') {
    const cantrips = level === 4 || level === 10 ? 1 : 0;
    const leveledSpells = level <= 9 || [11, 13, 15, 17, 19].includes(level) ? 1 : 0;
    return { cantrips, leveledSpells, note: `邪术师 Lv.${level}：+${leveledSpells} 已知法术${cantrips ? ' + 1 戏法' : ''}` };
  }
  if (classId === 'bard') {
    const cantrips = level === 4 || level === 10 ? 1 : 0;
    const leveledSpells = [10, 14, 18].includes(level) ? 2 : [12, 16, 19, 20].includes(level) ? 0 : 1;
    return { cantrips, leveledSpells, note: `吟游诗人 Lv.${level}：+${leveledSpells} 已知法术${cantrips ? ' + 1 戏法' : ''}` };
  }
  if (classId === 'cleric' || classId === 'druid') {
    const cantrips = level === 4 || level === 10 ? 1 : 0;
    return { cantrips, leveledSpells: 2, note: `准备施法者 Lv.${level}：可新增准备至多 2 道常用法术${cantrips ? ' + 1 戏法' : ''}` };
  }
  if (classId === 'paladin') {
    if (level < 2) return { cantrips: 0, leveledSpells: 0, note: '2级解锁圣武士施法' };
    return { cantrips: 0, leveledSpells: level === 2 ? 2 : 1, note: `圣武士 Lv.${level}：可新增准备 ${level === 2 ? 2 : 1} 道神术` };
  }
  if (classId === 'ranger') {
    if (level < 2) return { cantrips: 0, leveledSpells: 0, note: '2级解锁游侠施法' };
    const leveledSpells = level === 2 ? 2 : level % 2 === 1 ? 1 : 0;
    return { cantrips: 0, leveledSpells, note: `游侠 Lv.${level}：+${leveledSpells} 已知法术` };
  }
  if (
    (classId === 'fighter' && subclass === '奥法骑士') ||
    (classId === 'rogue' && subclass === '诡术师')
  ) {
    if (level === 3) return { cantrips: 2, leveledSpells: 3, note: '3级解锁施法：2 戏法 + 3 道 1环法术' };
    const cantrips = level === 10 ? 1 : 0;
    const leveledSpells = [4, 7, 8, 10, 11, 13, 14, 16, 19, 20].includes(level) ? 1 : 0;
    return { cantrips, leveledSpells, note: `三分之一施法 Lv.${level}：+${leveledSpells} 法术${cantrips ? ' + 1 戏法' : ''}` };
  }

  return { cantrips: 0, leveledSpells: 0, note: '非施法职业' };
}

export const ASI_ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
