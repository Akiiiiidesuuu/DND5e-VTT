import type { ActionCostType, MonsterAction } from './monster.js';
import type { CustomBuff } from './combat.js';

export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type ProficiencyLevel = 0 | 1 | 2; // 0: 未熟练, 1: 熟练(+PB), 2: 专精(+2*PB)
export type HitDieSize = 6 | 8 | 10 | 12;

export type SkillKey =
  | 'acrobatics'
  | 'animalHandling'
  | 'arcana'
  | 'athletics'
  | 'deception'
  | 'history'
  | 'insight'
  | 'intimidation'
  | 'investigation'
  | 'medicine'
  | 'nature'
  | 'perception'
  | 'performance'
  | 'persuasion'
  | 'religion'
  | 'sleightOfHand'
  | 'stealth'
  | 'survival';

export type SpellLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface SpellSlotState {
  max: number;
  used: number;
}

export interface ClassResource {
  id: string;
  name: string;
  current: number;
  max: number;
  resetOn: 'short' | 'long';
  actionCost?: ActionCostType;
  effectKind?:
    | 'secondWind'
    | 'actionSurge'
    | 'rage'
    | 'bardicInspiration'
    | 'channelDivinity'
    | 'wildShape'
    | 'layOnHands'
    | 'ki'
    | 'sorceryPoints'
    | 'arcaneRecovery'
    | 'custom';
  description?: string;
}

export type TargetMode5e = 'self' | 'single' | 'multi' | 'aoe';
export type TargetDisposition5e = 'ally' | 'ally_other' | 'enemy' | 'any' | 'self';
export type AoeShape5e = 'sphere' | 'cone' | 'cube' | 'aura' | 'line';

export interface SpellComponents5e {
  v?: boolean;
  s?: boolean;
  m?: string;
  materialCostGp?: number;
  materialConsumed?: boolean;
}

export interface SpellTargetSpec {
  mode: TargetMode5e;
  /** Faction constraint: ally (PC/NPC incl. self), ally_other (excl. self), enemy, self, or any */
  targetDisposition?: TargetDisposition5e;
  /** For 'multi': max distinct targets (e.g. Bless = 3, Hold Person = 1 + upcast) */
  maxTargets?: number;
  /** For 'aoe': geometric shape */
  aoeShape?: AoeShape5e;
  /** For 'aoe': radius (sphere/aura), length (cone/line), or side length (cube) in feet */
  aoeSizeFt?: number;
  /** For 'line' AoE: width in feet (default 5ft, e.g. Lightning Bolt 100×5ft) */
  aoeWidthFt?: number;
  /** For 'aoe': whether origin is anchored at caster ('self') or any point within range ('point') */
  aoeOrigin?: 'self' | 'point';
  /** For multi-beam / multi-dart spells (Scorching Ray, Eldritch Blast, Magic Missile) */
  strikeCount?: number;
  /** For 'multi' spells that require targets to be within N ft of each other (e.g. Hold Person 30ft) */
  interTargetMaxFt?: number;
}

export interface CharacterSpell {
  id: string;
  name: string;
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; // 0 = 戏法
  actionCost: ActionCostType;
  concentration?: boolean;
  attackType?: 'spell' | 'save' | 'heal' | 'utility';
  saveAbility?: AbilityKey;
  saveHalfOnSuccess?: boolean;
  applyConditionOnFail?: string;
  damageExpr?: string;
  damageType?: string;
  /** True for spells like Spiritual Weapon that add spellcasting modifier to damage */
  addSpellModToDamage?: boolean;
  /** True for mark/buff spells (Hex, Hunter's Mark, Guidance) that should NOT deal immediate damage on cast */
  isMarkBuff?: boolean;
  /** V25: Ritual casting (+10 min, no spell slot) */
  ritual?: boolean;
  /** V25: Prepared flag for Prepared Casters (undefined treated as prepared for legacy compatibility) */
  prepared?: boolean;
  /** V25: Spell components (V/S/M & costly materials) */
  components?: SpellComponents5e;
  targetSpec?: SpellTargetSpec;
  range?: string;
  summary: string;
}

export type FeatureTriggerMode =
  | 'on_hit'
  | 'on_miss'
  | 'strike_queue'
  | 'self_buff'
  | 'target_debuff'
  | 'aoe_save'
  | 'utility';

export interface CharacterFeatureAction {
  id: string;
  name: string;
  actionCost: ActionCostType;
  triggerMode?: FeatureTriggerMode;
  strikeCount?: number;
  isUnarmedStrike?: boolean;
  /** True for Monk Martial Arts / Flurry of Blows: requires taking Attack action this turn first */
  requiresAttackActionThisTurn?: boolean;
  /** Target faction constraint */
  targetDisposition?: TargetDisposition5e;
  rangeFt?: number;
  aoeRadiusFt?: number;
  resourceNameMatch?: string;
  resourceCost?: number;
  spellSlotLevel?: SpellLevel;
  rollExpr?: string; // supports placeholders: LVL, DEX, STR, WIS, CHA, BARD_DIE, SUP_DIE
  rollLabel?: string;
  damageType?: string;
  saveAbility?: AbilityKey;
  saveDcBasis?: AbilityKey | 'maxStrDex' | 'spell';
  saveEffect?: string;
  grantMovement?: boolean;
  triggerWeaponAttack?: boolean;
  summary: string;
}

export type WeaponProperty =
  | 'finesse'
  | 'two-handed'
  | 'versatile'
  | 'light'
  | 'heavy'
  | 'reach'
  | 'thrown'
  | 'ammunition'
  | 'loading';

export interface CharacterAttack {
  id: string;
  name: string;
  attackType: 'melee' | 'ranged' | 'spell';
  actionCost?: ActionCostType;
  ability: AbilityKey | 'spell';
  proficient: boolean;
  extraAtkBonus: number;
  damageExpr: string; // e.g. "1d8" or "2d6+1"
  addAbilityToDamage: boolean;
  damageType: string; // e.g. "挥砍", "火焰"
  /** Normal reach/range in feet (5ft melee, 10ft reach, 80ft shortbow, 120ft firebolt, etc.) */
  rangeFt?: number;
  /** Long range in feet for ranged weapons (causes Disadvantage beyond normal range) */
  longRangeFt?: number;
  /** 5e PHB p.146 weapon properties (finesse, two-handed, versatile, light, heavy, reach, thrown, etc.) */
  weaponProperties?: WeaponProperty[];
  /** Two-handed damage die for Versatile weapons (e.g. Longsword '1d10', Quarterstaff '1d8') */
  versatileDamageExpr?: string;
  /** Active grip mode for Versatile weapons ('one-handed' | 'two-handed') */
  gripMode?: 'one-handed' | 'two-handed';
  /** Manual STR/DEX override for Finesse weapons (auto-picks higher modifier if unset) */
  finesseAbilityOverride?: 'str' | 'dex';
  /** True when generated as an off-hand Two-Weapon Fighting bonus attack */
  isOffhand?: boolean;
  /** Linked InventoryItem.id when derived from an equipped weapon */
  sourceItemId?: string;
}

export type EquipmentSlot =
  | 'armor'
  | 'shield'
  | 'mainhand'
  | 'offhand'
  | 'ring'
  | 'cloak'
  | 'amulet'
  | 'boots'
  | 'other';

export type ItemKind = 'weapon' | 'armor' | 'shield' | 'wondrous' | 'consumable' | 'gear';

export interface SpellScrollData {
  spellId: string;
  spellName: string;
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  /** Fixed DMG p.200 Spell Save DC */
  saveDc: number;
  /** Fixed DMG p.200 Spell Attack Bonus */
  attackBonus: number;
  /** SRD class IDs whose spell list contains this spell */
  classes: string[];
}

export interface ConsumableItemEffect {
  effectType: 'heal' | 'cure_poison' | 'damage_throw' | 'stabilize' | 'temp_hp' | 'save_condition' | 'spell_scroll';
  diceExpr?: string;
  damageType?: string;
  rangeFt?: number;
  saveAbility?: AbilityKey;
  saveDc?: number;
  applyConditionOnFail?: string;
  targetDisposition?: 'self' | 'ally' | 'enemy' | 'any';
  /** True for potions that can be drunk as Bonus Action under BG3/2024 house rule */
  isPotion?: boolean;
  /** If set (e.g. ['不死', '邪魔']), damage only applies to matching creature types (e.g. Holy Water) */
  effectiveVsTypes?: string[];
}

export interface InventoryItem {
  id: string;
  name: string;
  kind: ItemKind;
  slot?: EquipmentSlot;
  equipped?: boolean;
  requiresAttunement?: boolean;
  attuned?: boolean;
  quantity: number;
  summary: string;
  armorBaseAc?: number;
  armorCategory?: 'light' | 'medium' | 'heavy' | 'shield';
  /** Heavy armor STR requirement (PHB p.144: -10ft speed if STR < strengthReq, Dwarf exempt) */
  strengthReq?: number;
  stealthDisadvantage?: boolean;
  acBonus?: number;
  saveBonus?: number;
  speedBonus?: number;
  resistances?: string[];
  linkedAttack?: Omit<CharacterAttack, 'id'>;
  consumableEffect?: ConsumableItemEffect;
  /** Present for 5e Spell Scrolls (DMG p.200) */
  spellScroll?: SpellScrollData;
  /** V25: Single-unit item weight in pounds (lb) for 5e Encumbrance (STR × 15 lb) */
  weightLb?: number;
  /** V25: Magic item charges (e.g. Wand of Fireballs 7/7, recharge '1d6+1' at dawn/long rest) */
  charges?: {
    current: number;
    max: number;
    rechargeExpr?: string;
    spellId?: string;
    spellName?: string;
    castLevel?: SpellLevel;
  };
}

export interface DeathSavesState {
  successes: number;
  failures: number;
  stable: boolean;
}

export interface WildShapeFormState {
  beastId: string;
  name: string;
  cr: string;
  hp: number;
  maxHp: number;
  ac: number;
  speed: number;
  sizeInCells: 1 | 2;
  abilities: { str: number; dex: number; con: number };
  traits: Array<{ name: string; description: string }>;
  actions: MonsterAction[];
}

export interface CharacterSheet {
  /** Schema version for backwards-compatible save migration (current: 2) */
  schemaVersion?: number;
  id: string;
  name: string;
  race: string;
  /** V25: Optional subrace name (e.g. '变体人类', '木精灵', '丘陵矮人', '敦实半身人') */
  subrace?: string;
  /** V25: Optional Dragonborn draconic ancestry element (e.g. '火焰', '寒冷', '闪电', '强酸', '毒素') */
  dragonAncestry?: string;
  className: string;
  subclass?: string;
  level: number;
  /** V25: Optional secondary classes for Multiclassing (PHB p.163) */
  multiclassLevels?: Array<{
    className: string;
    level: number;
    subclass?: string;
    hitDie: HitDieSize;
  }>;
  background: string;
  alignment: string;
  hitDie: HitDieSize;
  hitDice: {
    current: number;
    max: number;
  };
  /** Optional per-die-size hit dice pool for multiclassed characters (backwards-compatible) */
  hitDiceBySize?: Partial<Record<HitDieSize, { current: number; max: number }>>;
  hp: {
    current: number;
    max: number;
    temp: number;
  };
  ac: number;
  /** Temporary AC bonus (e.g. Shield +5), auto-cleared at start of next turn */
  tempAcBonus?: number;
  speed: number;
  initBonusOverride: number | null;
  proficiencyBonusOverride: number | null;
  spellcastingAbility: AbilityKey | null;
  abilities: Record<AbilityKey, number>;
  savingThrows: Record<AbilityKey, ProficiencyLevel>;
  skills: Record<SkillKey, ProficiencyLevel>;
  spellSlots: Record<SpellLevel, SpellSlotState>;
  pactSlots: {
    level: number;
    max: number;
    used: number;
  };
  resources: ClassResource[];
  attacks: CharacterAttack[];
  knownSpells: CharacterSpell[];
  featureActions: CharacterFeatureAction[];
  currency: {
    cp: number;
    sp: number;
    ep: number;
    gp: number;
    pp: number;
  };
  deathSaves: DeathSavesState;
  inspiration: boolean;
  concentrating: boolean;
  concentrationSpell: string;
  conditions: string[];
  /** 5e Exhaustion level 0..6 */
  exhaustion?: number;
  /** Half-Orc Relentless Endurance (1/long rest): true if already triggered since last long rest */
  relentlessEnduranceUsed?: boolean;
  /** V25: Wizard Arcane Recovery / Land Druid Natural Recovery (1/long rest, used during Short Rest) */
  arcaneRecoveryUsed?: boolean;
  /** Structured equipment & battle consumables backpack */
  inventory?: InventoryItem[];
  /** True once PL completes Character Builder (locks race/class/subclass/background/alignment in 5e rule mode) */
  createdLocked?: boolean;
  /** Active Druid Wild Shape beast form (temporary beast HP pool, beast AC/speed/attacks; overflow damage hits real HP) */
  wildShapeForm?: WildShapeFormState | null;
  /** Active custom buffs/debuffs synced from DM/server */
  customBuffs?: CustomBuff[];
  proficienciesText: string;
  equipment: string;
  featuresAndNotes: string;
  updatedAt: number;
}
