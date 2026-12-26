import type { MemberRole } from './room.js';

export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';
export type LogKind = 'roll' | 'readAloud' | 'chat' | 'system' | 'handout' | 'concentration';

export interface DiceTermResult {
  sides: number;
  count: number;
  rolls: number[];
  kept: number[];
  dropped: number[];
  sign: 1 | -1;
}

export interface RollResult {
  expression: string;
  advantage: AdvantageMode;
  terms: DiceTermResult[];
  modifier: number;
  total: number;
  isCritSuccess: boolean;
  isCritFail: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  kind: LogKind;
  visibility: 'public' | 'dm';
  senderName: string;
  senderRole: MemberRole;
  title?: string;
  content?: string;
  roll?: RollResult;
  meta?: {
    isAttack?: boolean;
    attackIsRanged?: boolean;
    attackIsMelee?: boolean;
    isMagicalOrSilvered?: boolean;
    attackId?: string;
    isCritDamage?: boolean;
    concentrationDc?: number;
    targetClientId?: string;
    dcTarget?: number;
    dcSuccess?: boolean;
    hideDc?: boolean;
    isConcentrationSave?: boolean;
    checkRequestId?: string;
    onFailCondition?: string;
    onSuccessRemoveCondition?: string;
    // Target combat automation fields
    attackerCombatantId?: string;
    targetCombatantId?: string;
    targetCombatantIds?: string[];
    targetName?: string;
    attackHit?: boolean;
    attackRollTotal?: number;
    attackAutoCrit?: boolean;
    applyEffect?: 'damage' | 'heal' | 'save_damage' | 'save_only';
    damageType?: string;
    saveAbility?: string;
    saveDc?: number;
    saveHalfOnSuccess?: boolean;
    applyConditionOnFail?: string;
    saveBatchId?: string;
    pendingDamage?: number;
    damageModifierTag?: 'resistant' | 'immune' | 'vulnerable' | 'absorb';
    rangeNote?: string;
    conditionAdvNote?: string;
    critThreshold?: number;
    reliableMinRoll?: number;
    /** 5e Great Weapon Fighting: reroll 1 or 2 once on two-handed melee weapon damage dice */
    gwfReroll12?: boolean;
    /** V24: Sharpshooter / Sacred Flame ignores Half & Three-Quarters Cover AC/DEX bonuses */
    ignoreCover?: boolean;
    /** V24: Repelling Blast pushes target away on hit */
    repellingPushFt?: number;
    /** V24: Marks roll as a spellcast (breaks regular Invisibility) */
    isSpellCast?: boolean;
    pushDistanceFt?: number;
    lifestealActorId?: string;
    reduceMaxHp?: boolean;
    undoToken?: string;
    undone?: boolean;
  };
}
