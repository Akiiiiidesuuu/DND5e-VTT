import type { MemberRole } from './room.js';

export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';
export type LogKind = 'roll' | 'readAloud' | 'chat' | 'system' | 'handout' | 'concentration';

export interface DiceTermResult {
  sides: number;
  count: number;
  rolls: number[];
  kept: number[];
  dropped: number[];
  rerolled?: number[];
  damageType?: string;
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
  /** Optional damage breakdown grouped by [damageType] tags, e.g. { 挥砍: 7, 火焰: 4 } */
  breakdownByType?: Record<string, number>;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  kind: LogKind;
  visibility: 'public' | 'dm' | 'private';
  /** For visibility === 'private', the PL clientIds allowed to view this entry alongside DM */
  visibleToClientIds?: string[];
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
    /** V25: Non-lethal melee knockout (PHB p.198): drops creature to 0 HP unconscious & stable instead of dead */
    nonLethal?: boolean;
    /** V25: Marks roll as an Opportunity Attack (Sentinel feat sets target movement to 0 on hit!) */
    isOpportunityAttack?: boolean;
    /** V25: Attacker has Sentinel feat (stops mover on OA hit) */
    sentinelStopMove?: boolean;
    /** V25: Sorcerer Subtle Spell (cannot be Counterspelled) */
    subtleSpell?: boolean;
    /** V25: Sorcerer Careful Spell (allies auto-succeed on AoE save) */
    carefulSpell?: boolean;
    /** V25: Attack/spell came from a Paladin with Improved Divine Smite (+1d8 radiant) */
    isMeleeWeapon?: boolean;
    /** V26 Tier-3: Blind roll submitted by PL (result delivered ONLY to DM) */
    isBlindRoll?: boolean;
    /** Private receipt stored for the roller of a blind roll (visible only to roller, not duplicated to DM) */
    isBlindReceipt?: boolean;
    /** Private roll visible only to roller + DM */
    isPrivateRoll?: boolean;
    /** V26 Tier-3: Group Check ID linked to this roll */
    groupCheckId?: string;
    pushDistanceFt?: number;
    lifestealActorId?: string;
    reduceMaxHp?: boolean;
    undoToken?: string;
    undone?: boolean;
  };
}
