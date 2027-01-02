import type { AbilityKey, DeathSavesState, WildShapeFormState } from './character.js';
import type { MonsterStatBlock, TurnEconomy } from './monster.js';

export type HealthTier = 'healthy' | 'injured' | 'bloodied' | 'critical' | 'dead';
export type CoverLevel = 'none' | 'half' | 'three_quarters' | 'total';
/** V27: Unit Faction / Attitude ('ally' = party friendly, 'neutral' = non-hostile bystander until provoked, 'hostile' = enemy, 'third_party' = hostile to both) */
export type FactionType = 'ally' | 'neutral' | 'hostile' | 'third_party';

export const FACTION_META: Record<
  FactionType,
  { label: string; emoji: string; badgeClass: string; tokenBorderClass: string }
> = {
  ally: {
    label: '友方',
    emoji: '🟢',
    badgeClass: 'border-emerald-500/50 bg-emerald-950/70 text-emerald-200',
    tokenBorderClass: 'border-emerald-400',
  },
  neutral: {
    label: '中立',
    emoji: '🟡',
    badgeClass: 'border-amber-400/55 bg-amber-950/70 text-amber-200',
    tokenBorderClass: 'border-amber-300',
  },
  hostile: {
    label: '敌对',
    emoji: '🔴',
    badgeClass: 'border-rose-500/55 bg-crimson-950/80 text-rose-200',
    tokenBorderClass: 'border-rose-400',
  },
  third_party: {
    label: '第三方',
    emoji: '🟣',
    badgeClass: 'border-purple-400/55 bg-purple-950/75 text-purple-200',
    tokenBorderClass: 'border-purple-400',
  },
};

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
  | '耳聋'
  | '麻痹'
  | '石化'
  | '失能'
  | '昏迷'
  | '力竭'
  | '回避'
  | '狂暴'
  | '被擒抱'
  | '妖火'
  | '祝福'
  | '灾祸'
  | '曳光'
  | '受惊'
  | '沉默';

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
  /** V26.1: DM DIY damage vulnerabilities (e.g. ['雷鸣', '闪电']; automatically resolved per PHB p.197 against innate resistances/immunities) */
  vulnerabilities?: string[];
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
  /** V27: Dynamic Faction / Attitude (defaults: pc -> 'ally', npc -> 'neutral', monster -> 'hostile') */
  faction?: FactionType;
  /** V27: Optional group tag (e.g. '城镇卫兵', '散塔林会') for one-click group hostility switching */
  factionGroup?: string;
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
  /** PHB p.202: true if combatant cast a 1st+ level Action spell this turn (forbids Bonus Action spells) */
  actionLeveledSpellCast?: boolean;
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
  /** V25: Custom trigger text for Ready action (PHB p.193) */
  readiedTrigger?: string;
  /** V25: Leveled spell readied (slot already spent & holding concentration) */
  readiedSpellId?: string;
  readiedSpellLevel?: number;
  /** V25: Surprise flag (PHB p.189: cannot move/act/react until end of first turn) */
  surprised?: boolean;
  /** V25: Knocked out non-lethally (0 HP unconscious & stable instead of dead) */
  knockedOut?: boolean;
  /** V25: Banished to another plane (temporarily skipped & untargetable until concentration ends) */
  banished?: boolean;
  /** V25: Active Help action aiding an ally's next ability/skill check with Advantage */
  helpedCheckBy?: { combatantId: string; byName: string };
  /** V25: Fear source (cannot willingly move closer to visible source) */
  frightenedBy?: { combatantId: string; name: string };
  /** V25: Charm source (cannot target charmer with attacks/harmful spells) */
  charmedBy?: { combatantId: string; name: string };
  /** V25: Absorb Elements elemental resistance lasting until start of caster's next turn */
  absorbElementsResistance?: string;
  /** V25: Active Spiritual Weapon state (subsequent turns attack with Bonus Action without spending another slot!) */
  spiritualWeaponActive?: {
    castLevel: number;
    damageExpr: string;
    remainingRounds: number;
  };
  /** V25: Slow spell active (-2 AC, -2 DEX save, half speed, no reactions, action OR bonus action only) */
  slowedActive?: boolean;
  /** V25: Paladin Aura of Protection / Courage broadcast metadata for allies within 10ft/30ft */
  paladinAura?: {
    saveBonus: number;
    radiusFt: number;
    courageImmuneFear?: boolean;
  };
  /** V25: Barbarian Lv.11 Relentless Rage progressive DC (starts at 10, +5 each save until rest) */
  relentlessRageDc?: number;
  /** V25: Base maxHp before Exhaustion Lv.4 halving so clearing exhaustion restores original maxHp */
  baseMaxHpBeforeExhaustion?: number;
  /** V25: True if PC has Protection fighting style + shield or Sentinel feat (for server reaction triggers) */
  hasProtectionStyle?: boolean;
  hasSentinelFeat?: boolean;
  hasPamFeat?: boolean;
  hasHeavyArmorMaster?: boolean;
  hasMobileFeat?: boolean;
  hasShieldMasterFeat?: boolean;
  isBarbarian11Plus?: boolean;
  /** V28: Targets attacked in melee this turn by a PC with Mobile feat (cannot make OA against mover) */
  mobileAttackedTargetIds?: string[];
  /** V28: True when combatant took Dash this turn (for Mobile feat ignore difficult terrain) */
  dashedThisTurn?: boolean;
  /** V28: Basilisk/Medusa 2-stage petrification tracker (1 = Restrained, 2 = Petrified) */
  petrificationStage?: number;
  /** V28: Water Elemental Freeze (-20ft speed until end of next turn after taking Cold damage) */
  waterElementalFrozen?: boolean;
  /** True when Barbarian/Berserker used Reckless Attack (attacks against them have Advantage until next turn) */
  recklessUntilNextTurn?: boolean;
  /** Server-authoritative PC death save progress (visible to DM in InitiativeTracker) */
  deathSaves?: DeathSavesState;
  /** Active Druid Wild Shape form synced to server for overflow damage, AC, speed & token sizing */
  wildShapeForm?: WildShapeFormState | null;
  /** Active concentration-linked debuffs/buffs cast by this combatant (auto-cleared when concentration breaks!) */
  concentrationLinks?: Array<{
    targetCombatantId: string;
    condition: ConditionTag | '加速' | '信仰护盾' | '缓慢' | '放逐' | '变形' | '场地' | '行动无踪' | '力墙' | '飞行术' | '召唤';
    hazardZoneId?: string;
    wallIds?: string[];
    summonedTokenIds?: string[];
  }>;
  /** Tracks once-per-turn hazard zone triggers keyed by zoneId -> `${round}:${activeTurnIndex}` */
  hazardZoneTriggeredTurn?: Record<string, string>;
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
  /** V26 Tier-3: Swallowed by a huge creature (Blinded, Restrained, Total Cover from outside, start-of-turn acid) */
  swallowedBy?: {
    combatantId: string;
    name: string;
    acidDamageExpr: string;
    acidDamageType: string;
    escapeDamageThreshold: number;
    conSaveDc: number;
    damageDealtThisTurn: number;
  };
}

export type ReactionSpellKind =
  | 'shield'
  | 'absorb_elements'
  | 'hellish_rebuke'
  | 'counterspell'
  | 'uncanny_dodge'
  | 'deflect_missiles'
  | 'bm_parry'
  | 'bm_riposte'
  | 'protection'
  | 'sentinel_strike'
  | 'feather_fall'
  | 'monster_parry'
  | 'shield_master_evade';

export interface ReactionSpellWindow {
  id: string;
  triggerKind:
    | 'attack_hit'
    | 'attack_miss'
    | 'elemental_damage'
    | 'damage_taken'
    | 'enemy_spell'
    | 'magic_missile'
    | 'ally_attacked';
  /** Who should see this reaction window: 'PL' (default) or 'DM' (for spellcasting monsters with Shield) */
  targetRole?: 'PL' | 'DM';
  targetClientId?: string;
  targetCombatantId?: string;
  targetName?: string;
  attackerCombatantId?: string;
  attackerName: string;
  attackRollTotal?: number;
  /** Real attack roll bonus (for Protection style reroll & accurate re-evaluation) */
  attackBonus?: number;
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

export interface LairActionConfig {
  enabled: boolean;
  name: string;
  description?: string;
  /** Triggered every round at Initiative 20 (losing ties) */
  lastTriggeredRound?: number;
  /** Optional structured 5e save/damage parameters for 1-click Lair Action execution */
  saveAbility?: AbilityKey;
  saveDc?: number;
  damageExpr?: string;
  damageType?: string;
  saveHalfOnSuccess?: boolean;
  applyConditionOnFail?: ConditionTag;
}

export interface CombatState {
  round: number;
  activeTurnIndex: number;
  /** True once combat has started (keeps PL UI in "第 N 轮" even if current active combatant is hidden!) */
  inCombat?: boolean;
  combatants: Combatant[];
  /** V26 Tier-3: Boss Lair Action triggered at Initiative 20 each round */
  lairAction?: LairActionConfig;
}
