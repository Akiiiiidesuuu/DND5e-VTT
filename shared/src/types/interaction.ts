import type { AbilityKey, SkillKey } from './character.js';
import type { ConditionTag } from './combat.js';

export type CheckKind = 'skill' | 'save' | 'ability';

export interface CheckRequestPayload {
  id: string;
  createdAt: number;
  requestedBy: string;
  targetClientIds: string[] | 'all';
  checkKind: CheckKind;
  skillKey?: SkillKey;
  abilityKey?: AbilityKey;
  label: string;
  dc?: number;
  hideDc?: boolean;
  reason?: string;
  onFailCondition?: ConditionTag;
  onSuccessRemoveCondition?: ConditionTag;
  // Auto-resolution linkage for Save-First & AoE spells / Monster Breaths / Contested checks
  combatantId?: string;
  saveBatchId?: string;
  pendingDamage?: number;
  damageType?: string;
  saveHalfOnSuccess?: boolean;
  effectName?: string;
  contestedSkillOptions?: ('athletics' | 'acrobatics')[];
  /** V26 Tier-3: Blind roll (result & pass/fail sent ONLY to DM channel, hidden from PL) */
  isBlindRoll?: boolean;
  /** V26 Tier-3: Linked GroupCheckState ID */
  groupCheckId?: string;
}

export interface MapPingPayload {
  id: string;
  x: number;
  y: number;
  senderName: string;
  color: string;
  timestamp: number;
}

/** V27: DM-only prompt when a PL attacks a Neutral NPC/creature */
export interface NeutralProvocationPrompt {
  id: string;
  attackerName: string;
  attackerClientId?: string;
  targetCombatantId?: string;
  targetTokenId?: string;
  targetName: string;
  factionGroup?: string;
  actionName?: string;
  createdAt: number;
}

/** V27: DM-only prompt when a PC token enters an armed hidden trap */
export interface TrapTriggerPrompt {
  id: string;
  trapId: string;
  trapName: string;
  victimCombatantId?: string;
  victimTokenId: string;
  victimName: string;
  passivePerception: number;
  detectDc: number;
  passiveDetected: boolean;
  saveAbility?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  saveDc?: number;
  damageExpr?: string;
  damageType?: string;
  createdAt: number;
}
