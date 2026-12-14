import type { MonsterStatBlock, TurnEconomy } from './monster.js';

export type HealthTier = 'healthy' | 'injured' | 'bloodied' | 'critical' | 'dead';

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
  | '被擒抱';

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
  healthTier: HealthTier;
  conditions: ConditionTag[];
  isHidden?: boolean;
  turnEconomy?: TurnEconomy;
  statBlock?: MonsterStatBlock;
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
