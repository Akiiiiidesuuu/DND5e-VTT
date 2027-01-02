import type {
  AbilityKey,
  AoeShape5e,
  CharacterAttack,
  CharacterFeatureAction,
  CharacterSheet,
  CharacterSpell,
  ClassResource,
  DeathSavesState,
  HitDieSize,
  InventoryItem,
  ItemKind,
  SkillKey,
  SpellLevel,
  SpellScrollData,
  SpellTargetSpec,
  TargetDisposition5e,
  WeaponProperty,
} from '../types/character.js';
import type { Combatant, CoverLevel, CustomBuff, OpportunityAttackWindow } from '../types/combat.js';
import type { AdvantageMode, RollResult } from '../types/dice.js';
import { rollSingleDie } from './diceParser.js';
import type { BattleMapState, MapHazardZone, MapToken } from '../types/map.js';
import type { ModulePackage } from '../types/module.js';
import type { MonsterAction, MonsterStatBlock } from '../types/monster.js';
import {
  CLASS_FIGHTING_STYLES,
  ELDRITCH_INVOCATIONS,
  FIGHTING_STYLES,
  getCantripScalingMultiplier,
  getMonkMartialArtsDie,
  getPrimaryClassLevel5e,
  resolveClassIdByName,
  SRD_FEATS,
  SRD_SPELLS,
  type SrdSpellPreset,
} from '../constants/srdProgression.js';
import {
  calcAbilityMod,
  calcHitDieAverage,
  calcProficiencyBonus,
  createDefaultCharacter,
  SRD_CLASSES,
  DMG_SPELL_SCROLL_STATS,
  SKILL_LIST,
} from '../constants/dnd5e.js';

// ============================================================================
// 1. Token <-> Combatant Matching (fixes renamed PC tokens!)
// ============================================================================
export function findCombatantForToken(
  token: MapToken,
  combatants: Combatant[]
): Combatant | undefined {
  if (token.ownerClientId) {
    const byOwner = combatants.find(
      (c) => c.type === 'pc' && c.ownerClientId === token.ownerClientId
    );
    if (byOwner) return byOwner;
  }
  if (token.entityId) {
    const byEntity = combatants.find((c) => c.entityId && c.entityId === token.entityId);
    if (byEntity) return byEntity;
  }
  return combatants.find((c) => c.name === token.name);
}

export function findTokenForCombatant(
  combatant: Combatant,
  tokens: MapToken[]
): MapToken | undefined {
  if (combatant.ownerClientId && combatant.type === 'pc') {
    const byOwner = tokens.find(
      (t) => t.kind === 'PC' && t.ownerClientId === combatant.ownerClientId
    );
    if (byOwner) return byOwner;
  }
  if (combatant.entityId) {
    const byEntity = tokens.find((t) => t.entityId && t.entityId === combatant.entityId);
    if (byEntity) return byEntity;
  }
  return tokens.find((t) => t.name === combatant.name);
}

// ============================================================================
// 2. D&D 5e Battle Map Distance, Grid Snapping & Range / Reach Enforcement
// ============================================================================

/**
 * Snaps a token's center coordinate along one axis to the exact 5e tactical grid:
 * - Odd footprints (1x1, 3x3): snap to cell center (k*g + g/2)
 * - Even footprints (2x2, 4x4): snap to grid intersection (k*g)
 */
export function snapTokenCoordToGrid5e(
  val: number,
  sizeInCells: number,
  gridSize: number
): number {
  const g = Math.max(16, gridSize || 64);
  const size = Math.max(1, Math.min(4, Math.round(sizeInCells || 1)));
  const half = (size * g) / 2;
  const cellOrigin = Math.round((val - half) / g) * g;
  return Math.round(cellOrigin + half);
}

/**
 * Returns every `"gx,gy"` grid cell key occupied by a token's footprint (1x1 through 4x4).
 * Ensures Large/Huge/Gargantuan creatures are properly revealed in Fog of War if ANY occupied cell is visible.
 */
export function getTokenOccupiedGridCells5e(
  token: Pick<MapToken, 'x' | 'y' | 'sizeInCells'>,
  gridSize: number
): string[] {
  const g = Math.max(16, gridSize || 64);
  const size = Math.max(1, Math.min(4, Math.round(token.sizeInCells || 1)));
  const half = (size * g) / 2;
  // +1px inward inset prevents floating-point edge bleed into adjacent cells on grid intersections
  const colMin = Math.floor((token.x - half + 1) / g);
  const rowMin = Math.floor((token.y - half + 1) / g);
  const cells: string[] = [];
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) {
      cells.push(`${colMin + dx},${rowMin + dy}`);
    }
  }
  return cells;
}

/**
 * Computes D&D 5e grid ruler distance in cells and feet:
 * - `'standard'` (PHB p.192): Chebyshev distance, every diagonal = 5 ft
 * - `'5-10-5'` (DMG p.252 optional): alternating 5 ft / 10 ft per diagonal step
 */
export function calcRulerDistance5e(
  dxCells: number,
  dyCells: number,
  variant: 'standard' | '5-10-5' = 'standard'
): { cells: number; feet: number } {
  const ax = Math.max(0, Math.round(Math.abs(dxCells)));
  const ay = Math.max(0, Math.round(Math.abs(dyCells)));
  if (variant === '5-10-5') {
    const diag = Math.min(ax, ay);
    const straight = Math.max(ax, ay) - diag;
    const cells = straight + diag + Math.floor(diag / 2);
    return { cells, feet: cells * 5 };
  }
  const cells = Math.max(ax, ay);
  return { cells, feet: cells * 5 };
}

/**
 * Computes D&D 5e Chebyshev edge-to-edge distance in feet between two tokens,
 * accounting for creature footprint size (`sizeInCells`).
 * Two adjacent tokens (even 2x2 Large next to 1x1 Medium) are 5 ft apart.
 */
export function calcTokenDistanceFt(
  a: MapToken,
  b: MapToken,
  gridSize: number
): number {
  const g = Math.max(16, gridSize || 50);
  const aHalf = ((a.sizeInCells || 1) * g) / 2;
  const bHalf = ((b.sizeInCells || 1) * g) / 2;

  const dxCenter = Math.abs(a.x - b.x);
  const dyCenter = Math.abs(a.y - b.y);

  // Edge-to-edge pixel gap (0 if touching/overlapping)
  const edgeGapX = Math.max(0, dxCenter - (aHalf + bHalf));
  const edgeGapY = Math.max(0, dyCenter - (aHalf + bHalf));

  // If centers overlap completely, distance is 0; otherwise 1 cell (5ft) for adjacent touching edges
  if (dxCenter < 1 && dyCenter < 1) return 0;

  const cellsBetween = Math.max(Math.round(edgeGapX / g), Math.round(edgeGapY / g));
  // Adjacent tokens have edgeGap ≈ 0 -> 1 cell = 5 ft
  return (cellsBetween + 1) * 5;
}

export interface ParsedRange {
  kind: 'self' | 'melee' | 'ranged';
  normalFt: number;
  longFt?: number;
  /** Present for dual melee/thrown weapons (e.g. "近战 5 尺 / 投掷 30/120 尺"): within meleeReachFt counts as melee with no ranged disadvantage */
  meleeReachFt?: number;
}

/**
 * Parses Chinese/English 5e range strings such as:
 * "自身", "接触", "近战 5 尺", "近战 10 尺", "远程 80/320 尺", "近战 5 尺 / 投掷 30/120 尺", "120尺", "30尺锥形"
 */
export function parseRangeStringFt(
  rangeStr?: string,
  fallbackKind: 'melee' | 'ranged' = 'melee'
): ParsedRange {
  const s = (rangeStr || '').trim();
  if (!s) {
    return fallbackKind === 'ranged'
      ? { kind: 'ranged', normalFt: 60 }
      : { kind: 'melee', normalFt: 5 };
  }
  if (/自身|self/i.test(s)) {
    return { kind: 'self', normalFt: 0 };
  }
  if (/接触|触及|touch/i.test(s)) {
    return { kind: 'melee', normalFt: 5 };
  }
  // Dual melee + thrown weapons like "近战 5 尺 / 投掷 30/120 尺" or "5 尺 / 20/60 尺"
  const dualThrownMatch = /(\d+)\s*尺?\s*\/\s*(?:投掷\s*)?(\d+)\s*\/\s*(\d+)/.exec(s);
  if (dualThrownMatch) {
    return {
      kind: 'ranged',
      meleeReachFt: parseInt(dualThrownMatch[1], 10),
      normalFt: parseInt(dualThrownMatch[2], 10),
      longFt: parseInt(dualThrownMatch[3], 10),
    };
  }
  // Ranged normal/long like 80/320 or 30/120
  const slashMatch = /(\d+)\s*\/\s*(\d+)/.exec(s);
  if (slashMatch) {
    return {
      kind: 'ranged',
      normalFt: parseInt(slashMatch[1], 10),
      longFt: parseInt(slashMatch[2], 10),
    };
  }
  const numMatch = /(\d+)\s*尺?/.exec(s);
  if (numMatch) {
    const val = parseInt(numMatch[1], 10);
    if (/近战|melee|触及/i.test(s) || (fallbackKind === 'melee' && val <= 15)) {
      return { kind: 'melee', normalFt: val };
    }
    return { kind: 'ranged', normalFt: val };
  }
  return fallbackKind === 'ranged'
    ? { kind: 'ranged', normalFt: 60 }
    : { kind: 'melee', normalFt: 5 };
}

export function inferAttackRangeFt(atk: CharacterAttack): ParsedRange {
  const name = atk.name || '';
  const isThrownMelee =
    atk.attackType === 'melee' &&
    (Boolean(atk.weaponProperties?.includes('thrown')) || /匕首|手斧|标枪|短矛|投掷|dagger|handaxe|javelin|spear/i.test(name));
  if (isThrownMelee) {
    const isJavelin = /标枪|javelin/i.test(name);
    const normalThrown = atk.rangeFt && atk.rangeFt > 5 ? atk.rangeFt : isJavelin ? 30 : 20;
    const longThrown = atk.longRangeFt ?? (isJavelin ? 120 : 60);
    return {
      kind: 'ranged',
      meleeReachFt: 5,
      normalFt: normalThrown,
      longFt: longThrown,
    };
  }
  if (atk.rangeFt !== undefined) {
    return {
      kind: atk.attackType === 'melee' ? 'melee' : 'ranged',
      normalFt: atk.rangeFt,
      longFt: atk.longRangeFt,
    };
  }
  if (atk.attackType === 'melee') {
    if (/戟|长柄|长鞭|长枪|长矛|关刀|长斧|glaive|halberd|pike|whip|lance|reach/i.test(name)) {
      return { kind: 'melee', normalFt: 10 };
    }
    return { kind: 'melee', normalFt: 5 };
  }
  if (atk.attackType === 'ranged') {
    if (/长弓/.test(name)) return { kind: 'ranged', normalFt: 150, longFt: 600 };
    if (/短弓|轻弩|重弩/.test(name)) return { kind: 'ranged', normalFt: 80, longFt: 320 };
    if (/标枪/.test(name)) return { kind: 'ranged', normalFt: 30, longFt: 120 };
    if (/飞镖|匕首|手斧/.test(name)) return { kind: 'ranged', normalFt: 20, longFt: 60 };
    return { kind: 'ranged', normalFt: 80, longFt: 320 };
  }
  // Spell attack
  if (/电爪|触|亡灵之触/.test(name)) return { kind: 'melee', normalFt: 5 };
  if (/冷冻射线|毒气喷涌/.test(name)) return { kind: 'ranged', normalFt: 60 };
  return { kind: 'ranged', normalFt: 120 };
}

export function hasHostileWithin5ft(
  attacker: Combatant,
  attackerToken: MapToken,
  battleMap: BattleMapState,
  combatants: Combatant[]
): Combatant | undefined {
  for (const other of combatants) {
    if (other.id === attacker.id) continue;
    if ((other.hp ?? 1) <= 0) continue;
    // Incapacitated enemies do not impose ranged-in-melee disadvantage (PHB p.195)
    if (other.conditions.some((c) => c === '昏迷' || c === '麻痹' || c === '眩晕' || c === '石化' || c === '失能')) continue;
    if (!isTargetHostileTo(attacker, other)) continue;
    const otherToken = findTokenForCombatant(other, battleMap.tokens);
    if (!otherToken || otherToken.isHidden) continue;
    if (calcTokenDistanceFt(attackerToken, otherToken, battleMap.gridSize) <= 5) {
      return other;
    }
  }
  return undefined;
}

export interface RangeCheckResult {
  status: 'ok' | 'disadvantage' | 'out_of_range' | 'no_tokens';
  distanceFt?: number;
  normalFt?: number;
  longFt?: number;
  reason?: string;
}

export function evaluateActionRange5e(params: {
  attacker?: Combatant;
  target?: Combatant;
  battleMap?: BattleMapState | null;
  combatants: Combatant[];
  range: ParsedRange;
  isAttackRoll?: boolean;
}): RangeCheckResult {
  const { attacker, target, battleMap, combatants, range, isAttackRoll } = params;
  if (range.kind === 'self') {
    return { status: 'ok', distanceFt: 0, normalFt: 0 };
  }
  if (!attacker || !target || !battleMap) {
    return { status: 'no_tokens' };
  }
  if (attacker.id === target.id) {
    return { status: 'ok', distanceFt: 0, normalFt: range.normalFt, longFt: range.longFt };
  }

  const aToken = findTokenForCombatant(attacker, battleMap.tokens);
  const tToken = findTokenForCombatant(target, battleMap.tokens);
  if (!aToken || !tToken) {
    return { status: 'no_tokens' };
  }

  const distanceFt = calcTokenDistanceFt(aToken, tToken, battleMap.gridSize);

  // Melee check (also supports thrown weapons that have a longFt)
  if (range.kind === 'melee') {
    if (distanceFt <= range.normalFt) {
      return { status: 'ok', distanceFt, normalFt: range.normalFt };
    }
    if (range.longFt && distanceFt <= range.longFt) {
      return {
        status: 'disadvantage',
        distanceFt,
        normalFt: range.normalFt,
        longFt: range.longFt,
        reason: `距离 ${distanceFt} 尺（超出近战 ${range.normalFt} 尺，改为远距投掷 · 劣势）`,
      };
    }
    return {
      status: 'out_of_range',
      distanceFt,
      normalFt: range.normalFt,
      reason: `目标距离 ${distanceFt} 尺，超出近战触及范围（${range.normalFt} 尺）`,
    };
  }

  // Dual melee/thrown weapon used within melee reach (e.g. Javelin/Dagger/Spear at 5ft): melee strike, NO ranged disadvantage!
  if (range.meleeReachFt && distanceFt <= range.meleeReachFt) {
    return { status: 'ok', distanceFt, normalFt: range.meleeReachFt };
  }

  // Ranged check
  const maxFt = range.longFt ?? range.normalFt;
  if (distanceFt > maxFt) {
    return {
      status: 'out_of_range',
      distanceFt,
      normalFt: range.normalFt,
      longFt: range.longFt,
      reason: `目标距离 ${distanceFt} 尺，超出最大射程（${maxFt} 尺）`,
    };
  }

  const reasons: string[] = [];
  if (range.longFt && distanceFt > range.normalFt) {
    reasons.push(`远射程 ${distanceFt} 尺 > 常规 ${range.normalFt} 尺（劣势）`);
  }
  if (isAttackRoll) {
    const adjacentEnemy = hasHostileWithin5ft(attacker, aToken, battleMap, combatants);
    if (adjacentEnemy) {
      reasons.push(`5 尺内有敌对生物【${adjacentEnemy.name}】，远程攻击劣势`);
    }
  }

  if (reasons.length > 0) {
    return {
      status: 'disadvantage',
      distanceFt,
      normalFt: range.normalFt,
      longFt: range.longFt,
      reason: reasons.join('；'),
    };
  }

  return {
    status: 'ok',
    distanceFt,
    normalFt: range.normalFt,
    longFt: range.longFt,
  };
}

// ============================================================================
// 3. D&D 5e Condition Advantage / Disadvantage & Auto-Crit Engine (PHB p.173, p.290)
// ============================================================================

export interface CreatureSenses5e {
  blindsightFt: number;
  truesightFt: number;
  tremorsenseFt: number;
  darkvisionFt: number;
}

/** Parses Chinese & English D&D 5e sense strings (e.g. "盲视 30 尺，真视 120 尺", "盲斗", "blindsight 60 ft."). */
export function parseCreatureSenses5e(sensesText?: string): CreatureSenses5e {
  const txt = sensesText || '';
  const matchMax = (re: RegExp): number => {
    let max = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(txt)) !== null) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
    return max;
  };
  let blindsightFt = matchMax(/(?:盲视|blindsight)\s*(\d+)/gi);
  // 5e TCoE Blind Fighting fighting style grants 10ft blindsight
  if (blindsightFt < 10 && /盲斗|blind\s*fighting/i.test(txt)) {
    blindsightFt = 10;
  }
  const truesightFt = matchMax(/(?:真视|真实视觉|truesight)\s*(\d+)/gi);
  const tremorsenseFt = matchMax(/(?:震颤感知|tremorsense)\s*(\d+)/gi);
  const darkvisionFt = matchMax(/(?:黑暗视觉|darkvision)\s*(\d+)/gi);
  return { blindsightFt, truesightFt, tremorsenseFt, darkvisionFt };
}

export function canCreatureSeeTarget5e(params: {
  observerId?: string;
  observerConditions?: string[];
  observerSensesText?: string;
  targetId?: string;
  targetConditions?: string[];
  distanceFt?: number;
}): { canSee: boolean; piercedInvisibility?: boolean; senseUsed?: string; reason?: string } {
  if (params.observerId && params.targetId && params.observerId === params.targetId) {
    return { canSee: true };
  }
  const obsConds = new Set(params.observerConditions || []);
  const tgtConds = new Set(params.targetConditions || []);
  const senses = parseCreatureSenses5e(params.observerSensesText);
  const dist = params.distanceFt;

  const hasBlindsightInRange =
    senses.blindsightFt > 0 && (dist === undefined ? true : dist <= senses.blindsightFt);
  const hasTruesightInRange =
    senses.truesightFt > 0 && (dist === undefined ? true : dist <= senses.truesightFt);

  // Blinded observer cannot see unless Blindsight covers the target's distance
  if (obsConds.has('失明')) {
    if (hasBlindsightInRange) {
      return { canSee: true, piercedInvisibility: tgtConds.has('隐形'), senseUsed: `盲视 ${senses.blindsightFt} 尺` };
    }
    return { canSee: false, reason: '处于【失明】状态，无法看见目标' };
  }

  // Invisible target (without Faerie Fire glow) cannot be seen unless pierced by Truesight or Blindsight
  if (tgtConds.has('隐形') && !tgtConds.has('妖火')) {
    if (hasTruesightInRange) {
      return { canSee: true, piercedInvisibility: true, senseUsed: `真视 ${senses.truesightFt} 尺` };
    }
    if (hasBlindsightInRange) {
      return { canSee: true, piercedInvisibility: true, senseUsed: `盲视 ${senses.blindsightFt} 尺` };
    }
    return { canSee: false, reason: '目标处于【隐形】状态且未被【妖火】照亮，无法被常规视觉看见' };
  }

  return { canSee: true };
}

const SIGHT_REQUIRED_SPELL_IDS = new Set([
  'sp-magic-missile',
  'sp-hold-person',
  'sp-hold-monster',
  'sp-healing-word',
  'sp-vicious-mockery',
  'sp-sacred-flame',
  'sp-blight',
  'sp-banishment',
  'sp-polymorph',
  'sp-counterspell',
  'sp-hellish-rebuke',
  'sp-hex',
  'sp-hunters-mark',
  'sp-heal',
  'sp-haste',
  'sp-shield-of-faith',
  'sp-charm-person',
  'sp-suggestion',
  'sp-command',
  'sp-disintegrate',
  'sp-blindness-deafness',
  'sp-dissonant-whispers',
  'sp-toll-the-dead',
]);

/** PHB p.204: Spells that explicitly require "a creature/target you can see" cannot target invisible creatures unless seen. */
export function spellRequiresSight5e(
  spell: Pick<CharacterSpell, 'id' | 'name' | 'attackType' | 'summary'>
): boolean {
  if (SIGHT_REQUIRED_SPELL_IDS.has(spell.id)) return true;
  // Attack-roll spells (Fire Bolt, Eldritch Blast, Scorching Ray, Guiding Bolt, etc.) can fire blind at Disadvantage
  if (spell.attackType === 'spell') return false;
  return /可见目标|可见生物|能看见的|视野内(?:一名|一个|的)/.test(spell.summary || '');
}

export interface ConditionAttackEval {
  mode: AdvantageMode;
  advSources: string[];
  disSources: string[];
  autoCritOnHit: boolean;
  summary: string;
}

export function computeAttackAdvantage5e(params: {
  attackerConditions?: string[];
  targetConditions?: string[];
  attackerSensesText?: string;
  targetSensesText?: string;
  isMelee: boolean;
  distanceFt?: number;
  rangeDisadvantageReason?: string;
  userOverride?: AdvantageMode;
}): ConditionAttackEval {
  const advSources: string[] = [];
  const disSources: string[] = [];
  let autoCritOnHit = false;

  const atkConds = new Set(params.attackerConditions || []);
  const tgtConds = new Set(params.targetConditions || []);
  const within5ft = params.distanceFt !== undefined ? params.distanceFt <= 5 : params.isMelee;

  const atkSight = canCreatureSeeTarget5e({
    observerConditions: params.attackerConditions,
    observerSensesText: params.attackerSensesText,
    targetConditions: params.targetConditions,
    distanceFt: params.distanceFt,
  });
  const tgtSight = canCreatureSeeTarget5e({
    observerConditions: params.targetConditions,
    observerSensesText: params.targetSensesText,
    targetConditions: params.attackerConditions,
    distanceFt: params.distanceFt,
  });

  // Attacker conditions (PHB p.194 Unseen Attackers: advantage only if target CANNOT see attacker!)
  if (atkConds.has('隐形') && !atkConds.has('妖火') && !tgtSight.canSee) {
    advSources.push('攻击者【隐形】');
  }
  if (atkConds.has('中毒')) disSources.push('攻击者【中毒】');
  if (atkConds.has('失明') && !atkSight.canSee) disSources.push('攻击者【失明】');
  if (atkConds.has('恐慌')) disSources.push('攻击者【恐慌】');
  if (atkConds.has('束缚')) disSources.push('攻击者【束缚】');
  if (atkConds.has('倒地')) disSources.push('攻击者【倒地】');

  // Target conditions
  if (tgtConds.has('妖火')) advSources.push('目标【妖火】发光造优');
  if (tgtConds.has('曳光')) advSources.push('目标【曳光】下击优势');
  if (tgtConds.has('束缚')) advSources.push('目标【束缚】');
  if (tgtConds.has('失明') && !tgtSight.canSee) advSources.push('目标【失明】');
  if (tgtConds.has('眩晕')) advSources.push('目标【眩晕】');
  if (tgtConds.has('石化')) advSources.push('目标【石化】');
  if (tgtConds.has('麻痹')) {
    advSources.push('目标【麻痹】');
    if (within5ft) autoCritOnHit = true;
  }
  if (tgtConds.has('昏迷')) {
    advSources.push('目标【昏迷】');
    if (within5ft) autoCritOnHit = true;
  }
  if (tgtConds.has('倒地')) {
    if (within5ft) advSources.push('目标【倒地】(5尺内优势)');
    else disSources.push('目标【倒地】(5尺外劣势)');
  }
  if (tgtConds.has('隐形') && !tgtConds.has('妖火') && !atkSight.canSee) {
    disSources.push('目标【隐形】');
  }
  if (tgtConds.has('回避') && tgtSight.canSee) disSources.push('目标【回避】');

  if (params.rangeDisadvantageReason) {
    disSources.push(params.rangeDisadvantageReason);
  }

  // User manual override from DiceComposer / inspiration adds a source or overrides directly
  if (params.userOverride === 'advantage') {
    advSources.push('手动/激励优势');
  } else if (params.userOverride === 'disadvantage') {
    disSources.push('手动劣势');
  }

  // PHB p.173: Advantage and Disadvantage cancel each other out regardless of count
  let mode: AdvantageMode = 'normal';
  if (advSources.length > 0 && disSources.length === 0) mode = 'advantage';
  else if (disSources.length > 0 && advSources.length === 0) mode = 'disadvantage';

  const parts: string[] = [];
  if (advSources.length > 0) parts.push(`优势：${advSources.join('、')}`);
  if (disSources.length > 0) parts.push(`劣势：${disSources.join('、')}`);
  if (advSources.length > 0 && disSources.length > 0) parts.push('优劣势抵消→正常');
  if (autoCritOnHit) parts.push('5尺内命中必重击');

  return {
    mode,
    advSources,
    disSources,
    autoCritOnHit,
    summary: parts.join(' | '),
  };
}

// ============================================================================
// 4. D&D 5e Spell Upcasting, Rage Damage & Resistance / Immunity / Vulnerability
// ============================================================================

export function getBarbarianRageDamageBonus(level: number): number {
  if (level >= 16) return 4;
  if (level >= 9) return 3;
  return 2;
}

export function computeUpcastSpellEffect(
  spell: CharacterSpell,
  castLevel: number
): { damageExpr?: string; tempHp?: number; extraTargets?: number; note?: string } {
  const extra = Math.max(0, castLevel - spell.level);
  if (spell.id === 'sp-armor-of-agathys') {
    const tempHp = 5 * Math.max(1, castLevel);
    return { tempHp, note: `${castLevel}环：${tempHp} 临时HP` };
  }
  if (extra === 0 || !spell.damageExpr) {
    if (
      extra > 0 &&
      ['sp-hold-person', 'sp-hold-monster', 'sp-bless', 'sp-bane', 'sp-invisibility', 'sp-banishment', 'sp-fly'].includes(
        spell.id
      )
    ) {
      return {
        damageExpr: spell.damageExpr,
        extraTargets: extra,
        note: `${castLevel}环升阶：可额外指定 +${extra} 个目标`,
      };
    }
    return { damageExpr: spell.damageExpr };
  }

  // Heal (PHB p.250): 70 + 10 per slot level above 6th
  if (spell.id === 'sp-heal') {
    const healed = 70 + extra * 10;
    return {
      damageExpr: String(healed),
      note: `${castLevel}环升阶：恢复 ${healed} HP（每高1环 +10）`,
    };
  }

  // Disintegrate (PHB p.233): 10d6+40 + 3d6 per slot level above 6th
  if (spell.id === 'sp-disintegrate') {
    const diceCount = 10 + extra * 3;
    const scaled = `${diceCount}d6+40`;
    return {
      damageExpr: scaled,
      note: `${castLevel}环升阶：10d6+40 → ${scaled}（每高1环 +3d6）`,
    };
  }

  // Spells that do NOT scale damage dice when upcast (PHB)
  if (
    spell.id === 'sp-sunburst' ||
    spell.id === 'sp-hunger-of-hadar' ||
    spell.id === 'sp-hex' ||
    spell.id === 'sp-hunters-mark'
  ) {
    return {
      damageExpr: spell.damageExpr,
      note:
        spell.id === 'sp-hex' || spell.id === 'sp-hunters-mark'
          ? `${castLevel}环升阶：延长持续时间（伤害仍为 1d6）`
          : undefined,
    };
  }

  // Sleep (PHB p.276): 5d8 + 2d8 per slot level above 1st
  if (spell.id === 'sp-sleep') {
    const diceCount = 5 + extra * 2;
    const scaled = `${diceCount}d8`;
    return {
      damageExpr: scaled,
      note: `${castLevel}环升阶：催眠生命池 5d8 → ${scaled}（每高1环 +2d8）`,
    };
  }

  // Circle of Death (PHB p.221): 8d6 + 2d6 per slot level above 6th
  if (spell.id === 'sp-circle-of-death') {
    const diceCount = 8 + extra * 2;
    const scaled = `${diceCount}d6`;
    return {
      damageExpr: scaled,
      note: `${castLevel}环升阶：8d6 → ${scaled}（每高1环 +2d6）`,
    };
  }

  // False Life: 1d4+4 + 5 per slot level above 1st
  if (spell.id === 'sp-false-life') {
    const bonus = 4 + extra * 5;
    const scaled = `1d4+${bonus}`;
    return {
      damageExpr: scaled,
      note: `${castLevel}环升阶：临时HP 1d4+4 → ${scaled}`,
    };
  }

  // Spiritual Weapon (PHB p.278): +1d8 per 2 slot levels above 2nd
  if (spell.id === 'sp-spiritual-weapon') {
    const bonusDice = Math.floor(extra / 2);
    const scaled = `${1 + bonusDice}d8`;
    return {
      damageExpr: scaled,
      note: bonusDice > 0 ? `${castLevel}环升阶：1d8 → ${scaled}（每高2环 +1d8）` : undefined,
    };
  }

  // Magic Missile: 3 darts at 1st level -> (3 + extra) * (1d4 + 1)
  if (spell.id === 'sp-magic-missile') {
    const darts = 3 + extra;
    return {
      damageExpr: `${darts}d4+${darts}`,
      note: `${castLevel}环升阶：${darts} 发力场飞弹`,
    };
  }

  // Scorching Ray: 3 rays of 2d6 -> +1 ray per slot above 2nd
  if (spell.id === 'sp-scorching-ray') {
    return {
      damageExpr: spell.damageExpr,
      extraTargets: extra,
      note: `${castLevel}环升阶：共 ${3 + extra} 道火焰射线`,
    };
  }

  // Standard +1 die per slot level above base for iconic PHB spells
  const m = /^(\d+)d(\d+)(.*)$/i.exec(spell.damageExpr.trim());
  if (m) {
    const baseCount = parseInt(m[1], 10);
    const sides = parseInt(m[2], 10);
    const tail = m[3] || '';
    const scaled = `${baseCount + extra}d${sides}${tail}`;
    return {
      damageExpr: scaled,
      note: `${castLevel}环升阶：${spell.damageExpr} → ${scaled}`,
    };
  }

  return { damageExpr: spell.damageExpr };
}

export function inferCharacterDamageTraits(character: CharacterSheet): {
  resistances: string[];
  immunities: string[];
  vulnerabilities: string[];
} {
  const res = new Set<string>();
  const imm = new Set<string>();
  const vul = new Set<string>();

  if ((character.conditions || []).includes('狂暴')) {
    res.add('钝击');
    res.add('穿刺');
    res.add('挥砍');
  }
  if (character.race.includes('提夫林')) {
    res.add('火焰');
  }
  if (character.race.includes('矮人') || (character.subrace || '').includes('敦实')) {
    res.add('毒素');
  }
  // Monk Lv.10 Purity of Body: Immune to poison damage & poisoned condition!
  if (/武僧|monk/i.test(character.className || '') && character.level >= 10) {
    imm.add('毒素');
  }

  return {
    resistances: Array.from(res),
    immunities: Array.from(imm),
    vulnerabilities: Array.from(vul),
  };
}

export function applyDamageModifiers5e(
  rawDamage: number,
  damageType: string | undefined,
  target: Pick<
    Combatant,
    | 'resistances'
    | 'immunities'
    | 'vulnerabilities'
    | 'damageAbsorption'
    | 'conditions'
    | 'statBlock'
    | 'customBuffs'
    | 'bearTotemRage'
    | 'absorbElementsResistance'
    | 'hasHeavyArmorMaster'
  >,
  opts?: { isMagicalOrSilvered?: boolean; isWeaponDamage?: boolean; isMagical?: boolean }
): {
  finalDamage: number;
  absorbedHeal?: number;
  tag?: 'resistant' | 'immune' | 'vulnerable' | 'absorb';
  note?: string;
} {
  let cleanDmg = Math.max(0, Math.floor(rawDamage));
  const dtype = (damageType || '').trim();
  if (!dtype || cleanDmg === 0) {
    return { finalDamage: cleanDmg };
  }

  const isPhysical = /钝击|穿刺|挥砍/.test(dtype);

  // 5e Lycanthrope / Monster Non-Magical Non-Silvered Physical Immunity (e.g. Wererat, Werewolf)
  if (isPhysical && !opts?.isMagicalOrSilvered) {
    const hasSilverImmunity = (target.statBlock?.traits || []).some((t) =>
      /银器弱点|非魔法且非镀银/.test(`${t.name} ${t.description}`)
    );
    if (hasSilverImmunity) {
      return {
        finalDamage: 0,
        tag: 'immune',
        note: `免疫非魔法非镀银${dtype}伤害 → 0（须使用魔法或镀银武器）`,
      };
    }
  }

  const absorptions = new Set<string>([
    ...(target.damageAbsorption || []),
    ...(target.statBlock?.damageAbsorption || []),
  ]);
  const immunities = new Set<string>([
    ...(target.immunities || []),
    ...(target.statBlock?.immunities || []),
  ]);
  const resistances = new Set<string>([
    ...(target.resistances || []),
    ...(target.statBlock?.resistances || []),
    ...((target.customBuffs || []).flatMap((b) => b.resistances || [])),
  ]);
  if (target.absorbElementsResistance) {
    resistances.add(target.absorbElementsResistance);
  }
  const vulnerabilities = new Set<string>([
    ...(target.vulnerabilities || []),
    ...(target.statBlock?.vulnerabilities || []),
    ...((target.customBuffs || []).flatMap((b) => b.vulnerabilities || [])),
  ]);

  // V25: Petrified (PHB p.291): Immune to Poison & Resistance to ALL damage!
  if ((target.conditions || []).includes('石化')) {
    immunities.add('毒素');
    resistances.add(dtype);
  }
  // V25: Silence zone (PHB p.275): Immune to Thunder damage while silenced!
  if ((target.conditions || []).includes('沉默')) {
    immunities.add('雷鸣');
  }

  if ((target.conditions || []).includes('狂暴')) {
    if (target.bearTotemRage) {
      // 5e PHB p.50 Totem Warrior (Bear): Resistance to ALL damage except Psychic while raging!
      if (!/心灵|psychic/i.test(dtype)) {
        resistances.add(dtype);
      }
    } else {
      resistances.add('钝击');
      resistances.add('穿刺');
      resistances.add('挥砍');
    }
  }

  const dtypeParts = dtype.split(/[\/、,，\s]+/).filter(Boolean);
  const matches = (set: Set<string>, checkMagicBypass = false) =>
    dtypeParts.every((part) =>
      Array.from(set).some((t) => {
        if (checkMagicBypass && opts?.isMagicalOrSilvered && /非魔法|非银|非镀银/.test(t)) {
          return false;
        }
        return part.includes(t) || t.includes(part);
      })
    );

  // 1. Absorption & Immunity take precedence BEFORE flat damage reduction (Heavy Armor Master)!
  if (matches(absorptions)) {
    return {
      finalDamage: 0,
      absorbedHeal: cleanDmg,
      tag: 'absorb',
      note: `⚡吸收${dtype}伤害 → 恢复 +${cleanDmg} HP`,
    };
  }
  if (matches(immunities, true)) {
    return { finalDamage: 0, tag: 'immune', note: `免疫${dtype}伤害 → 0` };
  }

  // 2. V25+V26.1: Heavy Armor Master feat (PHB p.167): -3 non-magical WEAPON physical damage before Resistance/Vulnerability
  let hamNote = '';
  const isNonMagicalWeapon =
    opts?.isWeaponDamage !== false &&
    !(opts?.isMagical ?? opts?.isMagicalOrSilvered);
  if (isPhysical && isNonMagicalWeapon && target.hasHeavyArmorMaster && cleanDmg > 0) {
    const reduced = Math.min(3, cleanDmg);
    cleanDmg = Math.max(0, cleanDmg - 3);
    hamNote = `重甲大师 -${reduced}`;
    if (cleanDmg === 0) {
      return { finalDamage: 0, tag: 'resistant', note: `${hamNote} → 0 伤害` };
    }
  }

  const hasRes = matches(resistances, true);
  const hasVul = matches(vulnerabilities);
  if (hasRes && hasVul) {
    // 5e PHB p.197: Apply resistance (halve, round down), then vulnerability (double)
    const half = Math.floor(cleanDmg / 2);
    const finalDmg = half * 2;
    return {
      finalDamage: finalDmg,
      note: `${hamNote ? `${hamNote}；` : ''}${dtype}抗性与易伤并存：${cleanDmg} → 减半 ${half} → 翻倍 ${finalDmg}`,
    };
  }
  if (hasRes) {
    const half = Math.floor(cleanDmg / 2);
    return {
      finalDamage: half,
      tag: 'resistant',
      note: `${hamNote ? `${hamNote}；` : ''}${dtype}抗性减半：${cleanDmg} → ${half}`,
    };
  }
  if (hasVul) {
    const doubled = cleanDmg * 2;
    return {
      finalDamage: doubled,
      tag: 'vulnerable',
      note: `${hamNote ? `${hamNote}；` : ''}${dtype}易伤翻倍：${cleanDmg} → ${doubled}`,
    };
  }

  return hamNote ? { finalDamage: cleanDmg, note: `${hamNote} → ${cleanDmg}` } : { finalDamage: cleanDmg };
}

/**
 * Infers how many weapon attacks a Monster Multiattack grants (e.g. 2 or 3).
 */
export function inferMultiattackCount(act: MonsterAction): number {
  if (act.multiattackCount && act.multiattackCount > 0) return act.multiattackCount;
  const text = `${act.name} ${act.description || ''}`;
  if (!/多重攻击|multiattack/i.test(text)) return 0;
  if (/三次|×3|3次|三下|啃咬.*两次爪击/.test(text)) return 3;
  if (/两次|×2|2次|两下|一次.*一次/.test(text)) return 2;
  return 2;
}

// ============================================================================
// 5. D&D 5e Cantrip Scaling, Martial Arts, Spell Target Spec & Spatial AoE Engine
// ============================================================================

export function scaleCantripDamageExpr(expr: string, casterLevel: number): string {
  const mult = getCantripScalingMultiplier(casterLevel);
  if (mult <= 1) return expr;
  const m = /^(\d+)d(\d+)(.*)$/i.exec(expr.trim());
  if (!m) return expr;
  const baseCount = parseInt(m[1], 10);
  const sides = parseInt(m[2], 10);
  const tail = m[3] || '';
  return `${baseCount * mult}d${sides}${tail}`;
}

export function getMonkUnarmedDamageExpr(level: number, strScore: number, dexScore: number): {
  dieSides: number;
  abilityMod: number;
  damageExpr: string;
} {
  const dieSides = getMonkMartialArtsDie(level);
  const strMod = Math.floor((strScore - 10) / 2);
  const dexMod = Math.floor((dexScore - 10) / 2);
  const abilityMod = Math.max(strMod, dexMod);
  const modStr = abilityMod === 0 ? '' : abilityMod > 0 ? `+${abilityMod}` : `${abilityMod}`;
  return {
    dieSides,
    abilityMod,
    damageExpr: `1d${dieSides}${modStr}`,
  };
}

export interface ResolvedSpellMeta5e {
  spec: SpellTargetSpec;
  castRangeFt: number;
  scaledDamageExpr?: string;
  tempHp?: number;
  strikeCount: number;
  isMarkBuff: boolean;
  addSpellModToDamage: boolean;
  upcastNote?: string;
}

/**
 * Resolves authoritative 5e targeting spec, AoE geometry, beam/dart count,
 * cantrip level scaling, and upcasting for any CharacterSpell (even legacy saved ones).
 */
export function resolveSpellMeta5e(
  spell: CharacterSpell,
  castLevel: number,
  casterLevel: number
): ResolvedSpellMeta5e {
  const preset = SRD_SPELLS.find((s) => s.id === spell.id || s.name === spell.name);
  const merged: CharacterSpell = preset
    ? {
        ...preset,
        ...spell,
        targetSpec: spell.targetSpec || preset.targetSpec,
        isMarkBuff: spell.isMarkBuff ?? preset.isMarkBuff,
        addSpellModToDamage: spell.addSpellModToDamage ?? preset.addSpellModToDamage,
        range: spell.range || preset.range,
      }
    : spell;

  const baseSpec: SpellTargetSpec = merged.targetSpec
    ? { ...merged.targetSpec }
    : { mode: 'single' };

  const extra = Math.max(0, castLevel - merged.level);

  // Determine cast range in feet
  const rangeStr = (merged.range || '').trim();
  let castRangeFt = 60;
  if (/^自身\s*$/.test(rangeStr)) {
    castRangeFt = 0;
  } else if (/接触|触及|touch/i.test(rangeStr)) {
    castRangeFt = 5;
  } else {
    const firstNum = /(\d+)\s*尺/.exec(rangeStr);
    if (firstNum) castRangeFt = parseInt(firstNum[1], 10);
  }

  // Multi-target upcast scaling (Hold Person, Hold Monster, Bless, Bane, Invisibility, Banishment)
  if (
    extra > 0 &&
    baseSpec.mode === 'multi' &&
    baseSpec.maxTargets !== undefined &&
    ['sp-hold-person', 'sp-hold-monster', 'sp-bless', 'sp-bane', 'sp-invisibility', 'sp-banishment', 'sp-fly'].includes(
      merged.id
    )
  ) {
    baseSpec.maxTargets += extra;
  }

  // Multi-strike / multi-beam / multi-dart count
  let strikeCount = baseSpec.strikeCount || 1;
  if (merged.id === 'sp-eldritch-blast') {
    strikeCount = getCantripScalingMultiplier(casterLevel);
    baseSpec.strikeCount = strikeCount;
  } else if (merged.id === 'sp-scorching-ray') {
    strikeCount = 3 + extra;
    baseSpec.strikeCount = strikeCount;
  } else if (merged.id === 'sp-magic-missile') {
    strikeCount = 3 + extra;
    baseSpec.strikeCount = strikeCount;
  }

  // Damage / heal scaling
  let scaledDamageExpr = merged.damageExpr;
  let tempHp: number | undefined;
  let upcastNote: string | undefined;

  if (merged.id === 'sp-magic-missile') {
    scaledDamageExpr = '1d4+1';
    upcastNote = `${castLevel}环：共 ${strikeCount} 发飞弹（每发 1d4+1 必中）`;
  } else if (merged.id === 'sp-scorching-ray') {
    scaledDamageExpr = '2d6';
    upcastNote = `${castLevel}环：共 ${strikeCount} 道火焰射线（每道 2d6）`;
  } else if (merged.id === 'sp-eldritch-blast') {
    scaledDamageExpr = '1d10';
    upcastNote = strikeCount > 1 ? `Lv.${casterLevel}：共 ${strikeCount} 束魔能爆（每束 1d10）` : undefined;
  } else if (merged.id === 'sp-spiritual-weapon') {
    // PHB p.278: +1d8 for every TWO slot levels above 2nd
    const extraDice = Math.floor(extra / 2);
    scaledDamageExpr = `${1 + extraDice}d8`;
    if (extraDice > 0) upcastNote = `${castLevel}环升阶：${scaledDamageExpr} + 施法修正`;
  } else if (merged.level === 0 && scaledDamageExpr && !merged.isMarkBuff) {
    scaledDamageExpr = scaleCantripDamageExpr(scaledDamageExpr, casterLevel);
    if (scaledDamageExpr !== merged.damageExpr) {
      upcastNote = `Lv.${casterLevel} 戏法升骰：${scaledDamageExpr}`;
    }
  } else if (merged.level >= 1) {
    const up = computeUpcastSpellEffect(merged, castLevel);
    scaledDamageExpr = up.damageExpr ?? scaledDamageExpr;
    tempHp = up.tempHp;
    upcastNote = up.note;
  }

  return {
    spec: baseSpec,
    castRangeFt,
    scaledDamageExpr,
    tempHp,
    strikeCount,
    isMarkBuff: Boolean(merged.isMarkBuff),
    addSpellModToDamage: Boolean(merged.addSpellModToDamage),
    upcastNote,
  };
}

export function resolveMonsterActionTargetSpec(act: MonsterAction): {
  spec: SpellTargetSpec;
  castRangeFt: number;
} {
  if (act.targetSpec) {
    const firstNum = /(\d+)\s*尺/.exec(act.range || '');
    return {
      spec: act.targetSpec,
      castRangeFt: act.targetSpec.aoeOrigin === 'self' ? act.targetSpec.aoeSizeFt || 30 : firstNum ? parseInt(firstNum[1], 10) : 30,
    };
  }
  const text = `${act.range || ''} ${act.description || ''}`;
  const coneM = /(\d+)\s*尺?\s*锥/.exec(text);
  if (coneM) {
    const len = parseInt(coneM[1], 10);
    return {
      spec: { mode: 'aoe', aoeShape: 'cone', aoeSizeFt: len, aoeOrigin: 'self' },
      castRangeFt: len,
    };
  }
  const sphereM = /半径\s*(\d+)\s*尺/.exec(text);
  if (sphereM) {
    const r = parseInt(sphereM[1], 10);
    const rangeM = /(\d+)\s*尺/.exec(act.range || '');
    return {
      spec: { mode: 'aoe', aoeShape: 'sphere', aoeSizeFt: r, aoeOrigin: 'point' },
      castRangeFt: rangeM ? parseInt(rangeM[1], 10) : 60,
    };
  }
  const cubeM = /(\d+)\s*尺?\s*立方/.exec(text);
  if (cubeM) {
    const s = parseInt(cubeM[1], 10);
    return {
      spec: { mode: 'aoe', aoeShape: 'cube', aoeSizeFt: s, aoeOrigin: 'self' },
      castRangeFt: s,
    };
  }
  const parsed = parseRangeStringFt(act.range, 'melee');
  return {
    spec: { mode: 'single' },
    castRangeFt: parsed.longFt ?? parsed.normalFt,
  };
}

export interface AoeTemplateGeometry {
  shape: AoeShape5e;
  sizeFt: number;
  /** Width in feet for 'line' shape (default 5ft, e.g. Lightning Bolt 100×5ft) */
  widthFt?: number;
  originMode: 'self' | 'point';
  originX: number;
  originY: number;
  angleRad: number;
}

/**
 * Geometric inclusion test for a Battle Map Token inside an interactive 5e AoE Template.
 */
export function isTokenInsideAoeTemplate(
  token: MapToken,
  template: AoeTemplateGeometry,
  gridSize: number
): boolean {
  const g = Math.max(16, gridSize || 50);
  const pxPerFt = g / 5;
  const sizePx = template.sizeFt * pxPerFt;
  const tokRadiusPx = ((token.sizeInCells || 1) * g) / 2;

  const dx = token.x - template.originX;
  const dy = token.y - template.originY;
  const dist = Math.hypot(dx, dy);

  if (template.shape === 'sphere' || template.shape === 'aura') {
    return dist <= sizePx + tokRadiusPx * 0.65;
  }

  if (template.shape === 'line') {
    // 5e PHB p.205 Line: rectangle extending length `sizeFt` and width `widthFt` (default 5ft) along `angleRad`
    const halfWidthPx = ((template.widthFt || 5) * pxPerFt) / 2;
    const ux = Math.cos(template.angleRad);
    const uy = Math.sin(template.angleRad);
    const along = dx * ux + dy * uy;
    const perp = Math.abs(-dx * uy + dy * ux);
    if (template.originMode === 'self' && dist < 2) return false;
    return along >= -tokRadiusPx * 0.3 && along <= sizePx + tokRadiusPx * 0.65 && perp <= halfWidthPx + tokRadiusPx * 0.6;
  }

  if (template.shape === 'cube') {
    if (template.originMode === 'point') {
      const half = sizePx / 2 + tokRadiusPx * 0.55;
      return Math.abs(dx) <= half && Math.abs(dy) <= half;
    }
    // Self-anchored cube (e.g. Thunderwave 15ft cube extending from caster in direction angleRad)
    const ux = Math.cos(template.angleRad);
    const uy = Math.sin(template.angleRad);
    const along = dx * ux + dy * uy;
    const perp = Math.abs(-dx * uy + dy * ux);
    return along >= -tokRadiusPx * 0.3 && along <= sizePx + tokRadiusPx * 0.65 && perp <= sizePx / 2 + tokRadiusPx * 0.55;
  }

  if (template.shape === 'cone') {
    // 5e PHB p.204 Cone: width equals distance at any point -> half-angle ≈ 26.6° (30° with grid tolerance)
    if (dist < 2) return false; // Caster's own center is excluded from own cone
    if (dist > sizePx + tokRadiusPx * 0.65) return false;
    const tokAngle = Math.atan2(dy, dx);
    let diff = tokAngle - template.angleRad;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const angularAllowance = Math.PI / 6 + Math.asin(Math.min(0.9, (tokRadiusPx * 0.5) / Math.max(1, dist)));
    return Math.abs(diff) <= angularAllowance;
  }

  return false;
}

/**
 * Computes minimum circular arc span (in radians) covering a set of angles.
 * Used to check whether multiple targets can all fit inside a single 60-degree 5e Cone!
 */
function computeMinAngularSpanRad(angles: number[]): number {
  if (angles.length <= 1) return 0;
  const norm = angles
    .map((a) => {
      let x = a % (Math.PI * 2);
      if (x < 0) x += Math.PI * 2;
      return x;
    })
    .sort((a, b) => a - b);

  let maxGap = 0;
  for (let i = 0; i < norm.length; i++) {
    const cur = norm[i];
    const next = i === norm.length - 1 ? norm[0] + Math.PI * 2 : norm[i + 1];
    maxGap = Math.max(maxGap, next - cur);
  }
  return Math.max(0, Math.PI * 2 - maxGap);
}

export interface TargetValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Strict 5e Manual Multi-Target & Spatial AoE Geometry Validator!
 * Blocks:
 * 1) Multi-targeting with a single-target spell/attack
 * 2) Exceeding maxTargets (or inter-target distance like Hold Person 30ft)
 * 3) Selecting multiple targets too far apart or at impossible angles for an AoE (Sphere/Cube/Cone/Aura)
 */
export function validateManualTargets5e(params: {
  actionName: string;
  attacker?: Combatant;
  targets: Combatant[];
  battleMap?: BattleMapState | null;
  spec: SpellTargetSpec;
  castRangeFt: number;
  allowDeadTargets?: boolean;
}): TargetValidationResult {
  const { actionName, attacker, targets, battleMap, spec, castRangeFt, allowDeadTargets } = params;
  if (spec.mode === 'self' || targets.length === 0) {
    return { ok: true };
  }

  // 0. Faction / Disposition & Dead-Target check
  if (attacker) {
    const disposition = spec.targetDisposition;
    for (const t of targets) {
      if (disposition) {
        const dispCheck = validateTargetDisposition5e({
          actionName,
          actor: attacker,
          target: t,
          disposition,
          allowDeadTarget: allowDeadTargets,
        });
        if (!dispCheck.ok) return dispCheck;
      } else if (!allowDeadTargets && t.type === 'monster' && isCombatantDead(t)) {
        return {
          ok: false,
          reason: `目标【${t.name}】已阵亡（0 HP），无法作为【${actionName}】目标`,
        };
      }
    }
  }

  // 1. Single-target capability enforcement
  if (spec.mode === 'single') {
    if (targets.length > 1) {
      return {
        ok: false,
        reason: `【${actionName}】为单体目标，不能同时锁定 ${targets.length} 个目标（请取消多余目标，仅保留 1 个）`,
      };
    }
    return { ok: true };
  }

  // 2. Multi-target (non-AoE) cap & range & inter-target check
  if (spec.mode === 'multi') {
    if (spec.maxTargets !== undefined && targets.length > spec.maxTargets) {
      return {
        ok: false,
        reason: `【${actionName}】当前环阶最多选择 ${spec.maxTargets} 个目标（你选中了 ${targets.length} 个）`,
      };
    }
    if (battleMap && attacker) {
      const aTok = findTokenForCombatant(attacker, battleMap.tokens);
      const tToks = targets.map((t) => ({ t, tok: findTokenForCombatant(t, battleMap.tokens) }));
      if (aTok) {
        for (const item of tToks) {
          if (!item.tok) continue;
          const d = calcTokenDistanceFt(aTok, item.tok, battleMap.gridSize);
          if (d > castRangeFt) {
            return {
              ok: false,
              reason: `目标【${item.t.name}】距离 ${d} 尺，超出【${actionName}】射程（${castRangeFt} 尺）`,
            };
          }
        }
      }
      if (spec.interTargetMaxFt && tToks.length >= 2) {
        for (let i = 0; i < tToks.length; i++) {
          for (let j = i + 1; j < tToks.length; j++) {
            if (!tToks[i].tok || !tToks[j].tok) continue;
            const pairDist = calcTokenDistanceFt(tToks[i].tok!, tToks[j].tok!, battleMap.gridSize);
            if (pairDist > spec.interTargetMaxFt) {
              return {
                ok: false,
                reason: `目标【${tToks[i].t.name}】与【${tToks[j].t.name}】相距 ${pairDist} 尺，超出【${actionName}】目标间距上限（${spec.interTargetMaxFt} 尺）`,
              };
            }
          }
        }
      }
    }
    return { ok: true };
  }

  // 3. True AoE geometric feasibility check (Sphere / Aura / Cube / Cone)
  if (spec.mode === 'aoe') {
    if (spec.maxTargets !== undefined && targets.length > spec.maxTargets) {
      return {
        ok: false,
        reason: `【${actionName}】最多影响 ${spec.maxTargets} 个目标（当前选中 ${targets.length} 个）`,
      };
    }

    if (!battleMap || !attacker) {
      return { ok: true };
    }

    const g = Math.max(16, battleMap.gridSize || 50);
    const pxPerFt = g / 5;
    const aTok = findTokenForCombatant(attacker, battleMap.tokens);
    const targetPairs = targets
      .map((t) => ({ t, tok: findTokenForCombatant(t, battleMap.tokens) }))
      .filter((x): x is { t: Combatant; tok: MapToken } => Boolean(x.tok));

    if (!aTok || targetPairs.length === 0) {
      return { ok: true };
    }

    const sizeFt = spec.aoeSizeFt || 20;

    if (spec.aoeShape === 'aura') {
      for (const item of targetPairs) {
        const d = calcTokenDistanceFt(aTok, item.tok, g);
        if (d > sizeFt) {
          return {
            ok: false,
            reason: `目标【${item.t.name}】距离你 ${d} 尺，不在【${actionName}】自身 ${sizeFt} 尺半径光环内！`,
          };
        }
      }
      return { ok: true };
    }

    if (spec.aoeShape === 'sphere') {
      // Every target must be reachable within castRange + radius from caster
      for (const item of targetPairs) {
        const d = calcTokenDistanceFt(aTok, item.tok, g);
        if (d > castRangeFt + sizeFt) {
          return {
            ok: false,
            reason: `目标【${item.t.name}】距离 ${d} 尺，超出【${actionName}】最大可达边界（射程 ${castRangeFt} + 半径 ${sizeFt} 尺）！`,
          };
        }
      }
      // Pairwise diameter check: two points further than 2 * radius cannot lie in one circle!
      const diameterFt = sizeFt * 2;
      for (let i = 0; i < targetPairs.length; i++) {
        for (let j = i + 1; j < targetPairs.length; j++) {
          const pairDist = calcTokenDistanceFt(targetPairs[i].tok, targetPairs[j].tok, g);
          if (pairDist > diameterFt) {
            return {
              ok: false,
              reason: `目标【${targetPairs[i].t.name}】与【${targetPairs[j].t.name}】相距 ${pairDist} 尺，超过【${actionName}】球体覆盖直径（${diameterFt} 尺），无法同时命中！`,
            };
          }
        }
      }
      // Check bounding center fits all targets within radius + token tolerance
      if (targetPairs.length >= 2) {
        const cx = targetPairs.reduce((s, p) => s + p.tok.x, 0) / targetPairs.length;
        const cy = targetPairs.reduce((s, p) => s + p.tok.y, 0) / targetPairs.length;
        const maxDistPx = Math.max(
          ...targetPairs.map((p) => {
            const tokR = ((p.tok.sizeInCells || 1) * g) / 2;
            return Math.hypot(p.tok.x - cx, p.tok.y - cy) - tokR * 0.5;
          })
        );
        if (maxDistPx > sizeFt * pxPerFt + g * 0.35) {
          return {
            ok: false,
            reason: `所选 ${targetPairs.length} 个目标过于分散，无法被同一个半径 ${sizeFt} 尺的【${actionName}】球体同时包络！`,
          };
        }
      }
      return { ok: true };
    }

    if (spec.aoeShape === 'cube') {
      if (spec.aoeOrigin === 'self') {
        for (const item of targetPairs) {
          const d = calcTokenDistanceFt(aTok, item.tok, g);
          if (d > sizeFt) {
            return {
              ok: false,
              reason: `目标【${item.t.name}】距离 ${d} 尺，超出自身起【${sizeFt} 尺立方】范围！`,
            };
          }
        }
      } else {
        for (const item of targetPairs) {
          const d = calcTokenDistanceFt(aTok, item.tok, g);
          if (d > castRangeFt + sizeFt) {
            return {
              ok: false,
              reason: `目标【${item.t.name}】距离 ${d} 尺，超出【${actionName}】施法范围！`,
            };
          }
        }
      }
      if (targetPairs.length >= 2) {
        const xs = targetPairs.map((p) => p.tok.x);
        const ys = targetPairs.map((p) => p.tok.y);
        const spanXFt = ((Math.max(...xs) - Math.min(...xs)) / pxPerFt);
        const spanYFt = ((Math.max(...ys) - Math.min(...ys)) / pxPerFt);
        if (spanXFt > sizeFt + 5 || spanYFt > sizeFt + 5) {
          return {
            ok: false,
            reason: `所选目标跨度达 ${Math.round(Math.max(spanXFt, spanYFt))} 尺，超过【${actionName}】${sizeFt} 尺立方边长，无法同时覆盖！`,
          };
        }
      }
      return { ok: true };
    }

    if (spec.aoeShape === 'cone') {
      const angles: number[] = [];
      for (const item of targetPairs) {
        const d = calcTokenDistanceFt(aTok, item.tok, g);
        if (d > sizeFt) {
          return {
            ok: false,
            reason: `目标【${item.t.name}】距离 ${d} 尺，超出【${actionName}】${sizeFt} 尺锥状长度！`,
          };
        }
        angles.push(Math.atan2(item.tok.y - aTok.y, item.tok.x - aTok.x));
      }
      if (angles.length >= 2) {
        const spanRad = computeMinAngularSpanRad(angles);
        const spanDeg = Math.round((spanRad * 180) / Math.PI);
        if (spanDeg > 68) {
          return {
            ok: false,
            reason: `所选目标位于施法者不同方向（张角约 ${spanDeg}° > 60° 锥角），无法被同一道【${actionName}】锥状范围同时覆盖！`,
          };
        }
      }
      return { ok: true };
    }
  }

  return { ok: true };
}

// ============================================================================
// 6. D&D 5e Turn Movement Cost, Opportunity Attack Detection & Class Passives
// ============================================================================

export const IMMOBILIZING_CONDITIONS = ['束缚', '被擒抱', '麻痹', '昏迷', '眩晕', '石化'] as const;

/**
 * Computes movement cost in feet for moving a token from (fromX, fromY) to (toX, toY).
 * Accounts for 5e grid Chebyshev cells (5ft/cell), Prone crawling (x2 cost), and Immobilized (Infinity).
 */
export function calcTokenMoveCostFt(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  gridSize: number,
  conditions: string[] = []
): { baseFt: number; costFt: number; isCrawling: boolean; immobilizedReason?: string } {
  const g = Math.max(16, gridSize || 50);
  const dx = Math.abs(toX - fromX);
  const dy = Math.abs(toY - fromY);
  const cells = Math.max(Math.round(dx / g), Math.round(dy / g));
  const baseFt = cells * 5;

  if (baseFt === 0) {
    return { baseFt: 0, costFt: 0, isCrawling: false };
  }

  const imm = IMMOBILIZING_CONDITIONS.find((c) => conditions.includes(c));
  if (imm) {
    return {
      baseFt,
      costFt: Number.POSITIVE_INFINITY,
      isCrawling: false,
      immobilizedReason: `处于【${imm}】状态，移动速度为 0`,
    };
  }

  const isCrawling = conditions.includes('倒地');
  return {
    baseFt,
    costFt: isCrawling ? baseFt * 2 : baseFt,
    isCrawling,
  };
}

/**
 * Detects hostile creatures whose 5ft melee reach `mover` was within at `fromPos` and exited at `toPos`.
 * Returns [] if `mover.disengaged` is true.
 */
export function findOpportunityAttackThreateners(params: {
  mover: Combatant;
  moverToken: MapToken;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  battleMap: BattleMapState;
  combatants: Combatant[];
  getObserverSenses?: (c: Combatant) => string | undefined;
}): Combatant[] {
  const { mover, moverToken, fromX, fromY, toX, toY, battleMap, combatants, getObserverSenses } = params;
  const startTok: MapToken = { ...moverToken, x: fromX, y: fromY };
  const endTok: MapToken = { ...moverToken, x: toX, y: toY };
  const g = battleMap.gridSize || 50;

  const threateners: Combatant[] = [];
  for (const other of combatants) {
    if (other.id === mover.id) continue;
    if ((other.hp ?? 1) <= 0) continue;
    if (other.surprised || other.conditions.includes('受惊') || other.banished || other.slowedActive) continue;
    if (other.conditions.some((c) => c === '昏迷' || c === '麻痹' || c === '眩晕' || c === '石化' || c === '失能')) continue;
    if (!isTargetHostileTo(other, mover)) continue;
    if (other.turnEconomy && other.turnEconomy.reactions <= 0) continue;

    // 5e PHB p.169 Sentinel feat: ignores Disengage! Otherwise Disengage prevents OA.
    if (mover.disengaged && !other.hasSentinelFeat) continue;
    // V28: PHB p.168 Mobile feat: targets attacked in melee by mover this turn cannot make OA against mover!
    if (mover.mobileAttackedTargetIds?.includes(other.id)) continue;

    const otherTok = findTokenForCombatant(other, battleMap.tokens);
    if (!otherTok || otherTok.isHidden) continue;

    const reachFt = other.meleeReachFt || 5;
    const startDist = calcTokenDistanceFt(startTok, otherTok, g);
    const endDist = calcTokenDistanceFt(endTok, otherTok, g);
    const leftReach = startDist <= reachFt && endDist > reachFt;
    // 5e PHB p.168 Polearm Master (PAM): provokes OA when a creature ENTERS your reach!
    const enteredPamReach = Boolean(other.hasPamFeat) && startDist > reachFt && endDist <= reachFt;

    if (leftReach || enteredPamReach) {
      // PHB p.195: Opportunity Attacks require SEEING the creature!
      const obsSenses = [other.statBlock?.senses || '', getObserverSenses?.(other) || '']
        .filter(Boolean)
        .join(' ');
      const sight = canCreatureSeeTarget5e({
        observerId: other.id,
        observerConditions: other.conditions,
        observerSensesText: obsSenses,
        targetId: mover.id,
        targetConditions: mover.conditions,
        distanceFt: leftReach ? startDist : endDist,
      });
      if (!sight.canSee) continue;
      threateners.push(other);
    }
  }
  return threateners;
}

/** Bard Lv.2+ Jack of All Trades: half PB rounded down to non-proficient checks & initiative */
export function hasJackOfAllTrades5e(character: CharacterSheet): boolean {
  return resolveClassIdByName(character.className) === 'bard' && character.level >= 2;
}

/** Paladin Lv.6+ Aura of Protection: +max(1, CHA mod) to all saving throws */
export function getPaladinAuraBonus5e(character: CharacterSheet): number {
  if (resolveClassIdByName(character.className) !== 'paladin' || character.level < 6) return 0;
  return Math.max(1, calcAbilityMod(character.abilities.cha));
}

/** Champion Fighter Improved/Superior Critical: 19 at Lv.3+, 18 at Lv.15+ */
export function getChampionCritThreshold5e(character: CharacterSheet): number {
  if (resolveClassIdByName(character.className) === 'fighter' && character.subclass === '冠军勇士') {
    if (character.level >= 15) return 18;
    if (character.level >= 3) return 19;
  }
  return 20;
}

/** Rogue Lv.11+ Reliable Talent: proficient skill d20 rolls of 9 or lower count as 10 */
export function hasReliableTalent5e(character: CharacterSheet): boolean {
  return resolveClassIdByName(character.className) === 'rogue' && character.level >= 11;
}

/** Rogue / Monk Lv.7+ Evasion: DEX save half-damage -> 0 on pass, half on fail */
export function hasEvasion5e(character: CharacterSheet): boolean {
  const id = resolveClassIdByName(character.className);
  return (id === 'rogue' || id === 'monk') && character.level >= 7;
}

export function getCharacterSkillBonus5e(
  character: CharacterSheet,
  skillKey: SkillKey
): { bonus: number; jackApplied: boolean } {
  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const sk = SKILL_LIST.find((s) => s.key === skillKey);
  const abMod = calcAbilityMod(character.abilities[sk?.ability || 'wis']);
  const prof = character.skills[skillKey] || 0;
  if (prof === 0 && hasJackOfAllTrades5e(character)) {
    return { bonus: abMod + Math.floor(pb / 2), jackApplied: true };
  }
  return { bonus: abMod + prof * pb, jackApplied: false };
}

export function getCharacterSaveBonus5e(
  character: CharacterSheet,
  abilityKey: AbilityKey
): { bonus: number; auraBonus: number; eqSaveBonus: number } {
  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const abMod = calcAbilityMod(character.abilities[abilityKey]);
  const prof = character.savingThrows[abilityKey] || 0;
  const auraBonus = getPaladinAuraBonus5e(character);
  const eqSaveBonus = computeEquipmentDerivedStats5e(character).saveBonus;
  return { bonus: abMod + prof * pb + auraBonus + eqSaveBonus, auraBonus, eqSaveBonus };
}

export function getCharacterInitBonus5e(character: CharacterSheet): number {
  if (character.initBonusOverride !== null) return character.initBonusOverride;
  const dexMod = calcAbilityMod(character.abilities.dex);
  const jack = hasJackOfAllTrades5e(character)
    ? Math.floor((character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level)) / 2)
    : 0;
  const feats = getCharacterFeatsAndInvocations5e(character);
  const alertBonus = feats.alert ? 5 : 0;
  return dexMod + jack + alertBonus;
}

// ============================================================================
// 8. V11: Reach Detection, Incapacitation, Faction Disposition & OA Validation
// ============================================================================

/** Computes a character's maximum melee reach (10ft if carrying a Reach weapon, else 5ft). */
export function getCharacterMeleeReachFt(character: CharacterSheet): number {
  let maxReach = 5;
  for (const atk of character.attacks || []) {
    if (atk.attackType !== 'melee') continue;
    const r = inferAttackRangeFt(atk);
    const reach = r.kind === 'melee' ? r.normalFt : (r.meleeReachFt ?? 0);
    if (reach > maxReach) {
      maxReach = reach;
    }
  }
  return maxReach;
}

/** Computes a monster's maximum melee reach from its MonsterStatBlock actions (e.g. 10ft for Young Red Dragon / Ogre). */
export function inferMonsterMeleeReachFt(actions?: MonsterAction[]): number {
  let maxReach = 5;
  for (const act of actions || []) {
    if (act.attackBonus === undefined) continue;
    const r = parseRangeStringFt(act.range, 'melee');
    if (r.kind === 'melee' && r.normalFt > maxReach) {
      maxReach = r.normalFt;
    }
  }
  return maxReach;
}

/**
 * 5e Pack Tactics (Wolf, Kobold, etc.): returns true when attacker has Pack Tactics
 * AND at least one other living, non-incapacitated allied monster is within 5ft of target.
 */
export function hasPackTacticsAdvantage5e(params: {
  attacker: Combatant;
  target?: Combatant;
  battleMap?: BattleMapState | null;
  combatants: Combatant[];
}): boolean {
  const { attacker, target, battleMap, combatants } = params;
  if (!target || !battleMap) return false;
  const hasTrait = Boolean(
    attacker.statBlock?.traits?.some((t) => /集群战术|Pack Tactics/i.test(t.name))
  );
  if (!hasTrait) return false;

  const targetTok = findTokenForCombatant(target, battleMap.tokens);
  if (!targetTok) return false;

  for (const ally of combatants) {
    if (ally.id === attacker.id || ally.id === target.id) continue;
    if (!isTargetAllyOf(attacker, ally)) continue;
    if (isCombatantDead(ally) || isCombatantIncapacitated(ally.conditions, ally.hp).incapacitated) continue;
    const allyTok = findTokenForCombatant(ally, battleMap.tokens);
    if (!allyTok) continue;
    const dist = calcTokenDistanceFt(allyTok, targetTok, battleMap.gridSize);
    if (dist <= 5) return true;
  }
  return false;
}

/** Unified dead-combatant check that works on BOTH DM (hp <= 0) and anti-spoiler PL (healthTier === 'dead') views. */
export function isCombatantDead(c: Pick<Combatant, 'hp' | 'healthTier'>): boolean {
  return c.healthTier === 'dead' || (c.hp !== undefined && c.hp <= 0);
}

/** 5e Incapacitated check (HP <= 0, or Paralyzed / Unconscious / Stunned): forbids Actions, Bonus Actions & Reactions! */
export function isCombatantIncapacitated(
  conditions: string[] = [],
  hp?: number
): { incapacitated: boolean; reason?: string } {
  if (hp !== undefined && hp <= 0) {
    return { incapacitated: true, reason: '生命值归 0（昏迷濒死）' };
  }
  const culprit = conditions.find(
    (c) => c === '麻痹' || c === '昏迷' || c === '眩晕' || c === '石化' || c === '失能'
  );
  if (culprit) {
    return { incapacitated: true, reason: `陷入【${culprit}】（失能状态，无法执行动作、附赠动作或反应）` };
  }
  return { incapacitated: false };
}

/** V27: Resolves effective faction ('ally' | 'neutral' | 'hostile' | 'third_party') for any Combatant or MapToken. */
export function getEffectiveFaction(
  entity:
    | { faction?: 'ally' | 'neutral' | 'hostile' | 'third_party'; type?: 'pc' | 'npc' | 'monster'; kind?: 'PC' | 'NPC' | 'Monster' | 'Companion' }
    | null
    | undefined
): 'ally' | 'neutral' | 'hostile' | 'third_party' {
  if (!entity) return 'neutral';
  if (entity.faction) return entity.faction;
  if (entity.type === 'monster' || entity.kind === 'Monster') return 'hostile';
  return 'ally';
}

/** True when two entities actively belong to the same allied side. */
export function isTargetAllyOf(
  actor: Pick<Combatant, 'id' | 'type' | 'faction' | 'factionGroup'>,
  target: Pick<Combatant, 'id' | 'type' | 'faction' | 'factionGroup'>
): boolean {
  if (actor.id === target.id) return true;
  const aF = getEffectiveFaction(actor);
  const tF = getEffectiveFaction(target);
  if (aF === 'ally' && tF === 'ally') return true;
  if (aF === 'hostile' && tF === 'hostile') return true;
  if (aF === 'third_party' && tF === 'third_party') {
    return Boolean(actor.factionGroup && target.factionGroup && actor.factionGroup === target.factionGroup);
  }
  return false;
}

/** True when two entities are actively hostile to each other (triggers OA, flanking, ranged-in-melee, etc.). */
export function isTargetHostileTo(
  actor: Pick<Combatant, 'id' | 'type' | 'faction' | 'factionGroup'>,
  target: Pick<Combatant, 'id' | 'type' | 'faction' | 'factionGroup'>
): boolean {
  if (actor.id === target.id) return false;
  const aF = getEffectiveFaction(actor);
  const tF = getEffectiveFaction(target);
  if (aF === 'neutral' || tF === 'neutral') return false;
  if (aF === 'ally') return tF === 'hostile' || tF === 'third_party';
  if (aF === 'hostile') return tF === 'ally' || tF === 'third_party';
  // third_party is hostile to ally, hostile, and other-group third_party!
  if (aF === 'third_party') {
    if (tF === 'third_party' && actor.factionGroup && target.factionGroup && actor.factionGroup === target.factionGroup) {
      return false;
    }
    return true;
  }
  return false;
}

/** True when combatant is a non-PC enemy whose exact HP/AC should be masked from PLs. */
export function isCombatantHostileToParty(
  c: Pick<Combatant, 'type' | 'faction'>
): boolean {
  if (c.type === 'pc') return false;
  const f = getEffectiveFaction(c);
  return f === 'hostile' || f === 'third_party';
}

export function validateTargetDisposition5e(params: {
  actionName: string;
  actor: Combatant;
  target: Combatant;
  disposition: TargetDisposition5e;
  allowDeadTarget?: boolean;
}): TargetValidationResult {
  const { actionName, actor, target, disposition, allowDeadTarget } = params;
  const isSelf = actor.id === target.id;
  const isAlly = isTargetAllyOf(actor, target);
  const targetFaction = getEffectiveFaction(target);
  const isDead = isCombatantDead(target);

  if (disposition === 'self') {
    if (!isSelf) {
      return { ok: false, reason: `【${actionName}】仅可对自身释放` };
    }
    return { ok: true };
  }

  if (disposition === 'ally') {
    // Allow healing/buffing allies OR willing neutral bystanders (e.g. saving an injured town NPC)
    if (!isAlly && targetFaction !== 'neutral') {
      return { ok: false, reason: `【${actionName}】仅可对盟友、中立或自身释放，不能对敌对单位【${target.name}】使用` };
    }
    return { ok: true };
  }

  if (disposition === 'ally_other') {
    if (isSelf) {
      return { ok: false, reason: `【${actionName}】仅可对除自身以外的盟友释放` };
    }
    if (!isAlly && targetFaction !== 'neutral') {
      return { ok: false, reason: `【${actionName}】仅可对盟友或中立单位释放，不能对敌对单位【${target.name}】使用` };
    }
    return { ok: true };
  }

  if (disposition === 'enemy') {
    if (isSelf) {
      return { ok: false, reason: `【${actionName}】不能以自身为目标` };
    }
    if (isAlly) {
      return { ok: false, reason: `【${actionName}】仅可对敌对或中立目标释放，不能对友方盟友【${target.name}】使用` };
    }
    if (!allowDeadTarget && isDead) {
      return { ok: false, reason: `目标【${target.name}】已阵亡（0 HP），无法对其释放【${actionName}】` };
    }
    return { ok: true };
  }

  // 'any'
  if (!allowDeadTarget && isDead && target.type !== 'pc') {
    return { ok: false, reason: `目标【${target.name}】已阵亡（0 HP），无法作为【${actionName}】目标` };
  }
  return { ok: true };
}

export interface OpportunityAttackEval {
  ok: boolean;
  reason?: string;
  usedWindow?: boolean;
  reachFt: number;
  distanceFt?: number;
}

/**
 * Unified 5e Opportunity Attack Pre-Condition Validator:
 * 1) Attacker must not be Incapacitated (0 HP / Paralyzed / Unconscious / Stunned) or Blinded (must SEE mover)
 * 2) Target must exist, be hostile (enemy), and alive (HP > 0)
 * 3) Target must either be the mover of an active OA Window for this attacker, OR currently within attacker's melee reach (5ft/10ft)
 */
export function evaluateOpportunityAttack5e(params: {
  attacker?: Combatant;
  attackerConditions: string[];
  attackerSensesText?: string;
  attackerHp: number;
  attackerReachFt: number;
  target?: Combatant;
  battleMap?: BattleMapState | null;
  activeOaWindow?: OpportunityAttackWindow | null;
}): OpportunityAttackEval {
  const {
    attacker,
    attackerConditions,
    attackerSensesText,
    attackerHp,
    attackerReachFt,
    target,
    battleMap,
    activeOaWindow,
  } = params;
  const reachFt = Math.max(5, attackerReachFt || 5);

  const incap = isCombatantIncapacitated(attackerConditions, attackerHp);
  if (incap.incapacitated) {
    return { ok: false, reason: incap.reason, reachFt };
  }
  if (!target) {
    return { ok: false, reason: '请先锁定 1 名处于近战触及内（或刚离开触及）的敌对目标', reachFt };
  }
  const obsSenses = [attacker?.statBlock?.senses || '', attackerSensesText || ''].filter(Boolean).join(' ');
  let liveDistFt: number | undefined;
  if (battleMap && attacker) {
    const aTok = findTokenForCombatant(attacker, battleMap.tokens);
    const tTok = findTokenForCombatant(target, battleMap.tokens);
    if (aTok && tTok) liveDistFt = calcTokenDistanceFt(aTok, tTok, battleMap.gridSize);
  }
  const sightCheck = canCreatureSeeTarget5e({
    observerId: attacker?.id,
    observerConditions: attackerConditions,
    observerSensesText: obsSenses,
    targetId: target.id,
    targetConditions: target.conditions,
    distanceFt: liveDistFt ?? reachFt,
  });
  if (!sightCheck.canSee) {
    return {
      ok: false,
      reason: `${sightCheck.reason}，无法发动借机攻击（PHB p.195 借机攻击须看见目标）`,
      reachFt,
    };
  }
  if (attacker) {
    const disp = validateTargetDisposition5e({
      actionName: '借机攻击',
      actor: attacker,
      target,
      disposition: 'enemy',
      allowDeadTarget: false,
    });
    if (!disp.ok) {
      return { ok: false, reason: disp.reason, reachFt };
    }
  } else if (target.type !== 'monster') {
    return { ok: false, reason: `借机攻击仅可对敌对目标发动，不能攻击盟友【${target.name}】`, reachFt };
  } else if (isCombatantDead(target)) {
    return { ok: false, reason: `目标【${target.name}】已阵亡，无法发动借机攻击`, reachFt };
  }

  // If server opened an active Opportunity Attack window for this exact mover & attacker -> VALID!
  if (
    activeOaWindow &&
    attacker &&
    activeOaWindow.moverCombatantId === target.id &&
    activeOaWindow.eligibleCombatantIds.includes(attacker.id)
  ) {
    return { ok: true, usedWindow: true, reachFt };
  }

  // Otherwise check live Battle Map melee reach (5ft or 10ft Reach weapon)
  if (battleMap && attacker) {
    const aTok = findTokenForCombatant(attacker, battleMap.tokens);
    const tTok = findTokenForCombatant(target, battleMap.tokens);
    if (aTok && tTok) {
      const dist = calcTokenDistanceFt(aTok, tTok, battleMap.gridSize);
      if (dist > reachFt) {
        return {
          ok: false,
          reason: `目标【${target.name}】距离 ${dist} 尺，超出近战触及（${reachFt} 尺）且未触发借机窗口`,
          reachFt,
          distanceFt: dist,
        };
      }
      return { ok: true, reachFt, distanceFt: dist };
    }
  }

  return { ok: true, reachFt };
}

/**
 * 5e PHB p.195 Grapple / Shove size limit:
 * Cannot grapple or shove a creature more than 1 size category larger than the actor.
 * (sizeInCells: 1 = Small/Medium, 2 = Large, 3 = Huge, 4 = Gargantuan)
 */
export function validateGrappleOrShoveSize5e(params: {
  actionName: string;
  actor?: Combatant;
  target?: Combatant;
  battleMap?: BattleMapState | null;
}): TargetValidationResult {
  const { actionName, actor, target, battleMap } = params;
  if (!actor || !target) return { ok: true };

  const getSize = (c: Combatant): number => {
    const tok = battleMap ? findTokenForCombatant(c, battleMap.tokens) : undefined;
    if (tok?.sizeInCells && tok.sizeInCells >= 1) return tok.sizeInCells;
    if (c.statBlock?.sizeInCells && c.statBlock.sizeInCells >= 1) return c.statBlock.sizeInCells;
    const st = c.statBlock?.sizeAndType || '';
    if (st.includes('超巨型')) return 4;
    if (st.includes('巨型')) return 3;
    if (st.includes('大型')) return 2;
    return 1;
  };

  const actorSize = getSize(actor);
  const targetSize = getSize(target);
  if (targetSize > actorSize + 1) {
    const sizeLabel = (n: number) =>
      n >= 4 ? '超巨型' : n === 3 ? '巨型' : n === 2 ? '大型' : '中/小型';
    return {
      ok: false,
      reason: `体型悬殊：【${target.name}】（${sizeLabel(targetSize)}）比【${actor.name}】（${sizeLabel(actorSize)}）大超过 1 个体型，无法执行【${actionName}】！`,
    };
  }
  return { ok: true };
}

/** Computes a combatant's 5e Passive Perception (10 + Perception bonus). */
export function getCombatantPassivePerception5e(
  c: Combatant,
  pcPassivePerception?: number
): number {
  if (c.type === 'pc') {
    return pcPassivePerception ?? 10;
  }
  const sb = c.statBlock;
  if (sb) {
    const percSkill = sb.skills?.find((s) => s.key === 'perception');
    if (percSkill) return 10 + percSkill.bonus;
    if (sb.senses) {
      const m = /被动察觉\s*(\d+)/.exec(sb.senses);
      if (m) return parseInt(m[1], 10);
    }
    return 10 + calcAbilityMod(sb.abilities?.wis ?? 10);
  }
  return 10;
}

// ============================================================================
// 8. 5e Cover, Exhaustion (Lv.1-6), Bonus Action Spell Rule & Equipment Engine
// ============================================================================

export function computeCoverBonus5e(cover?: CoverLevel): number {
  if (cover === 'half') return 2;
  if (cover === 'three_quarters') return 5;
  return 0;
}

export function hasTotalCover5e(cover?: CoverLevel): boolean {
  return cover === 'total';
}

export interface ExhaustionEffects5e {
  level: number;
  abilityCheckDisadv: boolean;
  speedHalved: boolean;
  attackSaveDisadv: boolean;
  maxHpHalved: boolean;
  speedZero: boolean;
  dead: boolean;
  summary: string;
}

export function getExhaustionEffects5e(rawLevel?: number): ExhaustionEffects5e {
  const level = Math.max(0, Math.min(6, Math.floor(rawLevel || 0)));
  const parts: string[] = [];
  if (level >= 1) parts.push('属性检定劣势');
  if (level >= 2 && level < 5) parts.push('移速减半');
  if (level >= 3) parts.push('攻击与豁免劣势');
  if (level >= 4) parts.push('HP上限减半');
  if (level >= 5) parts.push('移速归0');
  if (level >= 6) parts.push('死亡');
  return {
    level,
    abilityCheckDisadv: level >= 1,
    speedHalved: level >= 2 && level < 5,
    attackSaveDisadv: level >= 3,
    maxHpHalved: level >= 4,
    speedZero: level >= 5,
    dead: level >= 6,
    summary: level > 0 ? `力竭 ${level} 级：${parts.join(' / ')}` : '',
  };
}

/**
 * 5e PHB p.202 Bonus Action Spellcasting Rule:
 * If you cast any spell as a Bonus Action this turn, the ONLY other spell you can cast
 * during the same turn is a Cantrip (level 0) with a casting time of 1 Action.
 */
export function validateBonusActionSpellRule5e(params: {
  bonusLeveledSpellCast?: boolean;
  actionLeveledSpellCast?: boolean;
  spellLevel: number;
  actionCost: 'action' | 'bonus' | 'reaction' | 'free';
}): { ok: boolean; reason?: string } {
  if (params.bonusLeveledSpellCast && params.actionCost === 'action' && params.spellLevel > 0) {
    return {
      ok: false,
      reason: '5e 规则（PHB p.202）：本回合已使用附赠动作施法，标准动作施法仅限 0 环戏法！',
    };
  }
  if (params.actionLeveledSpellCast && params.actionCost === 'bonus') {
    return {
      ok: false,
      reason: '5e 规则（PHB p.202）：本回合已用标准动作施放环阶法术，同回合无法再以附赠动作施法！',
    };
  }
  return { ok: true };
}

export interface EquipmentDerivedStats5e {
  computedAc: number | null;
  acFormula?: string;
  saveBonus: number;
  speedBonus: number;
  stealthDisadvantage: boolean;
  resistances: string[];
  attunedCount: number;
  equippedWeaponAttacks: CharacterAttack[];
}

export function computeEquipmentDerivedStats5e(character: CharacterSheet): EquipmentDerivedStats5e {
  const inv: InventoryItem[] = character.inventory || [];
  const dexMod = calcAbilityMod(character.abilities.dex);
  const featInv = getCharacterFeatsAndInvocations5e(character);

  let armorBase: number | null = null;
  let armorFormula = '';
  let flatAcBonus = 0;
  let saveBonus = 0;
  let speedBonus = 0;
  let stealthDisadvantage = false;
  const resSet = new Set<string>();
  let attunedCount = 0;
  const equippedWeaponAttacks: CharacterAttack[] = [];

  for (const item of inv) {
    if (item.attuned) attunedCount += 1;
    if (!item.equipped) continue;
    const magicActive = !item.requiresAttunement || Boolean(item.attuned);

    if (item.kind === 'armor' && item.armorBaseAc !== undefined) {
      let ac = item.armorBaseAc;
      if (item.armorCategory === 'light') {
        ac = item.armorBaseAc + dexMod;
        armorFormula = `${item.name}(${item.armorBaseAc}+敏捷${dexMod >= 0 ? `+${dexMod}` : dexMod})`;
      } else if (item.armorCategory === 'medium') {
        const capMax = featInv.mediumArmorMaster ? 3 : 2;
        const capped = Math.min(capMax, dexMod);
        ac = item.armorBaseAc + capped;
        armorFormula = `${item.name}(${item.armorBaseAc}+敏捷${capped >= 0 ? `+${capped}` : capped})`;
      } else {
        armorFormula = `${item.name}(${item.armorBaseAc})`;
        // 5e PHB p.144 Heavy Armor STR requirement: -10ft speed if STR < strengthReq (Dwarf exempt!)
        if (
          item.strengthReq &&
          (character.abilities?.str ?? 10) < item.strengthReq &&
          !getRacialPassives5e(character.race).dwarvenResilience
        ) {
          speedBonus -= 10;
        }
      }
      armorBase = ac;
      if (item.stealthDisadvantage && !(item.armorCategory === 'medium' && featInv.mediumArmorMaster)) {
        stealthDisadvantage = true;
      }
    }

    if (item.acBonus && (item.kind === 'shield' || magicActive)) {
      flatAcBonus += item.acBonus;
    }
    if (item.saveBonus && magicActive) {
      saveBonus += item.saveBonus;
    }
    if (item.speedBonus && magicActive) {
      speedBonus += item.speedBonus;
    }
    if (item.resistances && magicActive) {
      item.resistances.forEach((r) => resSet.add(r));
    }
    if (item.kind === 'weapon' && item.linkedAttack) {
      const profCheck = isCharacterProficientWithWeapon5e(character, item.linkedAttack.name);
      const inferredProps = inferWeaponProperties5e(item.linkedAttack);
      const versatileExpr =
        item.linkedAttack.versatileDamageExpr ||
        inferVersatileDamageExpr5e(item.linkedAttack.name, item.linkedAttack.damageExpr);
      equippedWeaponAttacks.push({
        ...item.linkedAttack,
        weaponProperties: inferredProps,
        versatileDamageExpr: versatileExpr,
        proficient: profCheck.proficient,
        sourceItemId: item.id,
        id: `eq-${item.id}`,
      });
    }
  }

  // Merge 5e racial resistances (Dwarf Poison, Tiefling Fire, Dragonborn Draconic Ancestry)
  for (const rr of getRacialResistances5e(character.race, character.featuresAndNotes)) {
    resSet.add(rr);
  }

  const fightingStyles = getCharacterFightingStyles5e(character);

  // V25: Dual Wielder feat (+1 AC while wielding a separate melee weapon in each hand!)
  const eqMeleeCount = equippedWeaponAttacks.filter((a) => a.attackType === 'melee').length;
  const hasShieldEq = inv.some((i) => i.equipped && i.kind === 'shield');
  if (featInv.dualWielder && !hasShieldEq && eqMeleeCount >= 2) {
    flatAcBonus += 1;
  }

  let computedAc: number | null = null;
  if (armorBase !== null) {
    const defenseBonus = fightingStyles.defense ? 1 : 0;
    computedAc = armorBase + flatAcBonus + defenseBonus;
    if (defenseBonus > 0) {
      armorFormula = `${armorFormula}+防御(+1)`;
    }
  } else {
    // Always compute unarmored AC so unequipping armor properly drops AC back to unarmored baseline!
    const cls = character.className || '';
    let baseUnarmored = 10 + dexMod;
    if (featInv.draconicResilience) {
      baseUnarmored = Math.max(baseUnarmored, 13 + dexMod);
    }
    if (cls.includes('野蛮人')) {
      baseUnarmored = Math.max(baseUnarmored, 10 + dexMod + calcAbilityMod(character.abilities.con));
    } else if (cls.includes('武僧') && !hasShieldEq) {
      baseUnarmored = Math.max(baseUnarmored, 10 + dexMod + calcAbilityMod(character.abilities.wis));
    }
    computedAc = baseUnarmored + flatAcBonus;
    armorFormula = featInv.draconicResilience
      ? `龙脉鳞甲(${baseUnarmored})${flatAcBonus > 0 ? `+装备(${flatAcBonus})` : ''}`
      : `无甲(${baseUnarmored})${flatAcBonus > 0 ? `+装备(${flatAcBonus})` : ''}`;
  }

  return {
    computedAc,
    acFormula: armorFormula || undefined,
    saveBonus,
    speedBonus,
    stealthDisadvantage,
    resistances: Array.from(resSet),
    attunedCount,
    equippedWeaponAttacks,
  };
}

// ============================================================================
// 9. 5e Racial Passives, Weapon Proficiency & Token Space Occupancy Engine
// ============================================================================

export interface RacialPassives5e {
  /** Halfling Lucky: automatically reroll Natural 1 on d20 attacks, checks & saves */
  luckyReroll1: boolean;
  /** Halfling Brave: advantage on saves against Frightened */
  braveAdvVsFrightened: boolean;
  /** Half-Orc Relentless Endurance: 1/long rest drop to 1 HP instead of 0 HP */
  relentlessEndurance: boolean;
  /** Half-Orc Savage Attacks: add +1 weapon damage die on melee weapon critical hit */
  savageAttacks: boolean;
  /** Elf / Half-Elf Fey Ancestry: advantage on saves vs Charmed & immune to magical sleep */
  feyAncestry: boolean;
  /** Dwarf Dwarven Resilience: Poison resistance & advantage on saves vs Poison */
  dwarvenResilience: boolean;
  /** Gnome Cunning: advantage on INT/WIS/CHA saving throws against magic */
  gnomeCunning: boolean;
  /** Tiefling Hellish Resistance: Fire resistance */
  hellishResistance: boolean;
  badges: string[];
}

export function getRacialPassives5e(race?: string): RacialPassives5e {
  const r = (race || '').trim();
  const isHalfling = /半身人|halfling/i.test(r);
  const isHalfOrc = /半兽人|half-?orc/i.test(r);
  const isElfOrHalfElf = /精灵|elf/i.test(r);
  const isDwarf = /矮人|dwarf/i.test(r);
  const isGnome = /侏儒|gnome/i.test(r);
  const isTiefling = /提夫林|tiefling/i.test(r);

  const badges: string[] = [];
  if (isHalfling) badges.push('🍀 幸运(出1重骰)', '勇敢(抗恐慌优势)');
  if (isHalfOrc) badges.push('💪 坚韧不屈(1HP不倒)', '🪓 凶蛮攻击(重击+1骰)');
  if (isElfOrHalfElf) badges.push('🌿 精类血统(抗魅惑优势)');
  if (isDwarf) badges.push('🍺 矮人韧性(毒抗/毒豁优势)');
  if (isGnome) badges.push('🧠 侏儒狡黠(智感魅魔豁优势)');
  if (isTiefling) badges.push('🔥 炼狱抗性(火焰抗性)');

  return {
    luckyReroll1: isHalfling,
    braveAdvVsFrightened: isHalfling,
    relentlessEndurance: isHalfOrc,
    savageAttacks: isHalfOrc,
    feyAncestry: isElfOrHalfElf,
    dwarvenResilience: isDwarf,
    gnomeCunning: isGnome,
    hellishResistance: isTiefling,
    badges,
  };
}

/** Extracts 1 single die (e.g. '2d6+3' -> '1d6', '1d8+4' -> '1d8') for Half-Orc Savage Attacks */
export function extractSingleWeaponDie5e(damageExpr: string): string | null {
  const m = /(\d*)[dD](\d+)/.exec(damageExpr || '');
  if (!m) return null;
  return `1d${m[2]}`;
}

const SIMPLE_WEAPONS_REGEX =
  /匕首|短棒|木棒|大棒|手斧|标枪|轻锤|硬头锤|钉头锤|长棍|镰刀|矛|短矛|轻弩|飞镖|短弓|投石索|徒手|拳/;
const MARTIAL_WEAPONS_REGEX =
  /战斧|链枷|大砍刀|巨斧|巨剑|长戟|骑枪|长剑|巨锤|流星锤|长矛|刺剑|弯刀|短剑|三叉戟|战镐|战锤|鞭|吹箭|手弩|重弩|长弓|捕网/;

export function isCharacterProficientWithWeapon5e(
  character: Pick<CharacterSheet, 'className' | 'race' | 'proficienciesText'>,
  weaponName: string
): { proficient: boolean; category: 'simple' | 'martial' | 'unarmed' | 'unknown'; reason: string } {
  const w = (weaponName || '').trim();
  if (!w || /徒手|拳|法术|戏法|火焰箭|冷冻射线|魔能爆|圣火/.test(w)) {
    return { proficient: true, category: 'unarmed', reason: '徒手/法术攻击默认熟练' };
  }

  const clsId = resolveClassIdByName(character.className || '');
  const race = character.race || '';
  const profText = character.proficienciesText || '';

  const isMartial = MARTIAL_WEAPONS_REGEX.test(w);
  const isSimple = !isMartial && SIMPLE_WEAPONS_REGEX.test(w);
  const category: 'simple' | 'martial' | 'unknown' = isMartial
    ? 'martial'
    : isSimple
      ? 'simple'
      : 'unknown';

  // Explicit mention in proficienciesText always counts
  if (profText.includes(w)) {
    return { proficient: true, category, reason: '熟练项列表包含此武器' };
  }
  if (isMartial && /军用武器/.test(profText)) {
    return { proficient: true, category, reason: '具备军用武器熟练' };
  }
  if (isSimple && /简易武器/.test(profText)) {
    return { proficient: true, category, reason: '具备简易武器熟练' };
  }

  // Racial Weapon Proficiencies (PHB)
  if (/精灵/.test(race) && !/半精灵/.test(race) && /长剑|短剑|短弓|长弓/.test(w)) {
    return { proficient: true, category, reason: '精灵武器训练熟练' };
  }
  if (/矮人/.test(race) && /战斧|手斧|轻锤|战锤/.test(w)) {
    return { proficient: true, category, reason: '矮人战斗训练熟练' };
  }

  // Class Weapon Proficiencies (all 12 5e SRD classes)
  if (['barbarian', 'fighter', 'paladin', 'ranger'].includes(clsId)) {
    return { proficient: true, category, reason: '职业具备全部简易与军用武器熟练' };
  }
  if (['cleric', 'warlock'].includes(clsId)) {
    if (isSimple) return { proficient: true, category, reason: '职业具备简易武器熟练' };
    return { proficient: false, category, reason: `${character.className}默认不熟练军用武器【${w}】（不加 PB）` };
  }
  if (clsId === 'bard') {
    if (isSimple || /手弩|长剑|刺剑|短剑/.test(w)) {
      return { proficient: true, category, reason: '吟游诗人武器熟练' };
    }
    return { proficient: false, category, reason: `吟游诗人默认不熟练【${w}】（不加 PB）` };
  }
  if (clsId === 'rogue') {
    if (isSimple || /手弩|长剑|刺剑|短剑/.test(w)) {
      return { proficient: true, category, reason: '游荡者武器熟练' };
    }
    return { proficient: false, category, reason: `游荡者默认不熟练【${w}】（不加 PB）` };
  }
  if (clsId === 'monk') {
    if (isSimple || /短剑/.test(w)) {
      return { proficient: true, category, reason: '武僧简易武器与短剑熟练' };
    }
    return { proficient: false, category, reason: `武僧默认不熟练【${w}】（不加 PB）` };
  }
  if (clsId === 'druid') {
    if (/木棒|匕首|飞镖|标枪|硬头锤|钉头锤|长棍|弯刀|镰刀|投石索|矛|短矛/.test(w)) {
      return { proficient: true, category, reason: '德鲁伊武器熟练' };
    }
    return { proficient: false, category, reason: `德鲁伊默认不熟练【${w}】（不加 PB）` };
  }
  if (clsId === 'wizard' || clsId === 'sorcerer') {
    if (/匕首|飞镖|投石索|长棍|轻弩/.test(w)) {
      return { proficient: true, category, reason: '奥术施法者基础武器熟练' };
    }
    return { proficient: false, category, reason: `${character.className}默认不熟练【${w}】（不加 PB）` };
  }

  return { proficient: !isMartial, category, reason: isMartial ? '默认未熟练军用武器' : '默认熟练' };
}

export interface TokenOccupancyResult {
  ok: boolean;
  reason?: string;
  /** Extra difficult-terrain cost (ft) from moving through allied or much-larger/smaller creature spaces */
  extraDifficultFt: number;
  passedAllyNames: string[];
}

function getTokenCellRect(
  x: number,
  y: number,
  sizeInCells: number,
  gridSize: number
): { minC: number; maxC: number; minR: number; maxR: number } {
  const g = Math.max(16, gridSize || 50);
  const sz = Math.max(1, Math.round(sizeInCells || 1));
  const half = (sz * g) / 2;
  const minC = Math.round((x - half) / g);
  const minR = Math.round((y - half) / g);
  return { minC, maxC: minC + sz - 1, minR, maxR: minR + sz - 1 };
}

function rectsOverlap(
  a: { minC: number; maxC: number; minR: number; maxR: number },
  b: { minC: number; maxC: number; minR: number; maxR: number }
): boolean {
  return a.minC <= b.maxC && a.maxC >= b.minC && a.minR <= b.maxR && a.maxR >= b.minR;
}

/**
 * 5e PHB p.191 Moving Around Other Creatures:
 * 1) NEVER end movement overlapping any living creature's occupied cells.
 * 2) CANNOT move through a living hostile creature's space unless size difference >= 2.
 * 3) Moving through an ally's space (or size-diff >= 2 hostile) counts as Difficult Terrain (+5ft per cell).
 * Dead corpses (hp <= 0) do not block movement.
 */
export function evaluateTokenPathOccupancy5e(params: {
  moverToken: MapToken;
  moverCombatant?: Combatant;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  battleMap: BattleMapState;
  combatants: Combatant[];
}): TokenOccupancyResult {
  const { moverToken, moverCombatant, fromX, fromY, toX, toY, battleMap, combatants } = params;
  const g = Math.max(16, battleMap.gridSize || 50);
  const moverSize = Math.max(1, Math.round(moverToken.sizeInCells || 1));

  // Collect living blocking tokens (ignore self, hidden tokens for PL moves, and dead 0-HP corpses)
  const livingOthers: Array<{
    tok: MapToken;
    rect: { minC: number; maxC: number; minR: number; maxR: number };
    size: number;
    isAlly: boolean;
  }> = [];

  for (const other of battleMap.tokens) {
    if (other.id === moverToken.id) continue;
    if (other.isHidden && moverToken.kind === 'PC') continue;
    const otherCmb = findCombatantForToken(other, combatants);
    if (otherCmb && otherCmb.type === 'monster' && isCombatantDead(otherCmb)) continue;
    if (otherCmb && otherCmb.type === 'pc' && (otherCmb.hp ?? 1) <= 0 && otherCmb.conditions.includes('昏迷')) {
      // Unconscious ally still occupies their square as difficult terrain at end? Still cannot overlap destination!
    }
    const isAlly =
      moverCombatant && otherCmb
        ? isTargetAllyOf(moverCombatant, otherCmb)
        : (moverToken.kind === 'Monster') === (other.kind === 'Monster');
    const size = Math.max(1, Math.round(other.sizeInCells || 1));
    livingOthers.push({
      tok: other,
      rect: getTokenCellRect(other.x, other.y, size, g),
      size,
      isAlly,
    });
  }

  // 1) Strict Destination Occupancy Check (cannot end on ANY living creature's space!)
  const destRect = getTokenCellRect(toX, toY, moverSize, g);
  for (const o of livingOthers) {
    if (rectsOverlap(destRect, o.rect)) {
      return {
        ok: false,
        reason: `该格已被【${o.tok.name}】占据，5e 规则禁止与其他单位重叠停留在同一格！`,
        extraDifficultFt: 0,
        passedAllyNames: [],
      };
    }
  }

  // 2) Trace intermediate grid steps along the movement line
  const startRect = getTokenCellRect(fromX, fromY, moverSize, g);
  const dC = destRect.minC - startRect.minC;
  const dR = destRect.minR - startRect.minR;
  const steps = Math.max(Math.abs(dC), Math.abs(dR));

  let extraDifficultCells = 0;
  const passedAllySet = new Set<string>();

  for (let s = 1; s < steps; s++) {
    const stepC = Math.round(startRect.minC + (dC * s) / steps);
    const stepR = Math.round(startRect.minR + (dR * s) / steps);
    const stepRect = {
      minC: stepC,
      maxC: stepC + moverSize - 1,
      minR: stepR,
      maxR: stepR + moverSize - 1,
    };

    let stepOverlappedPassable = false;
    for (const o of livingOthers) {
      if (!rectsOverlap(stepRect, o.rect)) continue;
      if (!o.isAlly && Math.abs(moverSize - o.size) < 2) {
        return {
          ok: false,
          reason: `无法穿过敌对单位【${o.tok.name}】所占据的格子（须体型相差 ≥2 级方可穿过）！`,
          extraDifficultFt: 0,
          passedAllyNames: [],
        };
      }
      stepOverlappedPassable = true;
      passedAllySet.add(o.tok.name);
    }
    if (stepOverlappedPassable) {
      extraDifficultCells += 1;
    }
  }

  return {
    ok: true,
    extraDifficultFt: extraDifficultCells * 5,
    passedAllyNames: Array.from(passedAllySet),
  };
}

/**
 * Evaluates 5e Racial Saving Throw Advantage (Elf Fey Ancestry, Halfling Brave,
 * Dwarf Dwarven Resilience, Gnome Cunning).
 */
export function evaluateRacialSaveAdvantage5e(
  race: string | undefined,
  saveAbility: AbilityKey | undefined,
  contextText: string
): { advantage: boolean; reason?: string } {
  if (!race || !saveAbility) return { advantage: false };
  const p = getRacialPassives5e(race);
  const text = contextText || '';
  if (p.feyAncestry && /魅惑|charm/i.test(text)) {
    return { advantage: true, reason: '🌿 精灵/半精灵【精类血统】：对抗魅惑豁免优势' };
  }
  if (p.braveAdvVsFrightened && /恐慌|恐惧|fright/i.test(text)) {
    return { advantage: true, reason: '🍀 半身人【勇敢】：对抗恐慌豁免优势' };
  }
  if (p.dwarvenResilience && /毒|poison/i.test(text)) {
    return { advantage: true, reason: '🍺 矮人【矮人韧性】：对抗毒素豁免优势' };
  }
  if (
    p.gnomeCunning &&
    (saveAbility === 'int' || saveAbility === 'wis' || saveAbility === 'cha') &&
    /法术|魔法|火球|定身|魅惑|恐慌|心灵|暗蚀|光耀|冰|雷|毒|诅咒|催眠|幻术|预言/.test(text)
  ) {
    return { advantage: true, reason: '🧠 侏儒【侏儒狡黠】：对抗魔法的智/感/魅豁免优势' };
  }
  return { advantage: false };
}

/** Detects whether an attack/spell is magical or silvered (incl. Monk Lv.6 Ki-Empowered Strikes!). */
export function isAttackMagicalOrSilvered5e(
  attackName: string,
  damageType?: string,
  attacker?: Pick<CharacterSheet, 'className' | 'level'>
): boolean {
  const raw = `${attackName || ''} ${damageType || ''}`;
  if (/火焰|寒冷|闪电|雷鸣|光耀|暗蚀|力场|心灵|强酸|毒素/.test(damageType || '')) return true;
  if (/\+[123]|魔法|镀银|银质|白银|圣|魔能|法术|戏法|至圣斩/.test(raw)) return true;
  if (
    attacker &&
    /武僧|monk/i.test(attacker.className || '') &&
    attacker.level >= 6 &&
    /徒手|空手|疾风|武艺|unarmed|flurry/i.test(attackName || '')
  ) {
    return true;
  }
  return false;
}

/** Computes Dragonborn Breath Weapon damage dice by character level (PHB p.34: 2d6/3d6/4d6/5d6). */
export function getDragonbornBreathDice5e(level: number): string {
  if (level >= 16) return '5d6';
  if (level >= 11) return '4d6';
  if (level >= 6) return '3d6';
  return '2d6';
}

/**
 * 5e Bless (+1d4) & Bane (-1d4) modifier on attack rolls and saving throws.
 * If both are present, they cancel out cleanly.
 */
export function computeBlessBaneRollModifier5e(conditions?: string[]): {
  exprSuffix: '' | '+1d4' | '-1d4';
  label?: string;
} {
  const set = new Set(conditions || []);
  const hasBless = set.has('祝福');
  const hasBane = set.has('灾祸');
  if (hasBless && !hasBane) return { exprSuffix: '+1d4', label: '祝福 +1d4' };
  if (hasBane && !hasBless) return { exprSuffix: '-1d4', label: '灾祸 -1d4' };
  return { exprSuffix: '' };
}

/**
 * 5e PHB p.96: Rogue Sneak Attack requires a Finesse or Ranged weapon.
 */
export function isSneakAttackEligibleWeapon5e(
  attack: Pick<CharacterAttack, 'name' | 'attackType' | 'ability'>
): boolean {
  if (attack.attackType === 'spell') return false;
  if (attack.attackType === 'ranged') return true;
  if (attack.ability === 'dex') return true;
  return /匕首|细剑|短剑|弯刀|鞭|飞镖|短弓|长弓|轻弩|手弩|重弩|投石索|灵巧|rapier|dagger|shortsword|scimitar|whip|bow|crossbow/i.test(
    attack.name || ''
  );
}

export interface SneakAttackEval5e {
  eligible: boolean;
  diceCount: number;
  diceExpr: string;
  reason?: string;
  blockedReason?: string;
}

/**
 * 5e PHB p.96 Rogue Sneak Attack automatic evaluator:
 * 1) Character is a Rogue (or has 'rog-sneak-attack' feature).
 * 2) Once per turn (`!alreadyUsedThisTurn`).
 * 3) Finesse or Ranged weapon.
 * 4) Attack roll did NOT have Disadvantage.
 * 5) EITHER attack roll had Advantage OR another non-incapacitated living ally is within 5ft of target.
 */
export function evaluateSneakAttack5e(params: {
  character: Pick<CharacterSheet, 'className' | 'level' | 'featureActions'>;
  attack: Pick<CharacterAttack, 'name' | 'attackType' | 'ability'>;
  attackAdvMode: AdvantageMode;
  alreadyUsedThisTurn: boolean;
  attacker?: Combatant;
  target?: Combatant;
  battleMap?: BattleMapState | null;
  combatants?: Combatant[];
}): SneakAttackEval5e {
  const isRogue =
    /游荡者|rogue/i.test(params.character.className || '') ||
    (params.character.featureActions || []).some((f) => f.id === 'rog-sneak-attack');
  const diceCount = Math.max(1, Math.ceil((params.character.level || 1) / 2));
  const diceExpr = `${diceCount}d6`;

  if (!isRogue) {
    return { eligible: false, diceCount, diceExpr, blockedReason: '非游荡者职业' };
  }
  if (params.alreadyUsedThisTurn) {
    return { eligible: false, diceCount, diceExpr, blockedReason: '本回合已触发过偷袭（每回合限 1 次）' };
  }
  if (!isSneakAttackEligibleWeapon5e(params.attack)) {
    return {
      eligible: false,
      diceCount,
      diceExpr,
      blockedReason: `【${params.attack.name}】不是灵巧或远程武器，无法触发偷袭`,
    };
  }
  if (params.attackAdvMode === 'disadvantage') {
    return {
      eligible: false,
      diceCount,
      diceExpr,
      blockedReason: '本次攻击处于劣势，5e 规则下无法触发偷袭',
    };
  }
  if (params.attackAdvMode === 'advantage') {
    return {
      eligible: true,
      diceCount,
      diceExpr,
      reason: '攻击具有优势',
    };
  }

  // Check if a living non-incapacitated ally of the Rogue is within 5ft of target!
  if (params.target && params.battleMap && params.combatants && params.combatants.length > 0) {
    const tgtTok = findTokenForCombatant(params.target, params.battleMap.tokens);
    if (tgtTok) {
      const adjacentAlly = params.combatants.find((c) => {
        if (c.id === params.attacker?.id || c.id === params.target?.id) return false;
        if (params.attacker && !isTargetAllyOf(params.attacker, c)) return false;
        if (isCombatantDead(c)) return false;
        if (isCombatantIncapacitated(c.conditions, c.hp).incapacitated) return false;
        const allyTok = findTokenForCombatant(c, params.battleMap!.tokens);
        if (!allyTok) return false;
        return calcTokenDistanceFt(allyTok, tgtTok, params.battleMap!.gridSize) <= 5;
      });
      if (adjacentAlly) {
        return {
          eligible: true,
          diceCount,
          diceExpr,
          reason: `盟友【${adjacentAlly.name}】在目标 5 尺内夹击`,
        };
      }
    }
  }

  return {
    eligible: false,
    diceCount,
    diceExpr,
    blockedReason: '本次攻击无优势，且目标 5 尺内无未失能盟友',
  };
}

/** Sanitizes a single buff bonus expression like '1d4', '+1d4', '-2', '+3' into '+1d4' / '-2' / '' */
export function normalizeSignedDiceBonus(raw?: string): string {
  const s = (raw || '').trim().replace(/\s+/g, '');
  if (!s) return '';
  if (/^[+-]/.test(s)) {
    return /^[+-](\d+d\d+|\d+)$/i.test(s) ? s : '';
  }
  return /^(\d+d\d+|\d+)$/i.test(s) ? `+${s}` : '';
}

export interface CustomBuffAggregate5e {
  attackExprSuffix: string;
  saveExprSuffix: string;
  checkExprSuffix: string;
  acBonus: number;
  resistances: string[];
  attackAdvantage?: AdvantageMode;
  saveAdvantage?: AdvantageMode;
  attackLabels: string[];
  saveLabels: string[];
  checkLabels: string[];
}

/**
 * Aggregates all active DM/spell custom buffs on a combatant or PC so they automatically
 * apply to attacks, saving throws, skill/ability checks, AC, resistances & advantage!
 */
export function evaluateCustomBuffModifiers5e(buffs?: CustomBuff[]): CustomBuffAggregate5e {
  let attackExprSuffix = '';
  let saveExprSuffix = '';
  let checkExprSuffix = '';
  let acBonus = 0;
  const resSet = new Set<string>();
  let hasAtkAdv = false;
  let hasAtkDis = false;
  let hasSaveAdv = false;
  let hasSaveDis = false;
  const attackLabels: string[] = [];
  const saveLabels: string[] = [];
  const checkLabels: string[] = [];

  for (const b of buffs || []) {
    const atk = normalizeSignedDiceBonus(b.attackBonusExpr);
    if (atk) {
      attackExprSuffix += atk;
      attackLabels.push(`${b.name} ${atk}`);
    }
    const sv = normalizeSignedDiceBonus(b.saveBonusExpr);
    if (sv) {
      saveExprSuffix += sv;
      saveLabels.push(`${b.name} ${sv}`);
    }
    const chk = normalizeSignedDiceBonus(b.checkBonusExpr);
    if (chk) {
      checkExprSuffix += chk;
      checkLabels.push(`${b.name} ${chk}`);
    }
    if (typeof b.acBonus === 'number' && !Number.isNaN(b.acBonus)) {
      acBonus += b.acBonus;
    }
    for (const r of b.resistances || []) {
      if (r.trim()) resSet.add(r.trim());
    }
    if (b.attackAdvantage === 'advantage') hasAtkAdv = true;
    if (b.attackAdvantage === 'disadvantage') hasAtkDis = true;
    if (b.saveAdvantage === 'advantage') hasSaveAdv = true;
    if (b.saveAdvantage === 'disadvantage') hasSaveDis = true;
  }

  const attackAdvantage: AdvantageMode | undefined =
    hasAtkAdv && !hasAtkDis ? 'advantage' : hasAtkDis && !hasAtkAdv ? 'disadvantage' : undefined;
  const saveAdvantage: AdvantageMode | undefined =
    hasSaveAdv && !hasSaveDis ? 'advantage' : hasSaveDis && !hasSaveAdv ? 'disadvantage' : undefined;

  return {
    attackExprSuffix,
    saveExprSuffix,
    checkExprSuffix,
    acBonus,
    resistances: Array.from(resSet),
    attackAdvantage,
    saveAdvantage,
    attackLabels,
    saveLabels,
    checkLabels,
  };
}

/** Looks up DMG p.200 Spell Scroll fixed Save DC, Spell Attack Bonus & rarity by spell level. */
export function getSpellScrollStats5e(level: number): {
  saveDc: number;
  attackBonus: number;
  rarity: string;
} {
  const clamped = Math.max(0, Math.min(9, Math.floor(level || 0)));
  return DMG_SPELL_SCROLL_STATS[clamped] || DMG_SPELL_SCROLL_STATS[1];
}

/** Creates an InventoryItem representing a 5e Spell Scroll from any SRD spell preset. */
export function createSpellScrollItem5e(
  spell: SrdSpellPreset,
  quantity = 1
): Omit<InventoryItem, 'id' | 'equipped' | 'attuned'> {
  const stats = getSpellScrollStats5e(spell.level);
  const lvlText = spell.level === 0 ? '戏法' : `${spell.level}环`;
  const classLabels = spell.classes
    .map((cid) => SRD_CLASSES.find((c) => c.id === cid)?.name || cid)
    .join('/');
  return {
    name: `魔法卷轴：${spell.name}（${lvlText}）`,
    kind: 'consumable',
    quantity: Math.max(1, quantity),
    summary: `[${stats.rarity}] 豁免 DC ${stats.saveDc} · 法攻 +${stats.attackBonus} · 适用职业：${classLabels || '施法者'}。${spell.summary}`,
    consumableEffect: {
      effectType: 'spell_scroll',
    },
    spellScroll: {
      spellId: spell.id,
      spellName: spell.name,
      level: spell.level,
      saveDc: stats.saveDc,
      attackBonus: stats.attackBonus,
      classes: [...spell.classes],
    },
  };
}

/** Maps a character's Chinese/English className (plus Arcane Trickster / Eldritch Knight) to SRD spell list class IDs. */
export function resolveCharacterSpellListClassIds5e(
  className: string,
  subclass?: string
): string[] {
  const ids = new Set<string>();
  const cn = (className || '').toLowerCase();
  const sub = (subclass || '').toLowerCase();
  for (const preset of SRD_CLASSES) {
    if (cn.includes(preset.name.toLowerCase()) || cn.includes(preset.id)) {
      ids.add(preset.id);
    }
  }
  if (/奥法骑士|eldritch\s*knight|诡术师|arcane\s*trickster/i.test(sub)) {
    ids.add('wizard');
  }
  return Array.from(ids);
}

/** Returns the highest spell slot level currently available (max > 0) on a CharacterSheet. */
export function getCharacterMaxSpellSlotLevel5e(
  character: Pick<CharacterSheet, 'spellSlots' | 'pactSlots'>
): number {
  let highest = 0;
  for (let lvl = 1; lvl <= 9; lvl++) {
    const slot = character.spellSlots?.[lvl as SpellLevel];
    if (slot && slot.max > 0) {
      highest = Math.max(highest, lvl);
    }
  }
  if (character.pactSlots && character.pactSlots.max > 0 && character.pactSlots.level > 0) {
    highest = Math.max(highest, character.pactSlots.level);
  }
  return highest;
}

export interface SpellScrollCheckResult5e {
  canUse: boolean;
  needsAbilityCheck: boolean;
  checkAbility: AbilityKey;
  checkDc: number;
  canCopyToSpellbook: boolean;
  copyArcanaDc: number;
  reason?: string;
  spellPreset?: SrdSpellPreset;
}

/**
 * Evaluates 5e DMG p.200 Spell Scroll rules for a character:
 * 1) Spell must appear on the character's class spell list (unless DM house rule `anyClassCanUseScrolls` is enabled).
 * 2) If scroll level > character's highest castable spell level (or character has no slots for a >=1st-level scroll),
 *    an ability check (DC = 10 + spell level) using the spellcasting ability is required; failure destroys the scroll!
 * 3) Wizards can copy Wizard scrolls (level >= 1) into their spellbook with an Intelligence (Arcana) check (DC = 10 + level).
 */
export function evaluateSpellScrollUsability5e(
  character: Pick<
    CharacterSheet,
    'className' | 'subclass' | 'spellcastingAbility' | 'spellSlots' | 'pactSlots' | 'knownSpells'
  >,
  scroll: SpellScrollData,
  anyClassAllowed = false
): SpellScrollCheckResult5e {
  const preset =
    SRD_SPELLS.find((s) => s.id === scroll.spellId) ||
    SRD_SPELLS.find((s) => s.name === scroll.spellName);
  const charClassIds = resolveCharacterSpellListClassIds5e(character.className, character.subclass);
  const scrollClasses = scroll.classes?.length ? scroll.classes : preset?.classes || [];
  const onClassList =
    scrollClasses.length === 0 || charClassIds.some((cid) => scrollClasses.includes(cid));

  const isWizard = charClassIds.includes('wizard');
  const alreadyKnown = (character.knownSpells || []).some(
    (sp) => sp.id === scroll.spellId || sp.name === scroll.spellName
  );
  const canCopyToSpellbook =
    isWizard &&
    scroll.level >= 1 &&
    (scrollClasses.length === 0 || scrollClasses.includes('wizard')) &&
    !alreadyKnown;
  const copyArcanaDc = 10 + scroll.level;

  const checkAbility: AbilityKey = character.spellcastingAbility || 'int';
  const checkDc = 10 + scroll.level;

  if (!onClassList && !anyClassAllowed) {
    const allowedNames = scrollClasses
      .map((cid) => SRD_CLASSES.find((c) => c.id === cid)?.name || cid)
      .join(' / ');
    return {
      canUse: false,
      needsAbilityCheck: false,
      checkAbility,
      checkDc,
      canCopyToSpellbook,
      copyArcanaDc,
      spellPreset: preset,
      reason: `【${scroll.spellName}】不在你的职业法术列表内（适用：${allowedNames || '施法职业'}；DM 可在⚙️设置开启「允许任意职业阅读卷轴」）`,
    };
  }

  const maxSlotLevel = getCharacterMaxSpellSlotLevel5e(character);
  const needsAbilityCheck = scroll.level >= 1 && scroll.level > maxSlotLevel;

  return {
    canUse: true,
    needsAbilityCheck,
    checkAbility,
    checkDc,
    canCopyToSpellbook,
    copyArcanaDc,
    spellPreset: preset,
  };
}

// ============================================================================
// 11. V23: 5e Weapon Properties, Hand Occupancy, Fighting Styles & Roll Passives
// ============================================================================

export const WEAPON_PROPERTY_LABELS: Record<WeaponProperty, string> = {
  finesse: '灵巧',
  'two-handed': '双手',
  versatile: '多用',
  light: '轻型',
  heavy: '重型',
  reach: '触及',
  thrown: '投掷',
  ammunition: '弹药',
  loading: '装填',
};

export function getDragonbornElement5e(featuresAndNotes?: string): string {
  const txt = featuresAndNotes || '';
  if (/冰|寒冷|白龙|银龙|cold/i.test(txt)) return '寒冷';
  if (/闪电|雷电|蓝龙|青铜龙|lightning/i.test(txt)) return '闪电';
  if (/强酸|黑龙|红铜龙|acid/i.test(txt)) return '强酸';
  if (/毒素|绿龙|poison/i.test(txt)) return '毒素';
  return '火焰';
}

export function getRacialResistances5e(race?: string, featuresAndNotes?: string): string[] {
  const passives = getRacialPassives5e(race);
  const res: string[] = [];
  if (passives.dwarvenResilience) res.push('毒素');
  if (passives.hellishResistance) res.push('火焰');
  if (/龙裔|dragonborn/i.test(race || '')) {
    res.push(getDragonbornElement5e(featuresAndNotes));
  }
  return Array.from(new Set(res));
}

export interface CharacterFeatsAndInvocations5e {
  warCaster: boolean;
  gwm: boolean;
  sharpshooter: boolean;
  sentinel: boolean;
  pam: boolean;
  alert: boolean;
  tough: boolean;
  heavyArmorMaster: boolean;
  mediumArmorMaster: boolean;
  shieldMaster: boolean;
  dualWielder: boolean;
  crossbowExpert: boolean;
  mobile: boolean;
  agonizingBlast: boolean;
  repellingBlast: boolean;
  eldritchSpear: boolean;
  bearTotem: boolean;
  draconicResilience: boolean;
}

export function getCharacterFeatsAndInvocations5e(
  character: Pick<CharacterSheet, 'className' | 'subclass' | 'featuresAndNotes' | 'featureActions'>
): CharacterFeatsAndInvocations5e {
  const text = `${character.subclass || ''}\n${character.featuresAndNotes || ''}\n${(
    character.featureActions || []
  )
    .map((f) => `${f.name} ${f.summary}`)
    .join('\n')}`;
  const isSorcerer = /术士|sorcerer/i.test(character.className || '');
  const isBarbarian = /野蛮人|barbarian/i.test(character.className || '');
  return {
    warCaster: /战地施法者|War Caster/i.test(text),
    gwm: /巨武器大师|Great Weapon Master/i.test(text),
    sharpshooter: /神射手|Sharpshooter/i.test(text),
    sentinel: /哨兵|Sentinel/i.test(text),
    pam: /长柄武器大师|Polearm Master/i.test(text),
    alert: /(?:专长[：:]\s*|\[专长\]\s*)警觉|警觉[（(]Alert[）)]|\bAlert\b/i.test(text),
    tough: /(?:专长[：:]\s*|\[专长\]\s*)健壮|健壮[（(]Tough[）)]|\bTough\b/i.test(text),
    heavyArmorMaster: /重甲大师|Heavy Armor Master/i.test(text),
    mediumArmorMaster: /中甲大师|Medium Armor Master/i.test(text),
    shieldMaster: /盾牌大师|Shield Master/i.test(text),
    dualWielder: /双持客|Dual Wielder/i.test(text),
    crossbowExpert: /弩手专家|Crossbow Expert/i.test(text),
    mobile: /(?:专长[：:]\s*|\[专长\]\s*)(?:移动|机动|灵活移动)|(?:移动|机动)[（(]Mobile[）)]|\bMobile\b/i.test(text),
    agonizingBlast: /苦痛魔爆|Agonizing Blast/i.test(text),
    repellingBlast: /斥力魔爆|Repelling Blast/i.test(text),
    eldritchSpear: /魔能长枪|Eldritch Spear/i.test(text),
    bearTotem: isBarbarian && /图腾|熊图腾|totem|bear/i.test(text),
    draconicResilience: isSorcerer && /龙脉|龙族|draconic/i.test(text),
  };
}

export function isCreatureUndead5e(target?: Pick<Combatant, 'name' | 'statBlock'>): boolean {
  if (!target) return false;
  const hay = `${target.name || ''} ${target.statBlock?.sizeAndType || ''} ${target.statBlock?.category || ''}`;
  return /不死|亡灵|undead|骷髅|僵尸|吸血鬼|巫妖|幽灵|怨灵|尸妖|木乃伊|食尸鬼|暗影|skeleton|zombie|vampire|lich|ghost|wraith|wight|mummy|ghoul|shadow/i.test(
    hay
  );
}

export function isCreatureUndeadOrFiend5e(target?: Pick<Combatant, 'name' | 'statBlock'>): boolean {
  if (!target) return false;
  if (isCreatureUndead5e(target)) return true;
  const hay = `${target.name || ''} ${target.statBlock?.sizeAndType || ''} ${target.statBlock?.category || ''}`;
  return /邪魔|恶魔|魔鬼|炼狱|炎魔|小恶魔|fiend|demon|devil|balor|imp|succubus|incubus|pit fiend/i.test(
    hay
  );
}

export function parseCrNumber5e(cr?: string): number {
  if (!cr) return 0;
  const s = cr.trim();
  if (s.includes('/')) {
    const [a, b] = s.split('/').map(Number);
    return b ? a / b : 0;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function getDestroyUndeadMaxCr5e(clericLevel: number): number {
  if (clericLevel >= 17) return 4;
  if (clericLevel >= 14) return 3;
  if (clericLevel >= 11) return 2;
  if (clericLevel >= 8) return 1;
  if (clericLevel >= 5) return 0.5;
  return -1;
}

export function getCharacterSize5e(race?: string): 'Small' | 'Medium' {
  const r = (race || '').trim();
  if (/半身人|侏儒|地精|狗头人|halfling|gnome|goblin|kobold/i.test(r)) {
    return 'Small';
  }
  return 'Medium';
}

export interface FightingStyles5e {
  defense: boolean;
  archery: boolean;
  dueling: boolean;
  gwf: boolean;
  twf: boolean;
  protection: boolean;
}

export function getCharacterFightingStyles5e(
  character: Pick<CharacterSheet, 'featuresAndNotes' | 'featureActions'>
): FightingStyles5e {
  const text = `${character.featuresAndNotes || ''}\n${(character.featureActions || [])
    .map((f) => `${f.name} ${f.summary}`)
    .join('\n')}`;
  return {
    defense: /(?:战斗风格[：:]\s*|\[战斗风格\]\s*)防御|防御[（(]Defense[）)]|Fighting Style.*Defense/i.test(text),
    archery: /战斗风格[：:]\s*箭术|箭术（Archery）|Fighting Style.*Archery/i.test(text),
    dueling: /战斗风格[：:]\s*对决|对决（Dueling）|Fighting Style.*Dueling/i.test(text),
    gwf: /战斗风格[：:]\s*巨武器战斗|巨武器战斗（Great Weapon Fighting）|Great Weapon Fighting/i.test(
      text
    ),
    twf: /战斗风格[：:]\s*双武器战斗|双武器战斗（Two-Weapon Fighting）|Two-Weapon Fighting/i.test(
      text
    ),
    protection: /战斗风格[：:]\s*(?:保护|护卫)|(?:保护|护卫)（Protection）|Fighting Style.*Protection/i.test(text),
  };
}

export function inferVersatileDamageExpr5e(
  weaponName: string,
  baseDamageExpr: string
): string | undefined {
  const name = (weaponName || '').trim();
  if (!/长剑|战锤|战斧|长矛|矛|长棍|三叉戟|longsword|warhammer|battleaxe|spear|quarterstaff|trident/i.test(name)) {
    return undefined;
  }
  // Keep flat enhancement bonus e.g. 1d8+1 -> 1d10+1, 1d6 -> 1d8
  const m = /^(\d+)d(\d+)(.*)$/i.exec((baseDamageExpr || '').trim());
  if (!m) return undefined;
  const count = Number(m[1]);
  const sides = Number(m[2]);
  const suffix = m[3] || '';
  if (count === 1 && sides === 8) return `1d10${suffix}`;
  if (count === 1 && sides === 6) return `1d8${suffix}`;
  return undefined;
}

export function inferWeaponProperties5e(
  attack: Pick<CharacterAttack, 'name' | 'attackType' | 'weaponProperties' | 'rangeFt' | 'versatileDamageExpr'>
): WeaponProperty[] {
  if (attack.weaponProperties && attack.weaponProperties.length > 0) {
    return Array.from(new Set(attack.weaponProperties));
  }
  if (attack.attackType === 'spell') return [];

  const n = (attack.name || '').trim();
  const props = new Set<WeaponProperty>();

  if (/巨剑|巨斧|巨锤|长戟|大砍刀|长矛枪|长弓|重弩|greatsword|greataxe|maul|halberd|glaive|pike|longbow|heavy crossbow/i.test(n)) {
    props.add('two-handed');
    props.add('heavy');
  } else if (/短弓|轻弩|shortbow|light crossbow/i.test(n)) {
    props.add('two-handed');
  }

  if (/长剑|战锤|战斧|长棍|三叉戟|短矛|长矛|longsword|warhammer|battleaxe|quarterstaff|trident|spear/i.test(n) && !props.has('two-handed')) {
    props.add('versatile');
  }
  if (attack.versatileDamageExpr) {
    props.add('versatile');
  }

  if (/刺剑|细剑|短剑|匕首|弯刀|鞭|飞镖|灵巧|rapier|shortsword|dagger|scimitar|whip|dart/i.test(n)) {
    props.add('finesse');
  }

  if (/短剑|匕首|弯刀|手斧|轻锤|木棒|镰刀|手弩|shortsword|dagger|scimitar|handaxe|light hammer|club|sickle|hand crossbow/i.test(n)) {
    props.add('light');
  }

  if (/长戟|大砍刀|长矛枪|鞭|骑枪|触及|halberd|glaive|pike|whip|lance/i.test(n) || (attack.attackType === 'melee' && (attack.rangeFt || 5) >= 10)) {
    props.add('reach');
  }

  if (/匕首|手斧|标枪|轻锤|矛|三叉戟|飞镖|投掷|dagger|handaxe|javelin|light hammer|spear|trident|dart/i.test(n)) {
    props.add('thrown');
  }

  if (/弓|弩|吹箭|投石索|bow|crossbow|sling/i.test(n)) {
    props.add('ammunition');
  }
  if (/弩|crossbow/i.test(n)) {
    props.add('loading');
  }

  return Array.from(props);
}

/**
 * 5e Hand Occupancy Enforcement when equipping/unequipping items:
 * - Two-Handed weapon cannot be equipped alongside a Shield or any other weapon.
 * - Shield cannot be equipped alongside a Two-Handed weapon, or two weapons simultaneously; forces Versatile weapons to one-handed grip.
 * - Equipping a second Light melee weapon while holding a Light melee weapon (and no Shield) enables Two-Weapon Fighting!
 * - Equipping a non-Light weapon replaces other equipped weapons.
 */
export function validateAndApplyEquipHands5e(
  inventory: InventoryItem[],
  itemId: string,
  opts?: { dualWielder?: boolean }
): {
  nextInventory: InventoryItem[];
  unequippedNames: string[];
  notice?: string;
} {
  const target = inventory.find((i) => i.id === itemId);
  if (!target) return { nextInventory: inventory, unequippedNames: [] };

  const willEquip = !target.equipped;
  if (!willEquip) {
    return {
      nextInventory: inventory.map((i) => (i.id === itemId ? { ...i, equipped: false } : i)),
      unequippedNames: [],
    };
  }

  const unequippedNames: string[] = [];
  const targetProps =
    target.kind === 'weapon' && target.linkedAttack
      ? inferWeaponProperties5e(target.linkedAttack)
      : [];
  const targetIsTwoHanded = target.kind === 'weapon' && targetProps.includes('two-handed');
  const targetIsLightMelee =
    target.kind === 'weapon' &&
    target.linkedAttack?.attackType === 'melee' &&
    !targetIsTwoHanded &&
    (Boolean(opts?.dualWielder) || targetProps.includes('light'));

  const equippedWeapons = inventory.filter((i) => i.equipped && i.kind === 'weapon' && i.id !== itemId);
  const equippedShield = inventory.find((i) => i.equipped && i.kind === 'shield' && i.id !== itemId);

  const nextInventory = inventory.map((item) => {
    if (item.id === itemId) {
      if (
        item.kind === 'weapon' &&
        item.linkedAttack &&
        equippedShield &&
        !targetIsTwoHanded &&
        item.linkedAttack.gripMode === 'two-handed'
      ) {
        return {
          ...item,
          equipped: true,
          linkedAttack: { ...item.linkedAttack, gripMode: 'one-handed' as const },
        };
      }
      return { ...item, equipped: true };
    }

    if (target.kind === 'armor' && item.kind === 'armor' && item.equipped) {
      unequippedNames.push(item.name);
      return { ...item, equipped: false };
    }

    if (target.kind === 'shield') {
      if (item.kind === 'shield' && item.equipped) {
        unequippedNames.push(item.name);
        return { ...item, equipped: false };
      }
      if (item.kind === 'weapon' && item.equipped && item.linkedAttack) {
        const props = inferWeaponProperties5e(item.linkedAttack);
        if (props.includes('two-handed')) {
          unequippedNames.push(item.name);
          return { ...item, equipped: false };
        }
        if (equippedWeapons.length > 1 && item.id !== equippedWeapons[0].id) {
          unequippedNames.push(item.name);
          return { ...item, equipped: false };
        }
        if (item.linkedAttack.gripMode === 'two-handed') {
          return {
            ...item,
            linkedAttack: { ...item.linkedAttack, gripMode: 'one-handed' as const },
          };
        }
      }
      return item;
    }

    if (targetIsTwoHanded) {
      if ((item.kind === 'shield' || item.kind === 'weapon') && item.equipped) {
        unequippedNames.push(item.name);
        return { ...item, equipped: false };
      }
      return item;
    }

    if (target.kind === 'weapon') {
      if (item.kind === 'weapon' && item.equipped && item.linkedAttack) {
        const otherProps = inferWeaponProperties5e(item.linkedAttack);
        if (otherProps.includes('two-handed')) {
          unequippedNames.push(item.name);
          return { ...item, equipped: false };
        }
        if (equippedShield) {
          unequippedNames.push(item.name);
          return { ...item, equipped: false };
        }
        const otherIsLightMelee =
          item.linkedAttack.attackType === 'melee' &&
          (Boolean(opts?.dualWielder) || otherProps.includes('light'));
        if (targetIsLightMelee && otherIsLightMelee && equippedWeapons.length === 1) {
          return item;
        }
        unequippedNames.push(item.name);
        return { ...item, equipped: false };
      }
    }

    return item;
  });

  const dualWieldNow =
    !equippedShield &&
    targetIsLightMelee &&
    nextInventory.filter(
      (i) =>
        i.equipped &&
        i.kind === 'weapon' &&
        i.linkedAttack?.attackType === 'melee' &&
        inferWeaponProperties5e(i.linkedAttack).includes('light')
    ).length >= 2;

  let notice: string | undefined;
  if (unequippedNames.length > 0) {
    notice = `已装备【${target.name}】（按 5e 双手占用规则自动卸下：${unequippedNames.join('、')}）`;
  } else if (dualWieldNow) {
    notice = `🗡️ 已进入双持轻型武器状态（战斗中主手攻击后可使用附赠动作发动副手攻击）！`;
  }

  return { nextInventory, unequippedNames, notice };
}

export interface ResolvedWeaponAttackProfile5e {
  properties: WeaponProperty[];
  effectiveAbility: AbilityKey | 'spell';
  effectiveAbilityMod: number;
  isFinesse: boolean;
  isTwoHandedNow: boolean;
  isVersatile: boolean;
  canSwitchToTwoHanded: boolean;
  gripMode: 'one-handed' | 'two-handed';
  effectiveDamageDiceExpr: string;
  effectiveDamageBonus: number;
  effectiveAttackBonus: number;
  proficient: boolean;
  heavySmallDisadvantage: boolean;
  heavySmallReason?: string;
  gwfEligible: boolean;
  fightingStyleNotes: string[];
  isDualWielding: boolean;
  /** V24: Available -5 hit / +10 dmg power attack feat for this weapon */
  powerAttackFeat?: 'gwm' | 'sharpshooter';
  /** V24: Sharpshooter ignores Half & Three-Quarters Cover + Long Range disadvantage */
  ignoreCover: boolean;
  ignoreLongRangeDisadv: boolean;
  /** V25: Monk Lv.6 Ki-Empowered Strikes (unarmed strikes count as magical) */
  isKiEmpoweredMagical?: boolean;
}

/**
 * Resolves full 5e attack math for a weapon or spell attack:
 * - Finesse: auto-picks max(STR, DEX) or respects manual finesseAbilityOverride
 * - Versatile: switches 1d8 <-> 1d10 when gripMode === 'two-handed' and no shield/offhand weapon
 * - Heavy + Small creature (Halfling/Gnome): flags Disadvantage
 * - Fighting Styles: Archery (+2 ranged hit), Dueling (+2 1H melee damage w/ no 2nd weapon), GWF (reroll 1-2 on 2H melee), TWF (offhand adds mod)
 * - Feats: Great Weapon Master & Sharpshooter (-5 hit / +10 damage toggle + Sharpshooter ignore cover & long range)
 */
export function resolveWeaponAttackProfile5e(
  character: CharacterSheet,
  attack: CharacterAttack,
  opts?: { powerAttack?: boolean }
): ResolvedWeaponAttackProfile5e {
  const pb = character.proficiencyBonusOverride ?? calcProficiencyBonus(character.level);
  const strMod = calcAbilityMod(character.abilities.str);
  const dexMod = calcAbilityMod(character.abilities.dex);
  const inv = character.inventory || [];
  const hasShield = inv.some((i) => i.equipped && i.kind === 'shield');
  const equippedWeapons = inv.filter((i) => i.equipped && i.kind === 'weapon');
  const styles = getCharacterFightingStyles5e(character);

  const properties = inferWeaponProperties5e(attack);
  const isSpell = attack.attackType === 'spell' || attack.ability === 'spell';
  const isFinesse = !isSpell && properties.includes('finesse');
  const isTwoHandedProp = !isSpell && properties.includes('two-handed');
  const versatileExpr =
    attack.versatileDamageExpr ||
    (!isSpell ? inferVersatileDamageExpr5e(attack.name, attack.damageExpr) : undefined);
  const isVersatile = !isSpell && (properties.includes('versatile') || Boolean(versatileExpr));

  // Dual-wielding check: 2+ equipped light melee weapons OR single light melee item with qty >= 2 and no shield (when explicitly dual-wielding)
  const equippedLightMelee = equippedWeapons.filter(
    (w) => w.linkedAttack?.attackType === 'melee' && inferWeaponProperties5e(w.linkedAttack).includes('light')
  );
  const isDualWielding = !hasShield && equippedLightMelee.length >= 2;

  const canSwitchToTwoHanded = isVersatile && !hasShield && equippedWeapons.length <= 1;
  const gripMode: 'one-handed' | 'two-handed' = isTwoHandedProp
    ? 'two-handed'
    : canSwitchToTwoHanded && attack.gripMode === 'two-handed'
      ? 'two-handed'
      : 'one-handed';
  const isTwoHandedNow = gripMode === 'two-handed';

  // Effective ability (Finesse picks higher of STR/DEX unless overridden; Monk Lv.1 Martial Arts uses DEX if higher for unarmed/shortsword/simple non-heavy non-2H melee!)
  const isMonk = /武僧|monk/i.test(character.className || '');
  const isMonkWeapon =
    isMonk &&
    !isSpell &&
    attack.attackType === 'melee' &&
    !properties.includes('heavy') &&
    !properties.includes('two-handed') &&
    (/徒手|空手|短剑|长棍|匕首|矛|手斧|木棒|轻锤|镰刀|unarmed|shortsword|quarterstaff|dagger|spear|handaxe|club|mace/i.test(
      attack.name || ''
    ));

  let effectiveAbility: AbilityKey | 'spell' = attack.ability;
  if (!isSpell) {
    if (isFinesse || isMonkWeapon) {
      if (attack.finesseAbilityOverride) {
        effectiveAbility = attack.finesseAbilityOverride;
      } else {
        effectiveAbility = dexMod >= strMod ? 'dex' : 'str';
      }
    } else if (attack.attackType === 'ranged' && !properties.includes('thrown')) {
      effectiveAbility = 'dex';
    }
  }

  const effectiveAbilityMod =
    effectiveAbility === 'spell'
      ? character.spellcastingAbility
        ? calcAbilityMod(character.abilities[character.spellcastingAbility])
        : 0
      : calcAbilityMod(character.abilities[effectiveAbility]);

  const profCheck = isSpell
    ? { proficient: true }
    : isCharacterProficientWithWeapon5e(character, attack.name);
  const proficient = isSpell ? attack.proficient : profCheck.proficient;

  const fightingStyleNotes: string[] = [];
  let styleAtkBonus = 0;
  let styleDmgBonus = 0;

  if (!isSpell) {
    // Archery: +2 to attack rolls with ranged weapons
    if (styles.archery && attack.attackType === 'ranged') {
      styleAtkBonus += 2;
      fightingStyleNotes.push('箭术(+2命中)');
    }
    // Dueling: +2 damage when wielding a melee weapon in one hand and no other weapons (shield is allowed!)
    if (
      styles.dueling &&
      attack.attackType === 'melee' &&
      !isTwoHandedNow &&
      !attack.isOffhand &&
      equippedWeapons.length <= 1
    ) {
      styleDmgBonus += 2;
      fightingStyleNotes.push('对决(+2伤害)');
    }
  }

  // Great Weapon Fighting: reroll 1 or 2 once on damage dice for two-handed melee weapon
  const gwfEligible =
    !isSpell && styles.gwf && attack.attackType === 'melee' && isTwoHandedNow;
  if (gwfEligible) {
    fightingStyleNotes.push('巨武器(伤骰1/2重掷)');
  }

  // Small creature + Heavy weapon -> Disadvantage (5e PHB p.147)
  const isSmall = getCharacterSize5e(character.race) === 'Small';
  const heavySmallDisadvantage = !isSpell && isSmall && properties.includes('heavy');
  const heavySmallReason = heavySmallDisadvantage
    ? `小体型（${character.race}）使用重型武器【${attack.name}】攻击劣势`
    : undefined;

  // Damage dice expression (Versatile 2H upgrade + Monk Martial Arts die floor, including flat '1' unarmed strike!)
  let effectiveDamageDiceExpr =
    isTwoHandedNow && isVersatile && versatileExpr ? versatileExpr : attack.damageExpr;
  if (isMonkWeapon) {
    const maDie = getMonkMartialArtsDie(character.level);
    const trimmed = effectiveDamageDiceExpr.trim();
    const dm = /^1d(\d+)(.*)$/i.exec(trimmed);
    if (trimmed === '1' || trimmed === '1d1') {
      effectiveDamageDiceExpr = `1d${maDie}`;
    } else if (dm && parseInt(dm[1], 10) < maDie) {
      effectiveDamageDiceExpr = `1d${maDie}${dm[2] || ''}`;
    }
  }

  // Damage ability modifier (5e TWF off-hand rule: do NOT add positive ability modifier unless TWF fighting style!)
  let abilityDmgPart = 0;
  if (attack.addAbilityToDamage) {
    if (attack.isOffhand) {
      if (styles.twf) {
        abilityDmgPart = effectiveAbilityMod;
        fightingStyleNotes.push('双武器(副手加属性伤)');
      } else {
        abilityDmgPart = Math.min(0, effectiveAbilityMod);
        fightingStyleNotes.push('副手攻击(不加正属性伤)');
      }
    } else {
      abilityDmgPart = effectiveAbilityMod;
    }
  }

  const effectiveAttackBonusBase =
    effectiveAbilityMod + (proficient ? pb : 0) + (attack.extraAtkBonus || 0) + styleAtkBonus;
  const effectiveDamageBonusBase = abilityDmgPart + styleDmgBonus;

  // V24: Great Weapon Master & Sharpshooter Feats
  const feats = getCharacterFeatsAndInvocations5e(character);
  const powerAttackFeat: 'gwm' | 'sharpshooter' | undefined =
    !isSpell && feats.gwm && attack.attackType === 'melee' && properties.includes('heavy')
      ? 'gwm'
      : !isSpell && feats.sharpshooter && attack.attackType === 'ranged'
        ? 'sharpshooter'
        : undefined;
  const ignoreCover = !isSpell && feats.sharpshooter && attack.attackType === 'ranged';
  const ignoreLongRangeDisadv = !isSpell && feats.sharpshooter && attack.attackType === 'ranged';

  let powerAtkDelta = 0;
  let powerDmgDelta = 0;
  if (powerAttackFeat && opts?.powerAttack) {
    powerAtkDelta = -5;
    powerDmgDelta = 10;
    fightingStyleNotes.push(powerAttackFeat === 'gwm' ? '巨武器大师(-5/+10)' : '神射手(-5/+10)');
  }

  const isKiEmpoweredMagical =
    isMonk && character.level >= 6 && /徒手|空手|unarmed/i.test(attack.name || '');

  return {
    properties,
    effectiveAbility,
    effectiveAbilityMod,
    isFinesse,
    isTwoHandedNow,
    isVersatile,
    canSwitchToTwoHanded,
    gripMode,
    effectiveDamageDiceExpr,
    effectiveDamageBonus: effectiveDamageBonusBase + powerDmgDelta,
    effectiveAttackBonus: effectiveAttackBonusBase + powerAtkDelta,
    proficient,
    heavySmallDisadvantage,
    heavySmallReason,
    gwfEligible,
    fightingStyleNotes,
    isDualWielding,
    powerAttackFeat,
    ignoreCover,
    ignoreLongRangeDisadv,
    isKiEmpoweredMagical,
  };
}

/**
 * Returns an automatic off-hand bonus attack if the character is dual-wielding two Light melee weapons
 * (either 2 distinct equipped Light melee items, or 1 equipped Light melee item with quantity >= 2 and no shield).
 */
export function getTwoWeaponOffhandAttack5e(character: CharacterSheet): CharacterAttack | null {
  const inv = character.inventory || [];
  const hasShield = inv.some((i) => i.equipped && i.kind === 'shield');
  if (hasShield) return null;

  const feats = getCharacterFeatsAndInvocations5e(character);
  const equippedWeapons = inv.filter((i) => i.equipped && i.kind === 'weapon' && i.linkedAttack);
  const eligibleMelees = equippedWeapons.filter((w) => {
    if (w.linkedAttack!.attackType !== 'melee') return false;
    const props = inferWeaponProperties5e(w.linkedAttack!);
    if (props.includes('two-handed')) return false;
    return feats.dualWielder ? true : props.includes('light');
  });

  // Case 1: Two distinct equipped eligible melee weapons -> pick offhand slot or second weapon
  if (eligibleMelees.length >= 2) {
    const offItem = eligibleMelees.find((w) => w.slot === 'offhand') || eligibleMelees[1];
    return {
      ...offItem.linkedAttack!,
      id: `twf-offhand-${offItem.id}`,
      name: `${offItem.linkedAttack!.name}（副手双持）`,
      actionCost: 'bonus',
      isOffhand: true,
      sourceItemId: offItem.id,
      weaponProperties: inferWeaponProperties5e(offItem.linkedAttack!),
    };
  }

  // Case 2: One equipped eligible melee weapon stack with quantity >= 2 (e.g. 2x Dagger or 2x Handaxe) and no other weapon
  if (eligibleMelees.length === 1 && equippedWeapons.length === 1 && (eligibleMelees[0].quantity || 1) >= 2) {
    const offItem = eligibleMelees[0];
    return {
      ...offItem.linkedAttack!,
      id: `twf-offhand-${offItem.id}`,
      name: `${offItem.linkedAttack!.name}（副手双持）`,
      actionCost: 'bonus',
      isOffhand: true,
      sourceItemId: offItem.id,
      weaponProperties: inferWeaponProperties5e(offItem.linkedAttack!),
    };
  }

  return null;
}

/**
 * 5e PHB p.28 Halfling Lucky — universal handler for ALL d20 attacks, checks, saves, initiative, hide, grapple, death saves!
 * Properly handles Normal, Advantage, and Disadvantage rolls:
 * - If kept d20 === 1: reroll that 1 once, then re-evaluate advantage/disadvantage against the other rolled die!
 */
export function applyHalflingLuckyToRoll5e(
  result: RollResult,
  race?: string,
  actorName = '半身人'
): { rerolled: boolean; newDie?: number; note?: string } {
  if (!getRacialPassives5e(race).luckyReroll1) {
    return { rerolled: false };
  }
  const d20Term = result.terms.find((t) => t.sides === 20 && t.kept.length === 1);
  if (!d20Term || d20Term.kept[0] !== 1) {
    return { rerolled: false };
  }

  const reroll = rollSingleDie(20);
  const oldKept = d20Term.kept[0]; // 1

  let newKept = reroll;
  if (result.advantage === 'disadvantage' && d20Term.dropped.length > 0) {
    // Disadvantage originally rolled [1, other] -> kept=1, dropped=[other].
    // After rerolling the 1 into `reroll`, we compare `reroll` vs `other` and keep the lower!
    const otherDie = d20Term.dropped[0];
    newKept = Math.min(reroll, otherDie);
    const nextDropped = Math.max(reroll, otherDie);
    d20Term.rolls = [...d20Term.rolls, reroll];
    d20Term.kept = [newKept];
    d20Term.dropped = [1, nextDropped];
  } else if (result.advantage === 'advantage' && d20Term.dropped.length > 0) {
    // Advantage originally rolled [1, 1] -> reroll one 1 -> keep max(reroll, 1) = reroll
    const otherDie = d20Term.dropped[0];
    newKept = Math.max(reroll, otherDie);
    const nextDropped = Math.min(reroll, otherDie);
    d20Term.rolls = [...d20Term.rolls, reroll];
    d20Term.kept = [newKept];
    d20Term.dropped = [1, nextDropped];
  } else {
    d20Term.dropped.push(oldKept);
    d20Term.rolls.push(reroll);
    d20Term.kept[0] = newKept;
  }

  result.total += newKept - oldKept;
  result.isCritFail = newKept === 1;
  result.isCritSuccess = newKept === 20;

  const extra =
    result.advantage === 'disadvantage' && newKept !== reroll
      ? `（劣势取低 → 最终骰面 ${newKept}）`
      : '';
  return {
    rerolled: true,
    newDie: reroll,
    note: `🍀【${actorName}】触发半身人【幸运】被动：d20 掷出自然 1 自动重骰 → ${reroll}${extra}！`,
  };
}

/**
 * 5e PHB p.72 Great Weapon Fighting: when rolling damage for a two-handed melee weapon,
 * any 1 or 2 on a damage die is rerolled once (must use the new roll).
 */
export function applyGwfReroll12ToRoll5e(
  result: RollResult,
  actorName = '角色'
): { rerolledCount: number; note?: string } {
  const details: string[] = [];
  let delta = 0;

  for (const term of result.terms) {
    if (term.sign !== 1 || term.sides === 20) continue;
    for (let i = 0; i < term.kept.length; i++) {
      const val = term.kept[i];
      if (val === 1 || val === 2) {
        const next = rollSingleDie(term.sides);
        term.dropped.push(val);
        term.rolls.push(next);
        term.kept[i] = next;
        delta += next - val;
        details.push(`d${term.sides}: ${val}→${next}`);
      }
    }
  }

  if (details.length === 0) return { rerolledCount: 0 };
  result.total += delta;
  return {
    rerolledCount: details.length,
    note: `⚔️【${actorName}】触发【巨武器战斗】风格：双手武器伤骰出 1/2 自动重掷（${details.join('，')}，最终伤害 ${result.total}）！`,
  };
}

// ============================================================================
// 12. V25 Tier-2 Rules: Armor Proficiency, Prepared Spells, Class Passives,
//     PAM/Grapple Hand Check, Encumbrance, Currency & Hazard Zone Geometry
// ============================================================================

export function evaluateArmorProficiencyPenalty5e(
  character: Pick<CharacterSheet, 'className' | 'subclass' | 'race' | 'subrace' | 'proficienciesText' | 'inventory'>
): {
  hasPenalty: boolean;
  nonProficientItems: string[];
  blocksSpellcasting: boolean;
  strDexDisadvantage: boolean;
  reason?: string;
} {
  const inv = character.inventory || [];
  const equippedArmorOrShield = inv.filter(
    (i) => i.equipped && (i.kind === 'armor' || i.kind === 'shield')
  );
  if (equippedArmorOrShield.length === 0) {
    return { hasPenalty: false, nonProficientItems: [], blocksSpellcasting: false, strDexDisadvantage: false };
  }

  const classId = resolveClassIdByName(character.className);
  const classPreset = SRD_CLASSES.find((c) => c.id === classId);
  const profBlob = [
    classPreset?.armorAndWeaponProficiencies || '',
    character.proficienciesText || '',
    character.subclass || '',
    character.subrace || '',
  ].join(' ');

  const hasAll = /所有护甲|全部护甲|all armor/i.test(profBlob);
  const hasLight = hasAll || /轻甲|山地矮人|light armor/i.test(profBlob);
  const hasMedium = hasAll || /中甲|山地矮人|勇气学院|medium armor/i.test(profBlob);
  const hasHeavy = hasAll || /重甲|生命领域|暴风领域|战争领域|heavy armor/i.test(profBlob);
  const hasShield = /盾牌|勇气学院|shield/i.test(profBlob);

  const nonProficientItems: string[] = [];
  for (const item of equippedArmorOrShield) {
    if (item.kind === 'shield' || item.armorCategory === 'shield') {
      if (!hasShield) nonProficientItems.push(item.name);
    } else if (item.armorCategory === 'heavy') {
      if (!hasHeavy) nonProficientItems.push(item.name);
    } else if (item.armorCategory === 'medium') {
      if (!hasMedium) nonProficientItems.push(item.name);
    } else if (item.armorCategory === 'light') {
      if (!hasLight) nonProficientItems.push(item.name);
    }
  }

  if (nonProficientItems.length === 0) {
    return { hasPenalty: false, nonProficientItems: [], blocksSpellcasting: false, strDexDisadvantage: false };
  }

  return {
    hasPenalty: true,
    nonProficientItems,
    blocksSpellcasting: true,
    strDexDisadvantage: true,
    reason: `未熟练穿戴【${nonProficientItems.join('、')}】（PHB p.144）：无法施法，且力量/敏捷攻击、检定与豁免均处于劣势！`,
  };
}

export function getPreparedSpellRule5e(
  character: Pick<CharacterSheet, 'className' | 'level' | 'abilities' | 'spellcastingAbility' | 'knownSpells'>
): {
  isPreparedCaster: boolean;
  maxPrepared: number;
  currentPreparedCount: number;
} {
  const cid = resolveClassIdByName(character.className);
  const isPreparedCaster = cid === 'cleric' || cid === 'druid' || cid === 'paladin' || cid === 'wizard';
  if (!isPreparedCaster) {
    return { isPreparedCaster: false, maxPrepared: 99, currentPreparedCount: 0 };
  }
  const ab: AbilityKey =
    character.spellcastingAbility ||
    (cid === 'wizard' ? 'int' : cid === 'paladin' ? 'cha' : 'wis');
  const mod = calcAbilityMod(character.abilities[ab]);
  const lvlFactor = cid === 'paladin' ? Math.floor(character.level / 2) : character.level;
  const maxPrepared = Math.max(1, lvlFactor + mod);
  const currentPreparedCount = (character.knownSpells || []).filter(
    (s) => s.level >= 1 && s.prepared !== false
  ).length;
  return { isPreparedCaster, maxPrepared, currentPreparedCount };
}

export function hasBarbarianDangerSense5e(
  character: Pick<CharacterSheet, 'className' | 'level' | 'conditions'>
): boolean {
  if (!/野蛮人|barbarian/i.test(character.className || '') || character.level < 2) return false;
  const conds = new Set(character.conditions || []);
  return !conds.has('失明') && !conds.has('耳聋') && !conds.has('失能') && !conds.has('昏迷') && !conds.has('麻痹') && !conds.has('眩晕') && !conds.has('石化');
}

export function hasBarbarianFeralInstinct5e(
  character: Pick<CharacterSheet, 'className' | 'level'>
): boolean {
  return /野蛮人|barbarian/i.test(character.className || '') && character.level >= 7;
}

export function getBrutalCriticalExtraDice5e(
  character: Pick<CharacterSheet, 'className' | 'level'>
): number {
  if (!/野蛮人|barbarian/i.test(character.className || '')) return 0;
  if (character.level >= 17) return 3;
  if (character.level >= 13) return 2;
  if (character.level >= 9) return 1;
  return 0;
}

export function hasImprovedDivineSmite5e(
  character: Pick<CharacterSheet, 'className' | 'level'>
): boolean {
  return /圣武士|paladin/i.test(character.className || '') && character.level >= 11;
}

export function getBardSongOfRestDie5e(
  character: Pick<CharacterSheet, 'className' | 'level'>
): number {
  if (!/吟游诗人|bard/i.test(character.className || '') || character.level < 2) return 0;
  if (character.level >= 17) return 12;
  if (character.level >= 13) return 10;
  if (character.level >= 9) return 8;
  return 6;
}

export function getPamBonusAttack5e(character: CharacterSheet): CharacterAttack | null {
  const feats = getCharacterFeatsAndInvocations5e(character);
  if (!feats.pam) return null;
  const inv = character.inventory || [];
  const pamItem = inv.find(
    (i) =>
      i.equipped &&
      i.kind === 'weapon' &&
      i.linkedAttack &&
      /戟|长柄|长棍|短矛|长矛|glaive|halberd|quarterstaff|spear/i.test(i.linkedAttack.name)
  );
  if (!pamItem?.linkedAttack) return null;
  return {
    ...pamItem.linkedAttack,
    id: `pam-butt-${pamItem.id}`,
    name: `${pamItem.linkedAttack.name}（杖尾钝击 · PAM）`,
    actionCost: 'bonus',
    damageExpr: '1d4',
    damageType: '钝击',
    versatileDamageExpr: undefined,
    isOffhand: false,
    sourceItemId: pamItem.id,
  };
}

export function checkFreeHandForGrapple5e(
  character: Pick<CharacterSheet, 'inventory'>
): { ok: boolean; reason?: string } {
  const inv = character.inventory || [];
  const eqWeapons = inv.filter((i) => i.equipped && i.kind === 'weapon' && i.linkedAttack);
  const hasShield = inv.some((i) => i.equipped && i.kind === 'shield');
  const hasTwoHanded = eqWeapons.some(
    (w) =>
      inferWeaponProperties5e(w.linkedAttack!).includes('two-handed') ||
      w.linkedAttack!.gripMode === 'two-handed'
  );
  if (hasTwoHanded) {
    return { ok: false, reason: '双手正握持双手武器，发起擒抱须至少腾出一只空闲手！' };
  }
  if (hasShield && eqWeapons.length >= 1) {
    return { ok: false, reason: '当前同时持盾与武器，双手已占满，发起擒抱须至少腾出一只空闲手！' };
  }
  if (eqWeapons.length >= 2) {
    return { ok: false, reason: '当前正在双持武器，双手已占满，发起擒抱须至少腾出一只空闲手！' };
  }
  return { ok: true };
}

export function inferItemWeightLb5e(item: InventoryItem): number {
  if (item.weightLb !== undefined) return item.weightLb;
  if (item.kind === 'armor') {
    if (item.armorCategory === 'heavy') return 55;
    if (item.armorCategory === 'medium') return 25;
    return 10;
  }
  if (item.kind === 'shield') return 6;
  if (item.kind === 'weapon') {
    const props = item.linkedAttack ? inferWeaponProperties5e(item.linkedAttack) : [];
    if (props.includes('heavy')) return 7;
    if (props.includes('light')) return 1.5;
    return 3;
  }
  if (item.kind === 'consumable') return 0.5;
  return 1;
}

export function computeEncumbrance5e(
  character: Pick<CharacterSheet, 'abilities' | 'inventory' | 'currency'>
): {
  totalWeightLb: number;
  capacityLb: number;
  encumberedThresholdLb: number;
  heavyThresholdLb: number;
  status: 'normal' | 'encumbered' | 'heavy' | 'over';
} {
  const str = character.abilities?.str ?? 10;
  const capacityLb = str * 15;
  const encumberedThresholdLb = str * 5;
  const heavyThresholdLb = str * 10;
  let total = 0;
  for (const item of character.inventory || []) {
    total += inferItemWeightLb5e(item) * Math.max(0, item.quantity || 1);
  }
  const c = character.currency;
  const totalCoins = (c?.cp || 0) + (c?.sp || 0) + (c?.ep || 0) + (c?.gp || 0) + (c?.pp || 0);
  total += totalCoins / 50;
  const totalWeightLb = Math.round(total * 10) / 10;
  const status =
    totalWeightLb > capacityLb
      ? 'over'
      : totalWeightLb > heavyThresholdLb
        ? 'heavy'
        : totalWeightLb > encumberedThresholdLb
          ? 'encumbered'
          : 'normal';
  return { totalWeightLb, capacityLb, encumberedThresholdLb, heavyThresholdLb, status };
}

export function convertCurrencyToGp5e(currency: CharacterSheet['currency']): number {
  const totalCp =
    (currency.cp || 0) +
    (currency.sp || 0) * 10 +
    (currency.ep || 0) * 50 +
    (currency.gp || 0) * 100 +
    (currency.pp || 0) * 1000;
  return Math.round((totalCp / 100) * 100) / 100;
}

export function consolidateCurrency5e(currency: CharacterSheet['currency']): CharacterSheet['currency'] {
  let totalCp =
    (currency.cp || 0) +
    (currency.sp || 0) * 10 +
    (currency.ep || 0) * 50 +
    (currency.gp || 0) * 100 +
    (currency.pp || 0) * 1000;
  const pp = Math.floor(totalCp / 1000);
  totalCp -= pp * 1000;
  const gp = Math.floor(totalCp / 100);
  totalCp -= gp * 100;
  const sp = Math.floor(totalCp / 10);
  totalCp -= sp * 10;
  return { pp, gp, ep: 0, sp, cp: totalCp };
}

export function isTokenInsideHazardZone5e(
  token: MapToken,
  zone: MapHazardZone,
  battleMap: BattleMapState,
  combatants?: Combatant[]
): boolean {
  let originX = zone.x;
  let originY = zone.y;
  if (zone.attachedToCombatantId && combatants) {
    const anchorCmb = combatants.find((c) => c.id === zone.attachedToCombatantId);
    const anchorTok = anchorCmb ? findTokenForCombatant(anchorCmb, battleMap.tokens) : undefined;
    if (anchorTok) {
      originX = anchorTok.x;
      originY = anchorTok.y;
    }
  }
  return isTokenInsideAoeTemplate(
    token,
    {
      shape: zone.shape,
      sizeFt: zone.sizeFt,
      widthFt: zone.widthFt,
      originMode: zone.shape === 'line' ? 'point' : zone.shape === 'aura' ? 'self' : 'point',
      originX,
      originY,
      angleRad: ((zone.angleDeg || 0) * Math.PI) / 180,
    },
    battleMap.gridSize
  );
}

// ============================================================================
// V28: P0 + P1 Rules Engine (Multiclassing, Encumbrance, Underwater, Feats, Monster Traits)
// ============================================================================

/** PHB p.163 Multiclassing Ability Score Prerequisites */
export const MULTICLASS_PREREQUISITES_5E: Record<
  string,
  { abilities: AbilityKey[]; mode: 'all' | 'any'; minScore: number; label: string }
> = {
  野蛮人: { abilities: ['str'], mode: 'all', minScore: 13, label: '力量 13' },
  吟游诗人: { abilities: ['cha'], mode: 'all', minScore: 13, label: '魅力 13' },
  牧师: { abilities: ['wis'], mode: 'all', minScore: 13, label: '感知 13' },
  德鲁伊: { abilities: ['wis'], mode: 'all', minScore: 13, label: '感知 13' },
  战士: { abilities: ['str', 'dex'], mode: 'any', minScore: 13, label: '力量或敏捷 13' },
  武僧: { abilities: ['dex', 'wis'], mode: 'all', minScore: 13, label: '敏捷 13 且 感知 13' },
  圣武士: { abilities: ['str', 'cha'], mode: 'all', minScore: 13, label: '力量 13 且 魅力 13' },
  游侠: { abilities: ['dex', 'wis'], mode: 'all', minScore: 13, label: '敏捷 13 且 感知 13' },
  游荡者: { abilities: ['dex'], mode: 'all', minScore: 13, label: '敏捷 13' },
  术士: { abilities: ['cha'], mode: 'all', minScore: 13, label: '魅力 13' },
  邪术师: { abilities: ['cha'], mode: 'all', minScore: 13, label: '魅力 13' },
  法师: { abilities: ['int'], mode: 'all', minScore: 13, label: '智力 13' },
};

function normalizeClassKeyForMulticlass(className: string): string {
  const clean = (className || '').replace(/（.*）|\(.*\)/g, '').trim();
  for (const k of Object.keys(MULTICLASS_PREREQUISITES_5E)) {
    if (clean.includes(k)) return k;
  }
  return clean;
}

export function evaluateMulticlassEligibility5e(
  character: Pick<CharacterSheet, 'className' | 'abilities' | 'multiclassLevels'>,
  targetClassName: string
): { eligible: boolean; reason?: string } {
  const checkOne = (cls: string): { ok: boolean; label?: string } => {
    const k = normalizeClassKeyForMulticlass(cls);
    const req = MULTICLASS_PREREQUISITES_5E[k];
    if (!req) return { ok: true };
    const pass =
      req.mode === 'any'
        ? req.abilities.some((a) => (character.abilities[a] ?? 10) >= req.minScore)
        : req.abilities.every((a) => (character.abilities[a] ?? 10) >= req.minScore);
    return pass ? { ok: true } : { ok: false, label: `${k} 需 ${req.label}` };
  };
  const curCheck = checkOne(character.className);
  if (!curCheck.ok) {
    return { eligible: false, reason: `主职业不满足兼职前置（${curCheck.label}）` };
  }
  for (const mc of character.multiclassLevels || []) {
    const mcCheck = checkOne(mc.className);
    if (!mcCheck.ok) {
      return { eligible: false, reason: `已兼职职业不满足前置（${mcCheck.label}）` };
    }
  }
  const tgtCheck = checkOne(targetClassName);
  if (!tgtCheck.ok) {
    return { eligible: false, reason: `目标职业不满足兼职前置（${tgtCheck.label}）` };
  }
  return { eligible: true };
}

export function getTotalCharacterLevel5e(
  character: Pick<CharacterSheet, 'level' | 'multiclassLevels'> & { className?: string }
): number {
  const entries = character.multiclassLevels || [];
  if (entries.length === 0) {
    return Math.max(1, Math.min(20, Math.floor(character.level || 1)));
  }
  const sumAll = entries.reduce((sum, m) => sum + Math.max(0, Math.floor(m.level || 0)), 0);
  const includesPrimary = Boolean(
    character.className &&
      entries.some(
        (m) =>
          m.className === character.className ||
          resolveClassIdByName(m.className) === resolveClassIdByName(character.className || '')
      )
  );
  const inferred = includesPrimary ? sumAll : sumAll + 1;
  return Math.max(1, Math.min(20, Math.max(Math.floor(character.level || 1), inferred)));
}

const MULTICLASS_SLOT_TABLE_5E: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // 0
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 1
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 2
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 3
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 4
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 5
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 6
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 7
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // 8
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // 9
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // 10
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 11
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 12
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 13
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 14
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 15
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1], // 20
];

/** PHB p.164–165 Multiclass Combined Spell Slots Calculator (excludes Warlock Pact Magic) */
export function computeMulticlassSpellSlots5e(
  entries: Array<{ className: string; level: number; subclass?: string }>
): { effectiveCasterLevel: number; slots: Record<SpellLevel, number> } {
  let eff = 0;
  for (const e of entries) {
    const k = normalizeClassKeyForMulticlass(e.className);
    const lvl = Math.max(0, Math.floor(e.level || 0));
    if (['吟游诗人', '牧师', '德鲁伊', '术士', '法师'].includes(k)) {
      eff += lvl;
    } else if (['圣武士', '游侠'].includes(k)) {
      eff += Math.floor(lvl / 2);
    } else if (/奥法骑士|诡术师|eldritch knight|arcane trickster/i.test(e.subclass || '')) {
      eff += Math.floor(lvl / 3);
    }
  }
  const clamped = Math.max(0, Math.min(20, eff));
  const row = MULTICLASS_SLOT_TABLE_5E[clamped];
  const slots = {
    1: row[0],
    2: row[1],
    3: row[2],
    4: row[3],
    5: row[4],
    6: row[5],
    7: row[6],
    8: row[7],
    9: row[8],
  } as Record<SpellLevel, number>;
  return { effectiveCasterLevel: clamped, slots };
}

/** PHB p.176 Variant Encumbrance Speed & Disadvantage Penalty */
export function computeEncumbrancePenalty5e(
  character: Pick<CharacterSheet, 'abilities' | 'inventory' | 'currency'>,
  enabled?: boolean
): {
  totalWeightLb: number;
  encumberedAtLb: number;
  heavilyEncumberedAtLb: number;
  maxCarryLb: number;
  tier: 'normal' | 'encumbered' | 'heavily_encumbered' | 'overloaded';
  speedPenaltyFt: number;
  physicalDisadvantage: boolean;
  label?: string;
} {
  const str = character.abilities?.str ?? 10;
  const invLb = (character.inventory || []).reduce(
    (sum, item) => sum + inferItemWeightLb5e(item) * Math.max(0, item.quantity || 0),
    0
  );
  const coins =
    (character.currency?.cp || 0) +
    (character.currency?.sp || 0) +
    (character.currency?.ep || 0) +
    (character.currency?.gp || 0) +
    (character.currency?.pp || 0);
  const totalWeightLb = Math.round((invLb + coins / 50) * 10) / 10;
  const encumberedAtLb = str * 5;
  const heavilyEncumberedAtLb = str * 10;
  const maxCarryLb = str * 15;

  if (!enabled) {
    return {
      totalWeightLb,
      encumberedAtLb,
      heavilyEncumberedAtLb,
      maxCarryLb,
      tier: totalWeightLb > maxCarryLb ? 'overloaded' : 'normal',
      speedPenaltyFt: 0,
      physicalDisadvantage: false,
    };
  }
  if (totalWeightLb > maxCarryLb) {
    return {
      totalWeightLb,
      encumberedAtLb,
      heavilyEncumberedAtLb,
      maxCarryLb,
      tier: 'overloaded',
      speedPenaltyFt: 25,
      physicalDisadvantage: true,
      label: `超载 (${totalWeightLb}/${maxCarryLb} lb)：移速降至 5 尺且力/敏/体劣势`,
    };
  }
  if (totalWeightLb > heavilyEncumberedAtLb) {
    return {
      totalWeightLb,
      encumberedAtLb,
      heavilyEncumberedAtLb,
      maxCarryLb,
      tier: 'heavily_encumbered',
      speedPenaltyFt: 20,
      physicalDisadvantage: true,
      label: `重度负重 (${totalWeightLb}/${heavilyEncumberedAtLb} lb)：移速 -20 尺且力/敏/体劣势`,
    };
  }
  if (totalWeightLb > encumberedAtLb) {
    return {
      totalWeightLb,
      encumberedAtLb,
      heavilyEncumberedAtLb,
      maxCarryLb,
      tier: 'encumbered',
      speedPenaltyFt: 10,
      physicalDisadvantage: false,
      label: `轻度负重 (${totalWeightLb}/${encumberedAtLb} lb)：移速 -10 尺`,
    };
  }
  return {
    totalWeightLb,
    encumberedAtLb,
    heavilyEncumberedAtLb,
    maxCarryLb,
    tier: 'normal',
    speedPenaltyFt: 0,
    physicalDisadvantage: false,
  };
}

/** PHB p.198 Underwater Combat Evaluator */
export function evaluateUnderwaterCombat5e(opts: {
  enabled?: boolean;
  isMelee: boolean;
  weaponName?: string;
  damageType?: string;
  hasSwimSpeed?: boolean;
}): { meleeDisadvantage: boolean; fireResistance: boolean; reason?: string } {
  if (!opts.enabled) return { meleeDisadvantage: false, fireResistance: false };
  const isPiercingAllowed =
    /穿刺|匕首|标枪|短剑|矛|三叉戟|dagger|javelin|shortsword|spear|trident/i.test(
      `${opts.weaponName || ''} ${opts.damageType || ''}`
    );
  const meleeDisadvantage = Boolean(opts.isMelee && !opts.hasSwimSpeed && !isPiercingAllowed);
  return {
    meleeDisadvantage,
    fireResistance: true,
    reason: meleeDisadvantage
      ? '🌊 水下战斗：无游泳速度且非穿刺近战武器攻击劣势 (PHB p.198)'
      : undefined,
  };
}

/** PHB p.165 Crossbow Expert: Bonus Action Hand Crossbow shot after attacking with a 1-handed weapon */
export function getCrossbowExpertBonusAttack5e(
  character: CharacterSheet
): CharacterAttack | null {
  if (!getCharacterFeatsAndInvocations5e(character).crossbowExpert) return null;
  const handXbow = (character.attacks || []).find((a) => /手弩|hand\s*crossbow/i.test(a.name));
  if (!handXbow) return null;
  return {
    ...handXbow,
    id: `cbe-bonus-${handXbow.id}`,
    name: `${handXbow.name}（弩手专家附赠）`,
    actionCost: 'bonus',
  };
}

/** V28: Monster High-Frequency Special Traits Bonus Damage / Auto-Advantage / Auto-Crit Evaluator */
export function evaluateMonsterSpecialBonusDamage5e(opts: {
  attacker: Combatant;
  target?: Combatant;
  combatants: Combatant[];
  battleMap?: BattleMapState | null;
  round: number;
  attackAdvMode?: AdvantageMode;
}): {
  extraDamageDice?: string;
  extraDamageLabel?: string;
  autoAdvantage?: boolean;
  autoAdvantageReason?: string;
  autoCritOnHit?: boolean;
  autoCritReason?: string;
} {
  const { attacker, target, combatants, battleMap, round, attackAdvMode } = opts;
  const traits = attacker.statBlock?.traits || [];
  if (!target || traits.length === 0) return {};

  const traitText = traits.map((t) => `${t.name} ${t.description}`).join('\n');
  const isTargetSurprised = Boolean(target.surprised || target.conditions.includes('受惊'));
  const result: {
    extraDamageDice?: string;
    extraDamageLabel?: string;
    autoAdvantage?: boolean;
    autoAdvantageReason?: string;
    autoCritOnHit?: boolean;
    autoCritReason?: string;
  } = {};

  // 1. Assassin Assassinate (暗杀): Auto-advantage vs unacted in Round 1 + Auto-Crit vs Surprised!
  if (/暗杀|Assassinate/i.test(traitText)) {
    if (round === 1 && (isTargetSurprised || (target.initiative ?? 0) < (attacker.initiative ?? 0))) {
      result.autoAdvantage = true;
      result.autoAdvantageReason = '🗡️ 刺客【暗杀】：首轮对未行动/受惊目标攻击优势';
    }
    if (isTargetSurprised) {
      result.autoCritOnHit = true;
      result.autoCritReason = '💀 刺客【暗杀】：命中受惊目标自动重击（伤害骰翻倍）！';
    }
  }

  // 2. Bugbear Surprise Attack (突袭攻击): +2d6 vs Surprised in Round 1
  if (/突袭攻击|Surprise Attack/i.test(traitText) && round === 1 && isTargetSurprised) {
    result.extraDamageDice = '2d6';
    result.extraDamageLabel = '突袭攻击 +2d6';
  }

  // 3. Hobgoblin Martial Advantage (军事优势): +2d6 if a living non-incapacitated ally is within 5ft of target
  const hasAdjacentAlly = (() => {
    if (!battleMap) return false;
    const tTok = findTokenForCombatant(target, battleMap.tokens);
    if (!tTok) return false;
    return combatants.some((c) => {
      if (c.id === attacker.id || c.id === target.id) return false;
      if (!isTargetAllyOf(attacker, c)) return false;
      if (isCombatantDead(c) || isCombatantIncapacitated(c.conditions, c.hp).incapacitated) return false;
      const cTok = findTokenForCombatant(c, battleMap.tokens);
      return Boolean(cTok && calcTokenDistanceFt(cTok, tTok, battleMap.gridSize) <= 5);
    });
  })();

  if (!result.extraDamageDice && /军事优势|Martial Advantage/i.test(traitText) && hasAdjacentAlly) {
    result.extraDamageDice = '2d6';
    result.extraDamageLabel = '军事优势 +2d6';
  }

  // 4. Spy Sneak Attack (偷袭): +2d6 if advantage or adjacent ally
  if (
    !result.extraDamageDice &&
    /偷袭[（(]2d6[）)]|Sneak Attack/i.test(traitText) &&
    (attackAdvMode === 'advantage' || result.autoAdvantage || hasAdjacentAlly)
  ) {
    result.extraDamageDice = '2d6';
    result.extraDamageLabel = '密探偷袭 +2d6';
  }

  return result;
}

/** V28: Monster Trait Helpers (Incorporeal Move, Spider Climb, Sunlight Penalty) */
export function hasMonsterIncorporealMove5e(statBlock?: MonsterStatBlock): boolean {
  return Boolean(
    statBlock?.traits?.some((t) => /虚体移动|Incorporeal Movement/i.test(`${t.name} ${t.description}`))
  );
}

export function hasMonsterSpiderClimb5e(statBlock?: MonsterStatBlock): boolean {
  return Boolean(
    statBlock?.traits?.some((t) => /蛛行术|蛛网感知|Spider Climb|Web Walker/i.test(`${t.name} ${t.description}`))
  );
}

export function hasMonsterSunlightPenalty5e(statBlock?: MonsterStatBlock): boolean {
  return Boolean(
    statBlock?.traits?.some((t) =>
      /日光敏感|日照敏感|阳光虚弱|日光过敏|Sunlight Sensitivity|Sunlight Hypersensitivity/i.test(
        `${t.name} ${t.description}`
      )
    )
  );
}

export type CompanionKind5e = 'familiar' | 'mount' | 'summon' | 'spiritual_weapon';

/**
 * 5e Companion Token Spawning Eligibility (prevents PLs from arbitrarily spawning companions without
 * owning the corresponding spell, class feature, mount item, or DM DIY authorization).
 */
export function evaluateCompanionEligibility5e(
  character?: Pick<CharacterSheet, 'className' | 'subclass' | 'knownSpells' | 'featuresAndNotes' | 'inventory'> | null,
  combatant?: Pick<Combatant, 'spiritualWeaponActive'> | null,
  allowDiy = false
): Record<CompanionKind5e, { allowed: boolean; reason?: string }> {
  if (allowDiy) {
    return {
      familiar: { allowed: true },
      mount: { allowed: true },
      summon: { allowed: true },
      spiritual_weapon: { allowed: true },
    };
  }
  const spellsText = (character?.knownSpells || []).map((s) => `${s.id} ${s.name}`).join(' ');
  const notesText = `${character?.className || ''} ${character?.subclass || ''} ${character?.featuresAndNotes || ''}`;
  const invItems = (character?.inventory || []).filter((i) => i.quantity > 0);

  const canFamiliar =
    /sp-find-familiar|寻获魔宠|魔宠|find\s*familiar|锁链魔契|pact\s*of\s*the\s*chain/i.test(
      `${spellsText} ${notesText}`
    );
  const canMount =
    /sp-find-steed|寻获坐骑|find\s*steed/i.test(`${spellsText} ${notesText}`) ||
    invItems.some((i) => /战马|骑乘马|坐骑|骡|骆驼|狮鹫|马匹|steed|horse|pony|mount/i.test(i.name));
  const canSummon =
    /sp-conjure-animals|召唤|conjure|summon/i.test(spellsText) ||
    /驯兽师|beast\s*master/i.test(notesText);
  const canSpiritualWeapon = Boolean(combatant?.spiritualWeaponActive);

  return {
    familiar: canFamiliar
      ? { allowed: true }
      : { allowed: false, reason: '需习得【寻获魔宠】或邪术师【锁链魔契】（或由 DM 授权）' },
    mount: canMount
      ? { allowed: true }
      : { allowed: false, reason: '需拥有坐骑物品（如战马/骑乘马）或习得【寻获坐骑】' },
    summon: canSummon
      ? { allowed: true }
      : { allowed: false, reason: '需习得召唤系法术（如【动物召唤术】）或游侠【驯兽师】子职' },
    spiritual_weapon: canSpiritualWeapon
      ? { allowed: true }
      : { allowed: false, reason: '需先施放【灵体武器】法术并在持续回合内' },
  };
}

/**
 * PHB p.201 Ritual Casting class eligibility check.
 * Wizard, Cleric, Druid, Bard have Ritual Casting by class; Warlock has it via Pact of the Tome;
 * any character can also have the Ritual Caster feat in notes.
 */
export function isClassRitualCaster5e(
  character: Pick<CharacterSheet, 'className' | 'multiclassLevels' | 'featuresAndNotes'>
): { allowed: boolean; canCastUnprepared: boolean; reason?: string } {
  const allClasses = [
    character.className || '',
    ...(character.multiclassLevels || []).map((m) => m.className || ''),
  ].join(' ');
  const notes = character.featuresAndNotes || '';
  const isWizard = /法师|wizard/i.test(allClasses);
  const isBookRitual = isWizard || /契约之书|Pact of the Tome|仪式施法者|Ritual Caster/i.test(notes);
  if (isBookRitual) {
    return { allowed: true, canCastUnprepared: true };
  }
  if (/牧师|德鲁伊|吟游诗人|cleric|druid|bard/i.test(allClasses)) {
    return { allowed: true, canCastUnprepared: false };
  }
  return {
    allowed: false,
    canCastUnprepared: false,
    reason: '当前职业无仪式施法特性（仅法师/牧师/德鲁伊/吟游诗人/契约之书邪术师支持仪式施法）',
  };
}

/**
 * Unified 5e Saving Throw modifier evaluator (conditions, exhaustion, armor proficiency, encumbrance, Dodge).
 */
export function evaluateSavingThrowModifiers5e(params: {
  ability: AbilityKey;
  conditions: string[];
  exhaustion?: number;
  unproficientArmor?: boolean;
  encumbranceDisadvantage?: boolean;
  isBarbarianDangerSense?: boolean;
  isRage?: boolean;
  isWarCasterConcentration?: boolean;
  userMode?: 'normal' | 'advantage' | 'disadvantage';
}): {
  autoFail: boolean;
  autoFailReason?: string;
  mode: 'normal' | 'advantage' | 'disadvantage';
  advReasons: string[];
  disReasons: string[];
} {
  const conds = params.conditions || [];
  const ab = params.ability;
  if ((ab === 'str' || ab === 'dex') && conds.some((c) => ['麻痹', '石化', '眩晕', '昏迷'].includes(c))) {
    const cause = conds.find((c) => ['麻痹', '石化', '眩晕', '昏迷'].includes(c)) || '失能';
    return {
      autoFail: true,
      autoFailReason: `处于【${cause}】状态，力量/敏捷豁免自动失败（PHB p.291）`,
      mode: 'normal',
      advReasons: [],
      disReasons: [cause],
    };
  }
  const advReasons: string[] = [];
  const disReasons: string[] = [];
  if (params.userMode === 'advantage') advReasons.push('手动优势');
  if (params.userMode === 'disadvantage') disReasons.push('手动劣势');
  if (params.isWarCasterConcentration && ab === 'con') advReasons.push('战地施法者');
  if (ab === 'str' && (params.isRage || conds.includes('狂暴'))) advReasons.push('狂暴');
  if (ab === 'dex') {
    const blindOrDeafOrIncap = conds.some((c) =>
      ['失明', '耳聋', '失能', '昏迷', '麻痹', '眩晕', '石化'].includes(c)
    );
    if (params.isBarbarianDangerSense && !blindOrDeafOrIncap) advReasons.push('危险感知');
    if (conds.includes('回避') && !conds.some((c) => ['失能', '昏迷', '麻痹', '眩晕', '石化', '被擒抱', '束缚'].includes(c))) {
      advReasons.push('回避动作');
    }
    if (conds.includes('束缚')) disReasons.push('束缚');
  }
  if ((params.exhaustion || 0) >= 3) disReasons.push('力竭3+级');
  if (params.unproficientArmor && (ab === 'str' || ab === 'dex')) disReasons.push('未熟练穿甲');
  if (params.encumbranceDisadvantage && (ab === 'str' || ab === 'dex' || ab === 'con')) disReasons.push('重度负重');

  const mode: 'normal' | 'advantage' | 'disadvantage' =
    advReasons.length > 0 && disReasons.length > 0
      ? 'normal'
      : advReasons.length > 0
        ? 'advantage'
        : disReasons.length > 0
          ? 'disadvantage'
          : 'normal';
  return { autoFail: false, mode, advReasons, disReasons };
}

/**
 * Unified 5e Ability / Skill / Initiative check modifier evaluator.
 */
export function evaluateAbilityCheckModifiers5e(params: {
  ability: AbilityKey;
  conditions: string[];
  exhaustion?: number;
  unproficientArmor?: boolean;
  encumbranceDisadvantage?: boolean;
  stealthArmorDisadvantage?: boolean;
  isStealth?: boolean;
  isRageStr?: boolean;
  isInitiative?: boolean;
  isFeralInstinct?: boolean;
  helpedCheck?: boolean;
  userMode?: 'normal' | 'advantage' | 'disadvantage';
}): {
  mode: 'normal' | 'advantage' | 'disadvantage';
  advReasons: string[];
  disReasons: string[];
} {
  const conds = params.conditions || [];
  const ab = params.ability;
  const advReasons: string[] = [];
  const disReasons: string[] = [];
  if (params.userMode === 'advantage') advReasons.push('手动优势');
  if (params.userMode === 'disadvantage') disReasons.push('手动劣势');
  if (params.helpedCheck) advReasons.push('队友协助');
  if (params.isRageStr && ab === 'str') advReasons.push('狂暴力量');
  if (params.isInitiative && params.isFeralInstinct) advReasons.push('野性本能');
  if (conds.includes('中毒')) disReasons.push('中毒');
  if (conds.includes('恐慌')) disReasons.push('恐慌');
  if ((params.exhaustion || 0) >= 1) disReasons.push('力竭1+级');
  if (params.isStealth && params.stealthArmorDisadvantage) disReasons.push('护甲隐匿劣势');
  if (params.unproficientArmor && (ab === 'str' || ab === 'dex')) disReasons.push('未熟练穿甲');
  if (params.encumbranceDisadvantage && (ab === 'str' || ab === 'dex' || ab === 'con')) disReasons.push('重度负重');

  const mode: 'normal' | 'advantage' | 'disadvantage' =
    advReasons.length > 0 && disReasons.length > 0
      ? 'normal'
      : advReasons.length > 0
        ? 'advantage'
        : disReasons.length > 0
          ? 'disadvantage'
          : 'normal';
  return { mode, advReasons, disReasons };
}

/**
 * Defensive normalizer for imported or hydrated CharacterSheet JSON (prevents white-screen crashes on partial/legacy files).
 */
export const CHARACTER_SCHEMA_VERSION = 2;
export const MODULE_SCHEMA_VERSION = 2;

export function sanitizeCharacterSheet5e(raw: unknown, fallbackName = '冒险者'): CharacterSheet {
  const base = createDefaultCharacter(fallbackName);
  if (!raw || typeof raw !== 'object') return { ...base, schemaVersion: CHARACTER_SCHEMA_VERSION };
  const p = raw as Partial<CharacterSheet>;
  const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
  const str = (v: unknown, def: string) => (typeof v === 'string' ? v : def);
  const validAbilities: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const validItemKinds: ItemKind[] = ['weapon', 'armor', 'shield', 'wondrous', 'consumable', 'gear'];
  const rawAb = (p.abilities && typeof p.abilities === 'object' ? p.abilities : {}) as Partial<Record<AbilityKey, number>>;
  const rawHp = (p.hp && typeof p.hp === 'object' ? p.hp : {}) as Partial<CharacterSheet['hp']>;
  const rawHd = (p.hitDice && typeof p.hitDice === 'object' ? p.hitDice : {}) as Partial<CharacterSheet['hitDice']>;
  const rawCur = (p.currency && typeof p.currency === 'object' ? p.currency : {}) as Partial<CharacterSheet['currency']>;
  const rawDs = (p.deathSaves && typeof p.deathSaves === 'object' ? p.deathSaves : {}) as Partial<CharacterSheet['deathSaves']>;
  const rawPact = (p.pactSlots && typeof p.pactSlots === 'object' ? p.pactSlots : {}) as Partial<CharacterSheet['pactSlots']>;
  const validHitDie = [6, 8, 10, 12].includes(Number(p.hitDie)) ? (Number(p.hitDie) as 6 | 8 | 10 | 12) : base.hitDie;

  const mergedSlots = { ...base.spellSlots };
  if (p.spellSlots && typeof p.spellSlots === 'object') {
    for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]) {
      const s = (p.spellSlots as Record<number, { max?: number; used?: number }>)[lvl];
      if (s && typeof s === 'object') {
        const m = Math.max(0, Math.floor(num(s.max, 0)));
        mergedSlots[lvl] = { max: m, used: Math.max(0, Math.min(m, Math.floor(num(s.used, 0)))) };
      }
    }
  }

  const cleanResources: ClassResource[] = Array.isArray(p.resources)
    ? p.resources
        .filter((r): r is ClassResource => Boolean(r && typeof r === 'object'))
        .map((r, idx) => {
          const max = Math.max(1, Math.floor(num(r.max, 1)));
          return {
            ...r,
            id: str(r.id, `res-${idx + 1}`) || `res-${idx + 1}`,
            name: str(r.name, `资源 ${idx + 1}`).trim() || `资源 ${idx + 1}`,
            max,
            current: Math.max(0, Math.min(max, Math.floor(num(r.current, max)))),
            resetOn: r.resetOn === 'short' ? 'short' : 'long',
          };
        })
    : base.resources;

  const cleanAttacks: CharacterAttack[] = Array.isArray(p.attacks)
    ? p.attacks
        .filter((a): a is CharacterAttack => Boolean(a && typeof a === 'object'))
        .map((a, idx) => ({
          ...a,
          id: str(a.id, `atk-${idx + 1}`) || `atk-${idx + 1}`,
          name: str(a.name, `攻击 ${idx + 1}`).trim() || `攻击 ${idx + 1}`,
          attackType:
            a.attackType === 'ranged' || a.attackType === 'spell' ? a.attackType : 'melee',
          ability:
            a.ability === 'spell' || validAbilities.includes(a.ability as AbilityKey)
              ? a.ability
              : 'str',
          proficient: a.proficient !== false,
          extraAtkBonus: Math.floor(num(a.extraAtkBonus, 0)),
          damageExpr: str(a.damageExpr, '1d6').trim() || '1d6',
          addAbilityToDamage: a.addAbilityToDamage !== false,
          damageType: str(a.damageType, '挥砍').trim() || '挥砍',
        }))
    : base.attacks;

  const cleanSpells: CharacterSpell[] = Array.isArray(p.knownSpells)
    ? p.knownSpells
        .filter((s): s is CharacterSpell => Boolean(s && typeof s === 'object'))
        .map((s, idx) => ({
          ...s,
          id: str(s.id, `sp-${idx + 1}`) || `sp-${idx + 1}`,
          name: str(s.name, `法术 ${idx + 1}`).trim() || `法术 ${idx + 1}`,
          level: Math.max(0, Math.min(9, Math.floor(num(s.level, 0)))) as 0 | SpellLevel,
          actionCost:
            s.actionCost === 'bonus' || s.actionCost === 'reaction' || s.actionCost === 'free'
              ? s.actionCost
              : 'action',
          concentration: Boolean(s.concentration),
          attackType:
            s.attackType === 'spell' ||
            s.attackType === 'save' ||
            s.attackType === 'heal' ||
            s.attackType === 'utility'
              ? s.attackType
              : 'utility',
          summary: str(s.summary, ''),
        }))
    : base.knownSpells;

  const cleanFeatures: CharacterFeatureAction[] = Array.isArray(p.featureActions)
    ? p.featureActions
        .filter((f): f is CharacterFeatureAction => Boolean(f && typeof f === 'object'))
        .map((f, idx) => ({
          ...f,
          id: str(f.id, `feat-act-${idx + 1}`) || `feat-act-${idx + 1}`,
          name: str(f.name, `特性 ${idx + 1}`).trim() || `特性 ${idx + 1}`,
          actionCost:
            f.actionCost === 'bonus' || f.actionCost === 'reaction' || f.actionCost === 'free'
              ? f.actionCost
              : 'action',
          summary: str(f.summary, ''),
        }))
    : base.featureActions;

  const cleanInventory: InventoryItem[] = Array.isArray(p.inventory)
    ? p.inventory
        .filter((i): i is InventoryItem => Boolean(i && typeof i === 'object'))
        .map((i, idx) => ({
          ...i,
          id: str(i.id, `inv-${idx + 1}`) || `inv-${idx + 1}`,
          name: str(i.name, `物品 ${idx + 1}`).trim() || `物品 ${idx + 1}`,
          kind: validItemKinds.includes(i.kind) ? i.kind : 'gear',
          quantity: Math.max(0, Math.floor(num(i.quantity, 1))),
          weightLb: Math.max(0, num(i.weightLb, 0)),
          equipped: Boolean(i.equipped),
          attuned: Boolean(i.attuned),
          summary: str(i.summary, ''),
        }))
    : base.inventory || [];

  const cleanBuffs: CustomBuff[] = Array.isArray(p.customBuffs)
    ? p.customBuffs
        .filter((b): b is CustomBuff => Boolean(b && typeof b === 'object'))
        .map((b, idx) => ({
          ...b,
          id: str(b.id, `buff-${idx + 1}`) || `buff-${idx + 1}`,
          name: str(b.name, `状态效果 ${idx + 1}`).trim() || `状态效果 ${idx + 1}`,
          polarity: b.polarity === 'debuff' ? 'debuff' : 'buff',
          durationMode:
            b.durationMode === 'rounds' ||
            b.durationMode === 'concentration' ||
            b.durationMode === 'permanent'
              ? b.durationMode
              : 'permanent',
        }))
    : [];

  return {
    ...base,
    ...p,
    schemaVersion: CHARACTER_SCHEMA_VERSION,
    id: str(p.id, base.id),
    name: str(p.name, base.name).trim() || base.name,
    race: str(p.race, base.race),
    className: str(p.className, base.className),
    level: Math.max(1, Math.min(20, Math.floor(num(p.level, base.level)))),
    background: str(p.background, base.background),
    alignment: str(p.alignment, base.alignment),
    hitDie: validHitDie,
    hitDice: {
      current: Math.max(0, Math.floor(num(rawHd.current, base.hitDice.current))),
      max: Math.max(1, Math.floor(num(rawHd.max, Math.max(1, num(p.level, base.level))))),
    },
    hp: {
      current: Math.max(0, Math.floor(num(rawHp.current, base.hp.current))),
      max: Math.max(1, Math.floor(num(rawHp.max, base.hp.max))),
      temp: Math.max(0, Math.floor(num(rawHp.temp, 0))),
    },
    ac: Math.max(1, Math.floor(num(p.ac, base.ac))),
    speed: Math.max(0, Math.floor(num(p.speed, base.speed))),
    abilities: {
      str: Math.max(1, Math.min(30, Math.floor(num(rawAb.str, 10)))),
      dex: Math.max(1, Math.min(30, Math.floor(num(rawAb.dex, 10)))),
      con: Math.max(1, Math.min(30, Math.floor(num(rawAb.con, 10)))),
      int: Math.max(1, Math.min(30, Math.floor(num(rawAb.int, 10)))),
      wis: Math.max(1, Math.min(30, Math.floor(num(rawAb.wis, 10)))),
      cha: Math.max(1, Math.min(30, Math.floor(num(rawAb.cha, 10)))),
    },
    savingThrows: { ...base.savingThrows, ...(p.savingThrows && typeof p.savingThrows === 'object' ? p.savingThrows : {}) },
    skills: { ...base.skills, ...(p.skills && typeof p.skills === 'object' ? p.skills : {}) },
    spellSlots: mergedSlots,
    pactSlots: {
      level: Math.max(1, Math.min(5, Math.floor(num(rawPact.level, 1)))),
      max: Math.max(0, Math.floor(num(rawPact.max, 0))),
      used: Math.max(0, Math.floor(num(rawPact.used, 0))),
    },
    resources: cleanResources,
    attacks: cleanAttacks,
    knownSpells: cleanSpells,
    featureActions: cleanFeatures,
    inventory: cleanInventory,
    customBuffs: cleanBuffs,
    currency: {
      cp: Math.max(0, Math.floor(num(rawCur.cp, 0))),
      sp: Math.max(0, Math.floor(num(rawCur.sp, 0))),
      ep: Math.max(0, Math.floor(num(rawCur.ep, 0))),
      gp: Math.max(0, Math.floor(num(rawCur.gp, 0))),
      pp: Math.max(0, Math.floor(num(rawCur.pp, 0))),
    },
    deathSaves: {
      successes: Math.max(0, Math.min(3, Math.floor(num(rawDs.successes, 0)))),
      failures: Math.max(0, Math.min(3, Math.floor(num(rawDs.failures, 0)))),
      stable: Boolean(rawDs.stable),
    },
    conditions: Array.isArray(p.conditions) ? p.conditions.filter((c): c is string => typeof c === 'string') : [],
    exhaustion: Math.max(0, Math.min(6, Math.floor(num(p.exhaustion, 0)))),
    concentrating: Boolean(p.concentrating),
    concentrationSpell: str(p.concentrationSpell, ''),
    inspiration: Boolean(p.inspiration),
    proficienciesText: str(p.proficienciesText, base.proficienciesText),
    equipment: str(p.equipment, base.equipment),
    featuresAndNotes: str(p.featuresAndNotes, base.featuresAndNotes),
    updatedAt: Date.now(),
  };
}

/**
 * Unified ModulePackage sanitizer & schema migrator (used across DM JSON import, LocalStorage draft load,
 * server RoomSnapshot import, and disk room restoration). Prevents crashes from malformed nested fields.
 */
export function sanitizeModulePackage5e(raw: unknown): ModulePackage {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的模组 JSON 对象');
  }
  const obj = raw as Partial<ModulePackage>;
  if (!Array.isArray(obj.scenes)) {
    throw new Error('JSON 缺少 scenes 数组，不符合标准模组协议');
  }
  const asStr = (v: unknown, def = '') =>
    typeof v === 'string' ? v : v != null ? String(v) : def;
  const asNum = (v: unknown, def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : def;

  return {
    schemaVersion: MODULE_SCHEMA_VERSION,
    meta: {
      title: asStr(obj.meta?.title, '未命名模组').trim() || '未命名模组',
      summary: asStr(obj.meta?.summary),
      levelRange: asStr(obj.meta?.levelRange, '1-3 级') || '1-3 级',
      dmNotes: asStr(obj.meta?.dmNotes),
    },
    scenes: obj.scenes
      .filter((s): s is NonNullable<typeof s> => Boolean(s && typeof s === 'object'))
      .map((s, idx) => ({
        id: asStr(s.id, `scene-${idx + 1}`).trim() || `scene-${idx + 1}`,
        chapter: asStr(s.chapter, '章节') || '章节',
        title: asStr(s.title, `场景 ${idx + 1}`).trim() || `场景 ${idx + 1}`,
        status:
          s.status === 'active' || s.status === 'completed' || s.status === 'unvisited'
            ? s.status
            : idx === 0
              ? 'active'
              : 'unvisited',
        readAloud: asStr(s.readAloud),
        dmSecrets: asStr(s.dmSecrets),
        linkedMapId: typeof s.linkedMapId === 'string' && s.linkedMapId.trim() ? s.linkedMapId : undefined,
        linkedEntityIds: Array.isArray(s.linkedEntityIds)
          ? s.linkedEntityIds.filter((x): x is string => typeof x === 'string')
          : [],
        handouts: Array.isArray(s.handouts)
          ? s.handouts
              .filter((h) => Boolean(h && typeof h === 'object'))
              .map((h, hIdx) => ({
                title: asStr(h.title, `线索 ${hIdx + 1}`).trim() || `线索 ${hIdx + 1}`,
                content: asStr(h.content),
                ...(typeof h.imageUrl === 'string' && h.imageUrl ? { imageUrl: h.imageUrl } : {}),
              }))
          : [],
        branches: Array.isArray(s.branches)
          ? s.branches
              .filter((b) => Boolean(b && typeof b === 'object' && typeof b.targetSceneId === 'string'))
              .map((b, bIdx) => ({
                label: asStr(b.label, `分支 ${bIdx + 1}`).trim() || `分支 ${bIdx + 1}`,
                targetSceneId: asStr(b.targetSceneId),
              }))
          : [],
      })),
    maps: Array.isArray(obj.maps)
      ? obj.maps
          .filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'))
          .map((m, idx) => ({
            id: asStr(m.id, `map-${idx + 1}`).trim() || `map-${idx + 1}`,
            name: asStr(m.name, `地图 ${idx + 1}`).trim() || `地图 ${idx + 1}`,
            imageUrl: asStr(m.imageUrl),
            gridSize: Math.max(16, Math.min(200, Math.round(asNum(m.gridSize, 64)))),
            presetTokens: Array.isArray(m.presetTokens)
              ? m.presetTokens
                  .filter((p) => Boolean(p && typeof p === 'object' && typeof p.entityId === 'string'))
                  .map((p) => ({
                    entityId: asStr(p.entityId),
                    ...(typeof p.label === 'string' ? { label: p.label } : {}),
                    x: Math.max(0, Math.round(asNum(p.x, 3))),
                    y: Math.max(0, Math.round(asNum(p.y, 3))),
                    sizeInCells:
                      p.sizeInCells !== undefined
                        ? Math.max(1, Math.min(4, Math.round(asNum(p.sizeInCells, 1))))
                        : undefined,
                    isHidden: p.isHidden !== undefined ? Boolean(p.isHidden) : undefined,
                  }))
              : [],
          }))
      : [],
    entities: Array.isArray(obj.entities)
      ? obj.entities
          .filter((e): e is NonNullable<typeof e> => Boolean(e && typeof e === 'object'))
          .map((e, idx) => {
            let safeStatBlock: MonsterStatBlock | undefined;
            if (e.statBlock && typeof e.statBlock === 'object') {
              const sb = e.statBlock as Partial<MonsterStatBlock>;
              const rawAb = (sb.abilities && typeof sb.abilities === 'object'
                ? sb.abilities
                : {}) as Partial<Record<AbilityKey, number>>;
              safeStatBlock = {
                ...sb,
                id: asStr(sb.id, asStr(e.id, `ent-${idx + 1}`)) || `ent-${idx + 1}`,
                name: asStr(sb.name, asStr(e.name, `实体 ${idx + 1}`)) || `实体 ${idx + 1}`,
                cr: asStr(sb.cr, '1/4') || '1/4',
                ac: Math.max(1, Math.round(asNum(sb.ac, asNum(e.ac, 12)))),
                hp: Math.max(1, Math.round(asNum(sb.hp, asNum(e.hp, 10)))),
                initBonus: Math.round(asNum(sb.initBonus, asNum(e.initBonus, 0))),
                sizeAndType: asStr(sb.sizeAndType, '中型生物'),
                speed: Math.max(0, Math.round(asNum(sb.speed, 30))),
                abilities: {
                  str: Math.max(1, Math.min(30, Math.round(asNum(rawAb.str, 10)))),
                  dex: Math.max(1, Math.min(30, Math.round(asNum(rawAb.dex, 10)))),
                  con: Math.max(1, Math.min(30, Math.round(asNum(rawAb.con, 10)))),
                  int: Math.max(1, Math.min(30, Math.round(asNum(rawAb.int, 10)))),
                  wis: Math.max(1, Math.min(30, Math.round(asNum(rawAb.wis, 10)))),
                  cha: Math.max(1, Math.min(30, Math.round(asNum(rawAb.cha, 10)))),
                },
                traits: Array.isArray(sb.traits)
                  ? sb.traits
                      .filter((t) => Boolean(t && typeof t === 'object'))
                      .map((t, tIdx) => ({
                        name: asStr(t.name, `特性 ${tIdx + 1}`).trim() || `特性 ${tIdx + 1}`,
                        description: asStr(t.description),
                      }))
                  : [],
                actions: Array.isArray(sb.actions)
                  ? sb.actions
                      .filter((a): a is MonsterAction => Boolean(a && typeof a === 'object'))
                      .map((a, aIdx) => ({
                        ...a,
                        id: asStr(a.id, `mact-${aIdx + 1}`) || `mact-${aIdx + 1}`,
                        name: asStr(a.name, `动作 ${aIdx + 1}`).trim() || `动作 ${aIdx + 1}`,
                        actionCost:
                          a.actionCost === 'bonus' ||
                          a.actionCost === 'reaction' ||
                          a.actionCost === 'free'
                            ? a.actionCost
                            : 'action',
                        description: asStr(a.description),
                      }))
                  : [],
              };
            }
            return {
              id: asStr(e.id, `ent-${idx + 1}`).trim() || `ent-${idx + 1}`,
              name: asStr(e.name, `实体 ${idx + 1}`).trim() || `实体 ${idx + 1}`,
              role: e.role === 'NPC' ? 'NPC' : 'Monster',
              hp: Math.max(1, Math.round(asNum(e.hp, 10))),
              ac: Math.max(1, Math.round(asNum(e.ac, 12))),
              initBonus: Math.round(asNum(e.initBonus, 0)),
              actions: asStr(e.actions),
              personality: asStr(e.personality),
              avatar: asStr(e.avatar),
              ...(safeStatBlock ? { statBlock: safeStatBlock } : {}),
            };
          })
      : [],
  };
}

// ============================================================================
// 13. Pure 5e Core Rule Calculators (Passive Perception, Spellcasting, Leveling,
//     Attunement, Death Saves, Spell Slot Spending, Short & Long Rest)
// ============================================================================

/**
 * PHB p.175 Passive Perception with Advantage (+5), Disadvantage (-5), and cancellation.
 */
export function calcPassivePerception5e(
  character: CharacterSheet,
  opts?: { advantage?: boolean; disadvantage?: boolean }
): number {
  const base = 10 + getCharacterSkillBonus5e(character, 'perception').bonus;
  const adv = Boolean(opts?.advantage);
  const dis = Boolean(opts?.disadvantage);
  if (adv && !dis) return base + 5;
  if (dis && !adv) return base - 5;
  return base;
}

/**
 * PHB p.205 Spellcasting Save DC & Spell Attack Bonus derived live from total level + ability.
 */
export function getSpellcastingStats5e(
  character: Pick<
    CharacterSheet,
    'level' | 'multiclassLevels' | 'proficiencyBonusOverride' | 'abilities' | 'spellcastingAbility'
  >
): {
  proficiencyBonus: number;
  spellMod: number | null;
  spellSaveDc: number | null;
  spellAttackBonus: number | null;
} {
  const totalLevel = getTotalCharacterLevel5e(character);
  const proficiencyBonus = character.proficiencyBonusOverride ?? calcProficiencyBonus(totalLevel);
  if (!character.spellcastingAbility) {
    return { proficiencyBonus, spellMod: null, spellSaveDc: null, spellAttackBonus: null };
  }
  const spellMod = calcAbilityMod(character.abilities[character.spellcastingAbility]);
  return {
    proficiencyBonus,
    spellMod,
    spellSaveDc: 8 + proficiencyBonus + spellMod,
    spellAttackBonus: proficiencyBonus + spellMod,
  };
}

/**
 * PHB Lv.1 starting maximum HP: full hit die + CON modifier (+ optional per-level bonus), minimum 1.
 */
export function calcLevel1MaxHp5e(
  hitDie: HitDieSize,
  conScore: number,
  bonusPerLevel = 0
): number {
  return Math.max(1, hitDie + calcAbilityMod(conScore) + bonusPerLevel);
}

/**
 * PHB + Errata level-up HP gain: (fixed hitDie/2+1 OR rolled die) + CON modifier (+ bonus), minimum 1.
 */
export function calcLevelUpHpGain5e(params: {
  hitDie: HitDieSize;
  conScore: number;
  mode: 'average' | 'roll';
  rolledDie?: number;
  bonusPerLevel?: number;
}): number {
  const baseDie =
    params.mode === 'average'
      ? calcHitDieAverage(params.hitDie)
      : Math.max(1, Math.min(params.hitDie, Math.floor(params.rolledDie ?? 1)));
  return Math.max(1, baseDie + calcAbilityMod(params.conScore) + (params.bonusPerLevel || 0));
}

/**
 * PHB p.177 Retroactive Max HP adjustment whenever Constitution modifier changes (both increase & decrease).
 */
export function applyConChangeRetroactiveHp5e(params: {
  currentMaxHp: number;
  currentHp: number;
  level: number;
  oldConScore: number;
  newConScore: number;
}): { maxHp: number; hp: number; delta: number } {
  const lvl = Math.max(1, Math.floor(params.level || 1));
  const delta = (calcAbilityMod(params.newConScore) - calcAbilityMod(params.oldConScore)) * lvl;
  const maxHp = Math.max(lvl, params.currentMaxHp + delta);
  const hp =
    delta > 0
      ? Math.min(maxHp, params.currentHp + delta)
      : Math.min(maxHp, Math.max(0, params.currentHp));
  return { maxHp, hp, delta };
}

/**
 * Validates Level-Up ASI (+2 / +1+1, default cap 20) vs Feat mutual exclusion.
 */
export function validateLevelUpAsiOrFeat5e(params: {
  mode: 'asi' | 'feat';
  currentAbilities: Record<AbilityKey, number>;
  asiPicks?: AbilityKey[];
  featId?: string;
  abilityCap?: number;
}): { ok: boolean; nextAbilities?: Record<AbilityKey, number>; error?: string } {
  const cap = params.abilityCap ?? 20;
  if (params.mode === 'feat') {
    if (params.asiPicks && params.asiPicks.length > 0) {
      return { ok: false, error: '专长与属性值提升（ASI）互斥，选择专长时不可同时应用 ASI 加点' };
    }
    const feat = SRD_FEATS.find((f) => f.id === params.featId);
    if (!feat) {
      return { ok: false, error: '请选择有效的 5e 专长' };
    }
    return { ok: true, nextAbilities: { ...params.currentAbilities } };
  }

  if (params.featId) {
    return { ok: false, error: '属性值提升（ASI）与专长互斥，不可同时选择专长' };
  }
  const picks = params.asiPicks || [];
  if (picks.length !== 2) {
    return { ok: false, error: 'ASI 必须分配 2 点属性提升（单项 +2 或两项各 +1）' };
  }
  const nextAbilities = { ...params.currentAbilities };
  for (const ab of picks) {
    if (nextAbilities[ab] >= cap) {
      return { ok: false, error: `属性 ${ab.toUpperCase()} 已达上限 ${cap}，无法继续通过普通 ASI 提升` };
    }
    nextAbilities[ab] += 1;
  }
  return { ok: true, nextAbilities };
}

/**
 * Validates class Fighting Style eligibility & deduplication against already-learned styles.
 */
export function validateFightingStyleChoice5e(
  character: Pick<CharacterSheet, 'className' | 'featuresAndNotes'>,
  styleId: string
): { ok: boolean; error?: string } {
  const classId = resolveClassIdByName(character.className);
  const allowed = CLASS_FIGHTING_STYLES[classId] || [];
  const style = FIGHTING_STYLES.find((s) => s.id === styleId);
  if (!style) return { ok: false, error: '未知的战斗风格' };
  if (allowed.length > 0 && !allowed.includes(styleId)) {
    return { ok: false, error: `职业【${character.className}】无法习得战斗风格【${style.name}】` };
  }
  const notes = character.featuresAndNotes || '';
  if (notes.includes(style.name) || notes.includes(style.id)) {
    return { ok: false, error: `角色已习得战斗风格【${style.name}】，不可重复选择` };
  }
  return { ok: true };
}

/**
 * Validates Feat selection (PHB p.165: prevents picking the same feat twice;
 * for Resilient, warns/blocks if chosen ability is already at cap or already proficient).
 */
export function validateFeatChoice5e(
  character: Pick<CharacterSheet, 'abilities' | 'savingThrows' | 'featuresAndNotes'>,
  featId: string,
  opts?: { resilientAbility?: AbilityKey; abilityCap?: number }
): { ok: boolean; alreadyLearned?: boolean; error?: string } {
  const feat = SRD_FEATS.find((f) => f.id === featId);
  if (!feat) return { ok: false, error: '未知的专长' };
  const notes = character.featuresAndNotes || '';
  const shortName = feat.name.split('（')[0];
  const learned =
    notes.includes(feat.name) ||
    notes.includes(`专长：${shortName}`) ||
    (feat.id === 'lucky' && /幸运（Lucky）|专长：幸运/.test(notes));
  if (learned) {
    return { ok: false, alreadyLearned: true, error: `角色已习得专长【${feat.name}】，不可重复选择` };
  }
  const cap = opts?.abilityCap ?? 20;
  if (feat.chooseSaveAbility && opts?.resilientAbility) {
    const ab = opts.resilientAbility;
    if ((character.abilities[ab] ?? 10) >= cap) {
      return { ok: false, error: `属性 ${ab.toUpperCase()} 已达上限 ${cap}，无法通过强韧专长继续提升` };
    }
    if ((character.savingThrows[ab] || 0) >= 1) {
      return { ok: false, error: `角色已拥有 ${ab.toUpperCase()} 豁免熟练，请选择其他未熟练属性` };
    }
  }
  return { ok: true };
}

/**
 * Validates Warlock Eldritch Invocation deduplication, minimum Warlock level, and Pact Boon prerequisite.
 */
export function validateEldritchInvocationChoice5e(
  character: Pick<CharacterSheet, 'className' | 'level' | 'multiclassLevels' | 'featuresAndNotes'>,
  invocationId: string,
  opts?: { warlockLevel?: number; pactBoon?: string }
): { ok: boolean; error?: string } {
  const inv = ELDRITCH_INVOCATIONS.find((x) => x.id === invocationId);
  if (!inv) return { ok: false, error: '未知的魔能祈唤' };

  const notes = character.featuresAndNotes || '';
  if (notes.includes(inv.name) || notes.includes(inv.id)) {
    return { ok: false, error: `已习得魔能祈唤【${inv.name}】，不可重复选择` };
  }

  let warlockLvl = opts?.warlockLevel;
  if (warlockLvl === undefined) {
    if (resolveClassIdByName(character.className) === 'warlock') {
      warlockLvl = getPrimaryClassLevel5e(character);
    } else {
      const mcWarlock = (character.multiclassLevels || []).find(
        (m) => resolveClassIdByName(m.className) === 'warlock'
      );
      warlockLvl = mcWarlock?.level ?? 0;
    }
  }

  if (inv.minLevel && warlockLvl < inv.minLevel) {
    return {
      ok: false,
      error: `魔能祈唤【${inv.name}】需要邪术师至少达到 ${inv.minLevel} 级（当前 ${warlockLvl} 级）`,
    };
  }

  if (inv.requiredPactBoon) {
    const inferredBoon =
      opts?.pactBoon ||
      (/契约之刃|Pact of the Blade|pact-blade/i.test(notes)
        ? 'pact-blade'
        : /契约之书|Pact of the Tome|pact-tome/i.test(notes)
          ? 'pact-tome'
          : /契约之链|Pact of the Chain|pact-chain/i.test(notes)
            ? 'pact-chain'
            : undefined);
    if (inferredBoon !== inv.requiredPactBoon) {
      return {
        ok: false,
        error: `魔能祈唤【${inv.name}】要求先拥有对应魔契恩赐（${inv.requiredPactBoon}）`,
      };
    }
  }

  return { ok: true };
}

/**
 * PHB p.138 Magic Item Attunement toggle validator:
 * - Maximum 3 attuned items at a time
 * - Cannot attune to more than one copy of the same-named magic item
 * - Automatically recomputes AC & speed when attuning or unattuning
 */
export function evaluateAttunementChange5e(
  character: CharacterSheet,
  itemId: string
): {
  ok: boolean;
  attuned?: boolean;
  attunedCount?: number;
  nextCharacter?: CharacterSheet;
  error?: string;
} {
  const inv = character.inventory || [];
  const target = inv.find((i) => i.id === itemId);
  if (!target || !target.requiresAttunement) {
    return { ok: false, error: '该物品无需同调或不存在' };
  }

  const nextAttuned = !target.attuned;
  const attunedItems = inv.filter((i) => i.attuned);
  if (nextAttuned) {
    if (attunedItems.length >= 3) {
      return { ok: false, error: '5e 规则：每名角色最多同时同调 3 件魔法物品！' };
    }
    const normTargetName = target.name.trim().toLowerCase();
    const sameNameExists = attunedItems.some(
      (i) => i.id !== target.id && i.name.trim().toLowerCase() === normTargetName
    );
    if (sameNameExists) {
      return {
        ok: false,
        error: `5e 规则（PHB p.138）：不可同时同调两件同名魔法物品【${target.name}】！`,
      };
    }
  }

  const prevDerived = computeEquipmentDerivedStats5e(character);
  const nextInv = inv.map((i) => (i.id === itemId ? { ...i, attuned: nextAttuned } : i));
  const nextChar: CharacterSheet = { ...character, inventory: nextInv };
  const nextDerived = computeEquipmentDerivedStats5e(nextChar);
  if (nextDerived.computedAc !== null) {
    nextChar.ac = nextDerived.computedAc;
  }
  const speedDelta = nextDerived.speedBonus - prevDerived.speedBonus;
  if (speedDelta !== 0) {
    nextChar.speed = Math.max(5, (character.speed || 30) + speedDelta);
  }

  return {
    ok: true,
    attuned: nextAttuned,
    attunedCount: nextDerived.attunedCount,
    nextCharacter: nextChar,
  };
}

/**
 * PHB p.197 Pure Death Saving Throw evaluator (10+ success, 3 successes -> stable,
 * Nat 1 -> +2 failures, Nat 20 -> regain 1 HP & reset counts).
 */
export function evaluateDeathSaveRoll5e(
  current: DeathSavesState,
  naturalRoll: number,
  opts?: { totalRoll?: number; threeSuccessHealHouseRule?: boolean }
): {
  deathSaves: DeathSavesState;
  hpRestored: number;
  outcome: 'none' | 'crit_wake' | 'success' | 'stable' | 'fail' | 'crit_fail' | 'dead';
  noRollNeeded?: boolean;
} {
  if (current.stable || current.failures >= 3) {
    return { deathSaves: { ...current }, hpRestored: 0, outcome: 'none', noRollNeeded: true };
  }

  if (naturalRoll === 20) {
    return {
      deathSaves: { successes: 0, failures: 0, stable: false },
      hpRestored: 1,
      outcome: 'crit_wake',
    };
  }

  if (naturalRoll === 1) {
    const nextFails = Math.min(3, current.failures + 2);
    return {
      deathSaves: { successes: current.successes, failures: nextFails, stable: false },
      hpRestored: 0,
      outcome: nextFails >= 3 ? 'dead' : 'crit_fail',
    };
  }

  const effectiveTotal = opts?.totalRoll ?? naturalRoll;
  if (effectiveTotal >= 10) {
    const nextSucc = Math.min(3, current.successes + 1);
    if (nextSucc >= 3 && opts?.threeSuccessHealHouseRule) {
      return {
        deathSaves: { successes: 0, failures: 0, stable: false },
        hpRestored: 1,
        outcome: 'crit_wake',
      };
    }
    return {
      deathSaves: {
        successes: nextSucc,
        failures: current.failures,
        stable: nextSucc >= 3,
      },
      hpRestored: 0,
      outcome: nextSucc >= 3 ? 'stable' : 'success',
    };
  }

  const nextFails = Math.min(3, current.failures + 1);
  return {
    deathSaves: { successes: current.successes, failures: nextFails, stable: false },
    hpRestored: 0,
    outcome: nextFails >= 3 ? 'dead' : 'fail',
  };
}

/**
 * Pure 5e Spell Slot Spending & Validation (handles Cantrips, Rituals, Pact Slots,
 * lower-level rejection, and exhausted slot detection with higher-slot hints).
 */
export function spendSpellSlot5e(
  character: CharacterSheet,
  params: {
    spellLevel: number;
    castLevel?: number;
    isRitual?: boolean;
    usePactSlot?: boolean;
  }
): {
  ok: boolean;
  slotConsumed: boolean;
  usedPactSlot?: boolean;
  nextCharacter?: CharacterSheet;
  availableHigherLevels?: SpellLevel[];
  error?: string;
} {
  const baseLevel = Math.max(0, Math.min(9, Math.floor(params.spellLevel)));
  if (baseLevel === 0) {
    return { ok: true, slotConsumed: false, nextCharacter: character };
  }

  if (params.isRitual) {
    const ritualCheck = isClassRitualCaster5e(character);
    if (!ritualCheck.allowed) {
      return { ok: false, slotConsumed: false, error: ritualCheck.reason || '当前职业无法进行仪式施法' };
    }
    return { ok: true, slotConsumed: false, nextCharacter: character };
  }

  const castLevel = (params.castLevel ?? baseLevel) as SpellLevel;
  if (castLevel < baseLevel) {
    return {
      ok: false,
      slotConsumed: false,
      error: `无法使用 ${castLevel} 环法术位施放基础为 ${baseLevel} 环的法术`,
    };
  }

  if (params.usePactSlot) {
    const pact = character.pactSlots;
    if (!pact || pact.max <= 0 || pact.used >= pact.max) {
      return { ok: false, slotConsumed: false, error: '契约法术位已耗尽！' };
    }
    if (pact.level < baseLevel) {
      return {
        ok: false,
        slotConsumed: false,
        error: `契约法术位环阶（${pact.level} 环）低于该法术基础环阶（${baseLevel} 环）`,
      };
    }
    return {
      ok: true,
      slotConsumed: true,
      usedPactSlot: true,
      nextCharacter: {
        ...character,
        pactSlots: { ...pact, used: pact.used + 1 },
      },
    };
  }

  const slot = character.spellSlots[castLevel];
  if (slot && slot.max > 0 && slot.used < slot.max) {
    return {
      ok: true,
      slotConsumed: true,
      usedPactSlot: false,
      nextCharacter: {
        ...character,
        spellSlots: {
          ...character.spellSlots,
          [castLevel]: { ...slot, used: slot.used + 1 },
        },
      },
    };
  }

  const availableHigherLevels = ([1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]).filter((lvl) => {
    if (lvl <= castLevel) return false;
    const s = character.spellSlots[lvl];
    return Boolean(s && s.max > 0 && s.used < s.max);
  });

  return {
    ok: false,
    slotConsumed: false,
    availableHigherLevels,
    error:
      availableHigherLevels.length > 0
        ? `${castLevel} 环法术位已耗尽（可使用更高环阶：${availableHigherLevels.join('/')} 环升环施法）`
        : `${castLevel} 环法术位已耗尽，且无可用高位法术位！`,
  };
}

/**
 * PHB p.186 Pure Short Rest resolver:
 * - Spends provided hit die rolls (each + CON mod, minimum 1 HP, optional Song of Rest bonus on 1st die)
 * - Caps HP at maxHp; waking from 0 HP clears Unconscious & resets death saves
 * - Resets short-rest resources & Warlock Pact Slots (leaving long-rest resources untouched)
 */
export function applyShortRest5e(
  character: CharacterSheet,
  opts?: { hitDiceRolls?: number[]; songOfRestBonus?: number }
): {
  nextCharacter: CharacterSheet;
  diceSpent: number;
  totalHealed: number;
} {
  const conMod = calcAbilityMod(character.abilities.con);
  const rolls = opts?.hitDiceRolls || [];
  let curHp = character.hp.current;
  let curHd = character.hitDice.current;
  let diceSpent = 0;
  let totalHealed = 0;

  for (let i = 0; i < rolls.length; i++) {
    if (curHd <= 0) break;
    const songExtra = i === 0 ? Math.max(0, opts?.songOfRestBonus || 0) : 0;
    const healAmt = Math.max(1, Math.floor(rolls[i]) + conMod + songExtra);
    const nextHp = Math.min(character.hp.max, curHp + healAmt);
    totalHealed += Math.max(0, nextHp - curHp);
    curHp = nextHp;
    curHd -= 1;
    diceSpent += 1;
  }

  const wokeUp = character.hp.current === 0 && curHp > 0;
  const nextCharacter: CharacterSheet = {
    ...character,
    hp: { ...character.hp, current: curHp },
    hitDice: { ...character.hitDice, current: curHd },
    pactSlots: { ...character.pactSlots, used: 0 },
    resources: character.resources.map((r) =>
      r.resetOn === 'short' ? { ...r, current: r.max } : r
    ),
    ...(wokeUp
      ? {
          conditions: (character.conditions || []).filter((c) => c !== '昏迷'),
          deathSaves: { successes: 0, failures: 0, stable: false },
        }
      : {}),
  };

  return { nextCharacter, diceSpent, totalHealed };
}

/**
 * PHB p.186 Pure Long Rest resolver:
 * - Restores HP to max, clears Temp HP, clears death saves & Unconscious
 * - Recovers Math.max(1, Math.floor(hitDice.max / 2)) hit dice
 * - Resets all spell slots, pact slots, Arcane Recovery, short & long rest resources
 * - Reduces Exhaustion by 1 level (minimum 0)
 */
export function applyLongRest5e(character: CharacterSheet): {
  nextCharacter: CharacterSheet;
  recoveredHitDice: number;
  nextExhaustion: number;
} {
  const recoverDice = Math.max(1, Math.floor(character.hitDice.max / 2));
  const nextHitDice = Math.min(character.hitDice.max, character.hitDice.current + recoverDice);
  const resetSlots = { ...character.spellSlots };
  for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9] as SpellLevel[]) {
    if (resetSlots[lvl]) {
      resetSlots[lvl] = { ...resetSlots[lvl], used: 0 };
    }
  }
  const nextExhaustion = Math.max(0, (character.exhaustion || 0) - 1);

  const nextCharacter: CharacterSheet = {
    ...character,
    hp: { current: character.hp.max, max: character.hp.max, temp: 0 },
    hitDice: { ...character.hitDice, current: nextHitDice },
    spellSlots: resetSlots,
    pactSlots: { ...character.pactSlots, used: 0 },
    resources: character.resources.map((r) => ({ ...r, current: r.max })),
    arcaneRecoveryUsed: false,
    deathSaves: { successes: 0, failures: 0, stable: false },
    relentlessEnduranceUsed: false,
    exhaustion: nextExhaustion,
    wildShapeForm: null,
    tempAcBonus: 0,
    concentrating: false,
    concentrationSpell: '',
    conditions: (character.conditions || []).filter(
      (c) => c !== '专注' && c !== '昏迷' && (nextExhaustion > 0 || c !== '力竭')
    ),
  };

  return {
    nextCharacter,
    recoveredHitDice: nextHitDice - character.hitDice.current,
    nextExhaustion,
  };
}
