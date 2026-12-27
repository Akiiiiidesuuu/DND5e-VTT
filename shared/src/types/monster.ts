import type { AbilityKey, SkillKey, SpellTargetSpec } from './character.js';

export type ActionCostType = 'action' | 'bonus' | 'reaction' | 'free';

export type MonsterCategory =
  | '野兽'
  | '类人'
  | '不死生物'
  | '怪兽'
  | '泥怪与构装'
  | '巨人'
  | '邪魔与精类'
  | '元素与异怪'
  | '龙类'
  | 'NPC';

export interface MonsterAction {
  id: string;
  name: string;
  actionCost: ActionCostType;
  attackBonus?: number;
  damageExpr?: string;
  damageType?: string;
  /** Secondary elemental/poison damage rolled alongside primary attack (e.g. Dragon Bite +1d6 Fire, Balor Sword +3d8 Lightning) */
  bonusDamageExpr?: string;
  bonusDamageType?: string;
  /** True if attacker heals HP equal to bonus/necrotic damage dealt (e.g. Vampire Spawn Bite) */
  lifesteal?: 'all' | 'bonus';
  /** True if failed saving throw also reduces target's max HP by the damage dealt (e.g. Wight Life Drain, Succubus Draining Kiss) */
  reduceMaxHpOnFail?: boolean;
  /** Forced map movement on failed save: positive = push away (Air Elemental 20ft), negative = pull toward (Balor Whip -25ft) */
  forcedMoveFt?: number;
  /** Self-applied conditions on use (e.g. Imp Invisibility -> ['隐形', '专注']) */
  applySelfConditions?: string[];
  /** Bonus movement speed granted on use (e.g. Orc Aggressive +30ft, Gnoll Rampage +15ft, Misty Step +30ft) */
  grantMoveFt?: number;
  /** Grants Disengage (OA immunity) for the rest of this turn (e.g. Nimble Escape, Misty Step) */
  grantDisengage?: boolean;
  range?: string;
  saveAbility?: AbilityKey;
  saveDc?: number;
  /** Whether a successful save halves damage (default true for damage saves) */
  saveHalfOnSuccess?: boolean;
  /** Condition applied to target when saving throw fails (e.g. '倒地', '麻痹', '中毒', '恐慌') */
  applyConditionOnFail?: string;
  /** Condition automatically applied on hit without a save (e.g. Mimic adhesive '被擒抱', Giant Constrictor '束缚') */
  autoApplyConditionOnHit?: string;
  /** Extra damage rolled on a failed on-hit secondary save (e.g. Giant Spider/Assassin CON save for extra poison) */
  extraSaveDamageExpr?: string;
  extraSaveDamageType?: string;
  /** Healing formula for NPC/monster healing spells (e.g. Cure Wounds '1d8+3') */
  healingExpr?: string;
  /** Temporary AC bonus reaction (e.g. Parry +2, Shield +5) */
  tempAcBonus?: number;
  /** Auto-hit spell without attack roll (e.g. Magic Missile) */
  isAutoHit?: boolean;
  /** Recharge roll minimum on 1d6 at start of monster's turn (e.g. 5 for Recharge 5-6, 4 for 4-6) */
  rechargeMin?: number;
  /** Spell slot level consumed when casting (0 = cantrip, 1-9 = leveled slot) */
  spellLevel?: number;
  /** For Multiattack actions: number of weapon attacks granted this turn */
  multiattackCount?: number;
  /** Explicit 5e target / AoE geometry specification (e.g. 30ft Cone Fire Breath) */
  targetSpec?: SpellTargetSpec;
  description?: string;
}

export interface MonsterTrait {
  name: string;
  description: string;
}

export interface MonsterRegenerationRule {
  amount: number;
  /** Damage types that suppress regeneration until end of monster's next turn (e.g. ['火焰', '强酸']) */
  suppressedBy: string[];
  /** True for creatures like Troll (MM p.291) that die ONLY if they start their turn at 0 HP without regenerating */
  revivesAtZero?: boolean;
}

export interface MonsterStatBlock {
  id: string;
  name: string;
  englishName?: string;
  category?: MonsterCategory;
  role?: 'Monster' | 'NPC';
  sizeInCells?: number;
  cr: string;
  sizeAndType: string;
  ac: number;
  hp: number;
  speed: number;
  initBonus: number;
  abilities: Record<AbilityKey, number>;
  savingThrows?: Partial<Record<AbilityKey, number>>;
  skills?: Array<{ key: SkillKey; label: string; bonus: number }>;
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
  /** Damage types that HEAL the creature instead of harming it (e.g. Flesh Golem ['闪电'], Iron Golem ['火焰']) */
  damageAbsorption?: string[];
  /** Conditions the creature is completely immune to (e.g. ['中毒', '魅惑', '恐慌', '麻痹']) */
  conditionImmunities?: string[];
  /** Magic Resistance: automatic advantage on saving throws against spells and magical effects */
  magicResistance?: boolean;
  /** Evasion (e.g. Assassin): DEX save half-damage becomes 0 on pass, half on fail */
  hasEvasion?: boolean;
  /** Legendary Resistance uses per day (e.g. 3 for Lich / Adult Red Dragon) */
  legendaryResistancesMax?: number;
  /** Legendary Action points per round (e.g. 3 for Lich / Adult Red Dragon / Vampire) */
  legendaryActionsMax?: number;
  /** Structured off-turn Legendary Actions available at end of another creature's turn */
  legendaryActions?: Array<MonsterAction & { legendaryCost: number }>;
  /** Death Burst triggered automatically when creature drops to 0 HP (e.g. Balor Death Throes) */
  deathBurst?: {
    name: string;
    radiusFt: number;
    saveAbility: AbilityKey;
    saveDc: number;
    damageExpr: string;
    damageType: string;
  };
  senses?: string;
  /** Spell slots available to spellcasting monsters/NPCs keyed by spell level (1..9) */
  spellSlots?: Record<number, number>;
  spellSaveDc?: number;
  spellAttackBonus?: number;
  /** Automatic start-of-turn HP regeneration (e.g. Troll, Vampire Spawn) */
  regeneration?: MonsterRegenerationRule;
  /** Undead Fortitude (e.g. Zombie): CON save DC = 5 + dmg to drop to 1 HP instead of 0 */
  undeadFortitude?: boolean;
  traits: MonsterTrait[];
  actions: MonsterAction[];
}

export interface TurnEconomy {
  actions: number;
  maxActions: number;
  bonusActions: number;
  maxBonusActions: number;
  reactions: number;
  maxReactions: number;
  movementRemaining: number;
  maxMovement: number;
}
