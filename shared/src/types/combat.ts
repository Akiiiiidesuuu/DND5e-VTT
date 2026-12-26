import type { AbilityKey, DeathSavesState, WildShapeFormState } from './character.js';
import type { MonsterStatBlock, TurnEconomy } from './monster.js';

export type HealthTier = 'healthy' | 'injured' | 'bloodied' | 'critical' | 'dead';
export type CoverLevel = 'none' | 'half' | 'three_quarters';

export type ConditionTag =
  | '专注'
  | '倒地'
  | '中毒'
  | '隐形'
  | '眩晕'
  | '束缚'
  | '魅惑'
  | '恐慌'
  | '失明'
  | '麻痹'
  | '昏迷'
  | '力竭'
  | '回避'
  | '狂暴'
  | '被擒抱'
  | '妖火'
  | '祝福'
  | '灾祸'
  | '曳光';

export interface CustomBuff {
  id: string;
  name: string;
  polarity?: 'buff' | 'debuff';
  /** Auto-appended to attack roll expression, e.g. '+1d4', '+2', '-1d4' */
  attackBonusExpr?: string;
  /** Auto-appended to saving throw expression, e.g. '+1d4', '+2' */
  saveBonusExpr?: string;
  /** Auto-appended to ability/skill check expression, e.g. '+1d4', '+2' */
  checkBonusExpr?: string;
  /** Added to effective AC */
  acBonus?: number;
  /** Granted damage resistances (e.g. ['火焰', '钝击']) */
  resistances?: string[];
  /** Optional attack roll advantage/disadvantage override */
  attackAdvantage?: 'advantage' | 'disadvantage';
  /** Optional saving throw advantage/disadvantage override */
  saveAdvantage?: 'advantage' | 'disadvantage';
  /** Remaining rounds when durationMode === 'rounds' (decrements at start of bearer's turn) */
  durationRounds?: number | null;
  /** 'rounds' = auto-countdown; 'permanent' = manual removal; 'concentration' = caster concentration */
  durationMode: 'rounds' | 'permanent' | 'concentration';
  /** Optional freeform DM note */
  note?: string;
  /** Source label (e.g. 'DM', '牧师') */
  sourceName?: string;
}

export interface Combatant {
  id: string;
  name: string;
  type: 'pc' | 'npc' | 'monster';
  ownerClientId?: string;
  entityId?: string;
  initiative: number | null;
  initBonus: number;
  hp?: number;
  maxHp?: number;
  tempHp?: number;
  ac?: number;
  /** Temporary AC bonus such as Shield (+5), auto-cleared at start of combatant's next turn */
  tempAcBonus?: number;
  /** Remaining follow-up attacks granted by Monster Multiattack during the current turn */
  multiattackRemaining?: number;
  /** PHB p.202: true if combatant cast a Bonus Action spell this turn (limits Action spells to Cantrips) */
  bonusLeveledSpellCast?: boolean;
  /** True if combatant took the Disengage action this turn (immune to Opportunity Attacks) */
  disengaged?: boolean;
  /** True for Lv.7+ Rogue/Monk (Evasion: DEX save half-damage -> 0 on pass, half on fail) */
  hasEvasion?: boolean;
  /** Melee weapon reach in feet (5ft standard, 10ft for Reach/polearm weapons) */
  meleeReachFt?: number;
  /** Active Bardic Inspiration die granted by an ally Bard (6, 8, 10, or 12) */
  bardicInspirationDie?: number;
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
  damageAbsorption?: string[];
  conditionImmunities?: string[];
  magicResistance?: boolean;
  legendaryResistances?: { current: number; max: number };
  /** 5e Boss Legendary Action points (typically 3/3, resets at start of boss turn) */
  legendaryActions?: { current: number; max: number };
  /** 5e Cover level: half (+2 AC & DEX save), three_quarters (+5 AC & DEX save) */
  cover?: CoverLevel;
  /** 5e Exhaustion level 0..6 (auto applies check/speed/attack/save/maxHp penalties) */
  exhaustion?: number;
  /** Active concentration spell name (for auto-replace warning PHB p.203) */
  concentrationSpell?: string;
  healthTier: HealthTier;
  conditions: ConditionTag[];
  isHidden?: boolean;
  turnEconomy?: TurnEconomy;
  statBlock?: MonsterStatBlock;
  /** Action IDs currently expended and waiting for a start-of-turn 1d6 recharge roll */
  rechargingActions?: Record<string, boolean>;
  /** Live spell slot usage for spellcasting monsters/NPCs keyed by level (1..9) */
  monsterSpellSlots?: Record<number, { max: number; used: number }>;
  /** True when combatant took regeneration-suppressing damage (e.g. fire/acid for Troll) since last turn */
  regenSuppressed?: boolean;
  /** Active grapple source & escape DC when combatant has the '被擒抱' / '束缚' condition */
  grappledBy?: { combatantId?: string; name: string; escapeDc: number };
  /** Active Help action distraction on this target: grants Advantage to the next allied attack from `bySide` */
  helpedBy?: { combatantId: string; byName: string; bySide: 'party' | 'monster' };
  /** Stealth roll total while actively hidden (grants Unseen Attacker Advantage on next attack, cleared on attack) */
  hiddenStealth?: number;
  /** True when combatant took the Ready action this round (unlocks off-turn Reaction trigger) */
  readiedAction?: boolean;
  /** True when Barbarian/Berserker used Reckless Attack (attacks against them have Advantage until next turn) */
  recklessUntilNextTurn?: boolean;
  /** Server-authoritative PC death save progress (visible to DM in InitiativeTracker) */
  deathSaves?: DeathSavesState;
  /** Active Druid Wild Shape form synced to server for overflow damage, AC, speed & token sizing */
  wildShapeForm?: WildShapeFormState | null;
  /** Active concentration-linked debuffs/buffs cast by this combatant (auto-cleared when concentration breaks!) */
  concentrationLinks?: Array<{ targetCombatantId: string; condition: ConditionTag | '加速' }>;
  /** DM-granted or spell-granted custom buffs/debuffs with automated modifiers & round countdown */
  customBuffs?: CustomBuff[];
  /** V24: Distinguishes regular Invisibility (breaks on attack/spellcast) vs Greater Invisibility */
  invisibilityKind?: 'normal' | 'greater';
  /** V24: Sleep / Hypnotic Pattern targets wake up immediately upon taking damage */
  wakeOnDamage?: boolean;
  /** V24: Haste active (+2 AC, DEX save adv, +1 Action & 2x speed each turn; triggers 1-turn lethargy on drop) */
  hasteActive?: boolean;
  /** V24: 1-turn Lethargy after Haste ends (cannot move or take actions until after next turn) */
  hasteLethargy?: boolean;
  /** V24: Chill Touch prevents HP healing until start of caster's/target's next turn */
  noHealUntilNextTurn?: boolean;
  /** V24: Vicious Mockery imposes Disadvantage on the target's next attack roll */
  nextAttackDisadvantage?: boolean;
  /** V24: Armor of Agathys cold recoil damage while Temp HP > 0 */
  armorOfAgathys?: { coldDamage: number };
  /** V24: Bear Totem Barbarian Rage grants resistance to ALL damage except Psychic */
  bearTotemRage?: boolean;
  /** V24: End-of-turn automatic repeat saving throws (Hold Person/Monster, Sunburst, Menacing Attack, etc.) */
  endOfTurnSaves?: Array<{
    condition: ConditionTag;
    saveAbility: AbilityKey;
    saveDc: number;
    sourceName: string;
  }>;
}

export type ReactionSpellKind =
  | 'shield'
  | 'absorb_elements'
  | 'hellish_rebuke'
  | 'counterspell'
  | 'uncanny_dodge'
  | 'deflect_missiles'
  | 'bm_parry'
  | 'bm_riposte';

export interface ReactionSpellWindow {
  id: string;
  triggerKind: 'attack_hit' | 'attack_miss' | 'elemental_damage' | 'damage_taken' | 'enemy_spell' | 'magic_missile';
  /** Who should see this reaction window: 'PL' (default) or 'DM' (for spellcasting monsters with Shield) */
  targetRole?: 'PL' | 'DM';
  targetClientId?: string;
  targetCombatantId?: string;
  targetName?: string;
  attackerCombatantId?: string;
  attackerName: string;
  attackRollTotal?: number;
  targetAcBefore?: number;
  attackIsRanged?: boolean;
  attackIsMelee?: boolean;
  isCritHit?: boolean;
  damageAmount?: number;
  damageType?: string;
  spellName?: string;
  spellLevel?: number;
  eligibleSpells: ReactionSpellKind[];
  createdAt: number;
}

export interface OpportunityAttackWindow {
  id: string;
  moverCombatantId: string;
  moverName: string;
  eligibleCombatantIds: string[];
  createdAt: number;
}

export interface CombatState {
  round: number;
  activeTurnIndex: number;
  combatants: Combatant[];
}
