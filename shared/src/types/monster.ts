import type { AbilityKey, SkillKey, SpellTargetSpec } from './character.js';

export type ActionCostType = 'action' | 'bonus' | 'reaction' | 'free';

export interface MonsterAction {
  id: string;
  name: string;
  actionCost: ActionCostType;
  attackBonus?: number;
  damageExpr?: string;
  damageType?: string;
  range?: string;
  saveAbility?: AbilityKey;
  saveDc?: number;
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

export interface MonsterStatBlock {
  id: string;
  name: string;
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
  senses?: string;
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
