import type { Combatant } from '../types/combat.js';
import type {
  AmbientLightLevel,
  BattleMapState,
  MapToken,
  MapTrap,
  MapWallSegment,
} from '../types/map.js';
import type {
  AmbientAudioPresetId,
  GameClockState,
  QuestEntry,
  SessionRecapStats,
} from '../types/room.js';
import type { LogEntry } from '../types/dice.js';
import { INCAPACITATING_CONDITIONS } from '../constants/dnd5e.js';
import {
  calcTokenDistanceFt,
  findTokenForCombatant,
  isTargetAllyOf,
  isTargetHostileTo,
  parseCreatureSenses5e,
  parseCrNumber5e,
} from './rules5e.js';

// ============================================================================
// 1. V26 Tier-3: 3D Elevation Distance & Falling Damage (PHB p.183)
// ============================================================================

/**
 * 5e grid 3D distance between two tokens (horizontal grid Chebyshev distance + vertical elevation).
 * Uses standard 5e 5ft grid rule: max(horizontalFt, verticalFt).
 */
export function calcTokenDistance3dFt(
  a: Pick<MapToken, 'x' | 'y' | 'sizeInCells' | 'elevationFt'>,
  b: Pick<MapToken, 'x' | 'y' | 'sizeInCells' | 'elevationFt'>,
  gridSize: number
): number {
  const horiz = calcTokenDistanceFt(a as MapToken, b as MapToken, gridSize);
  const vert = Math.abs((a.elevationFt || 0) - (b.elevationFt || 0));
  return Math.max(horiz, vert);
}

/**
 * Computes 5e Falling Damage (PHB p.183):
 * - 1d6 bludgeoning per 10 feet fallen, max 20d6 (200ft+).
 * - Feather Fall -> 0 damage & does not fall Prone.
 * - Monk Lv.4+ Slow Fall -> reduces damage by 5 * monkLevel; if reduced to 0, does not fall Prone.
 */
export function calcFallDamage5e(opts: {
  fallFt: number;
  hasFeatherFall?: boolean;
  monkSlowFallLevel?: number;
}): {
  diceCount: number;
  damageExpr: string;
  flatReduction: number;
  landsProneIfDamaged: boolean;
  note: string;
} {
  const ft = Math.max(0, Math.floor(opts.fallFt));
  if (opts.hasFeatherFall) {
    return {
      diceCount: 0,
      damageExpr: '0',
      flatReduction: 0,
      landsProneIfDamaged: false,
      note: '羽落术缓降安全着陆（0 伤害、不倒地）',
    };
  }
  const diceCount = Math.min(20, Math.floor(ft / 10));
  if (diceCount <= 0) {
    return {
      diceCount: 0,
      damageExpr: '0',
      flatReduction: 0,
      landsProneIfDamaged: false,
      note: `坠落 ${ft} 尺（不足 10 尺，无坠落伤害）`,
    };
  }
  const slowFallReduce =
    opts.monkSlowFallLevel && opts.monkSlowFallLevel >= 4 ? opts.monkSlowFallLevel * 5 : 0;
  return {
    diceCount,
    damageExpr: `${diceCount}d6`,
    flatReduction: slowFallReduce,
    landsProneIfDamaged: true,
    note:
      slowFallReduce > 0
        ? `坠落 ${ft} 尺（${diceCount}d6 钝击，武僧轻身坠减免 ${slowFallReduce} 点）`
        : `坠落 ${ft} 尺（${diceCount}d6 钝击，受伤则倒地）`,
  };
}

// ============================================================================
// 2. V26 Tier-3: Lighting, Darkvision & Sunlight Sensitivity (PHB p.183)
// ============================================================================

/**
 * Resolves the effective illumination level ('bright' | 'dim' | 'darkness') at a point (x, y)
 * combining map ambient light, active light sources (torches/Light/lanterns), and Darkness hazard zones.
 */
export function getEffectiveLightAtPoint5e(
  x: number,
  y: number,
  battleMap: BattleMapState | null | undefined
): AmbientLightLevel {
  if (!battleMap) return 'bright';
  const g = Math.max(16, battleMap.gridSize || 50);

  // Magical Darkness hazard zone overrides normal light at that point
  for (const hz of battleMap.hazardZones || []) {
    if (hz.kind === 'darkness' || hz.kind === 'hunger_of_hadar') {
      const distFt = (Math.hypot(x - hz.x, y - hz.y) / g) * 5;
      if (distFt <= hz.sizeFt) return 'darkness';
    }
  }

  let level: AmbientLightLevel = battleMap.lighting?.ambient || 'bright';
  if (level === 'bright') return 'bright';

  const rank = (l: AmbientLightLevel) => (l === 'bright' ? 2 : l === 'dim' ? 1 : 0);

  for (const src of battleMap.lighting?.sources || []) {
    let sx = src.x;
    let sy = src.y;
    if (src.attachedTokenId) {
      const tok = battleMap.tokens.find((t) => t.id === src.attachedTokenId);
      if (tok) {
        sx = tok.x;
        sy = tok.y;
      }
    }
    const distFt = (Math.hypot(x - sx, y - sy) / g) * 5;
    if (distFt <= src.brightRadiusFt) {
      return 'bright';
    }
    if (distFt <= src.brightRadiusFt + src.dimRadiusFt && rank('dim') > rank(level)) {
      level = 'dim';
    }
  }
  return level;
}

/**
 * Evaluates lighting & sensory combat modifiers between observer and target:
 * - Darkness without Darkvision/Blindsight/Truesight/Tremorsense within range -> cannot see target (Disadvantage to attack, Advantage for attacker who can see).
 * - Dim light without Darkvision -> Lightly Obscured (Disadvantage on sight-based Perception).
 * - Bright sunlight + observer has Sunlight Sensitivity (日光敏感, e.g. Drow / Kobold / Shadow) -> Attack & sight Perception Disadvantage!
 */
export function evaluateLightAndSight5e(opts: {
  observerToken?: MapToken | null;
  targetToken?: MapToken | null;
  battleMap?: BattleMapState | null;
  observerSensesText?: string;
  observerHasSunlightSensitivity?: boolean;
}): {
  targetLight: AmbientLightLevel;
  observerLight: AmbientLightLevel;
  effectivelyBlindedAgainstTarget: boolean;
  sunlightDisadvantage: boolean;
  perceptionDisadvantage: boolean;
  notes: string[];
} {
  const { observerToken, targetToken, battleMap, observerSensesText, observerHasSunlightSensitivity } =
    opts;
  const targetLight: AmbientLightLevel =
    targetToken && battleMap
      ? getEffectiveLightAtPoint5e(targetToken.x, targetToken.y, battleMap)
      : battleMap?.lighting?.ambient || 'bright';
  const observerLight: AmbientLightLevel =
    observerToken && battleMap
      ? getEffectiveLightAtPoint5e(observerToken.x, observerToken.y, battleMap)
      : battleMap?.lighting?.ambient || 'bright';

  const senses = parseCreatureSenses5e(observerSensesText);
  const distFt =
    observerToken && targetToken && battleMap
      ? calcTokenDistance3dFt(observerToken, targetToken, battleMap.gridSize)
      : 0;

  const notes: string[] = [];
  let effectivelyBlindedAgainstTarget = false;
  let perceptionDisadvantage = false;

  if (targetLight === 'darkness') {
    // Check whether target is inside a MAGICAL darkness zone (PHB p.230: regular Darkvision cannot pierce magical Darkness unless Devil's Sight!)
    const g = Math.max(16, battleMap?.gridSize || 64);
    const inMagicalDarkness = Boolean(
      targetToken &&
        (battleMap?.hazardZones || []).some(
          (hz) =>
            (hz.kind === 'darkness' || hz.kind === 'hunger_of_hadar') &&
            (Math.hypot(targetToken.x - hz.x, targetToken.y - hz.y) / g) * 5 <= hz.sizeFt
        )
    );
    const hasDevilsSight = /魔鬼视界|devil'?s sight/i.test(observerSensesText || '');
    const canSeeInDark =
      (senses.truesightFt > 0 && distFt <= senses.truesightFt) ||
      (senses.blindsightFt > 0 && distFt <= senses.blindsightFt) ||
      (senses.tremorsenseFt > 0 && distFt <= senses.tremorsenseFt && (targetToken?.elevationFt || 0) === 0) ||
      (inMagicalDarkness
        ? hasDevilsSight && distFt <= 120
        : senses.darkvisionFt > 0 && distFt <= senses.darkvisionFt);
    if (!canSeeInDark) {
      effectivelyBlindedAgainstTarget = true;
      perceptionDisadvantage = true;
      notes.push(
        inMagicalDarkness
          ? '目标处于魔法黑暗中（常规黑暗视觉无法穿透，须盲视/真视/魔鬼视界）→ 视同目盲'
          : senses.darkvisionFt > 0
            ? `目标处于黑暗中且超出黑暗视觉（${distFt}尺 > ${senses.darkvisionFt}尺）→ 视同目盲`
            : '目标处于完全黑暗中（无黑暗视觉）→ 视同目盲'
      );
    } else if (
      !inMagicalDarkness &&
      senses.truesightFt < distFt &&
      senses.blindsightFt < distFt &&
      senses.darkvisionFt >= distFt
    ) {
      // Darkvision treats darkness as dim light -> sight Perception disadvantage
      perceptionDisadvantage = true;
      notes.push('黑暗视觉在黑暗中视同微光（视觉察觉劣势）');
    }
  } else if (targetLight === 'dim') {
    const upgradesDim =
      (senses.darkvisionFt > 0 && distFt <= senses.darkvisionFt) ||
      (senses.truesightFt > 0 && distFt <= senses.truesightFt) ||
      (senses.blindsightFt > 0 && distFt <= senses.blindsightFt);
    if (!upgradesDim) {
      perceptionDisadvantage = true;
      notes.push('目标处于微光轻度遮蔽（视觉察觉劣势）');
    }
  }

  let sunlightDisadvantage = false;
  if (observerHasSunlightSensitivity && (observerLight === 'bright' || targetLight === 'bright')) {
    sunlightDisadvantage = true;
    perceptionDisadvantage = true;
    notes.push('日光敏感（明亮光照下攻击与视觉察觉劣势）');
  }

  return {
    targetLight,
    observerLight,
    effectivelyBlindedAgainstTarget,
    sunlightDisadvantage,
    perceptionDisadvantage,
    notes,
  };
}

// ============================================================================
// 3. V26 Tier-3: Optional Flanking Rule (DMG p.251)
// ============================================================================

/**
 * Checks DMG p.251 Optional Flanking Rule:
 * True when `attacker` and at least one conscious, non-incapacitated ally are both within 5ft melee
 * of `target` and stand on roughly opposite sides of `target` (angle >= 120 degrees).
 */
export function isTargetFlanked5e(opts: {
  attacker: Combatant;
  target: Combatant;
  combatants: Combatant[];
  battleMap: BattleMapState | null | undefined;
}): { flanked: boolean; allyName?: string } {
  const { attacker, target, combatants, battleMap } = opts;
  if (!battleMap || attacker.id === target.id) return { flanked: false };
  const aTok = findTokenForCombatant(attacker, battleMap.tokens);
  const tTok = findTokenForCombatant(target, battleMap.tokens);
  if (!aTok || !tTok) return { flanked: false };
  if (calcTokenDistance3dFt(aTok, tTok, battleMap.gridSize) > 5) return { flanked: false };
  if (!isTargetHostileTo(attacker, target)) return { flanked: false };

  const ax = aTok.x - tTok.x;
  const ay = aTok.y - tTok.y;
  const aLen = Math.hypot(ax, ay);
  if (aLen < 1) return { flanked: false };

  for (const ally of combatants) {
    if (ally.id === attacker.id || ally.id === target.id) continue;
    if (!isTargetAllyOf(attacker, ally)) continue;
    if ((ally.hp ?? 1) <= 0 || ally.banished) continue;
    if (ally.conditions.some((c) => INCAPACITATING_CONDITIONS.includes(c))) continue;

    const lTok = findTokenForCombatant(ally, battleMap.tokens);
    if (!lTok) continue;
    if (calcTokenDistance3dFt(lTok, tTok, battleMap.gridSize) > 5) continue;

    const lx = lTok.x - tTok.x;
    const ly = lTok.y - tTok.y;
    const lLen = Math.hypot(lx, ly);
    if (lLen < 1) continue;

    const dot = (ax * lx + ay * ly) / (aLen * lLen);
    // cos(120 deg) = -0.5; opposite sides on square grid yield dot <= -0.5
    if (dot <= -0.5) {
      return { flanked: true, allyName: ally.name };
    }
  }
  return { flanked: false };
}

// ============================================================================
// 4. V26 Tier-3: DMG Encounter Difficulty Calculator (DMG p.82)
// ============================================================================

export const DMG_XP_THRESHOLDS_BY_LEVEL: Record<
  number,
  { easy: number; medium: number; hard: number; deadly: number }
> = {
  1: { easy: 25, medium: 50, hard: 75, deadly: 100 },
  2: { easy: 50, medium: 100, hard: 150, deadly: 200 },
  3: { easy: 75, medium: 150, hard: 225, deadly: 400 },
  4: { easy: 125, medium: 250, hard: 375, deadly: 500 },
  5: { easy: 250, medium: 500, hard: 750, deadly: 1100 },
  6: { easy: 300, medium: 600, hard: 900, deadly: 1400 },
  7: { easy: 350, medium: 750, hard: 1100, deadly: 1700 },
  8: { easy: 450, medium: 900, hard: 1400, deadly: 2100 },
  9: { easy: 550, medium: 1100, hard: 1600, deadly: 2400 },
  10: { easy: 600, medium: 1200, hard: 1900, deadly: 2800 },
  11: { easy: 800, medium: 1600, hard: 2400, deadly: 3600 },
  12: { easy: 1000, medium: 2000, hard: 3000, deadly: 4500 },
  13: { easy: 1100, medium: 2200, hard: 3400, deadly: 5100 },
  14: { easy: 1250, medium: 2500, hard: 3800, deadly: 5700 },
  15: { easy: 1400, medium: 2800, hard: 4300, deadly: 6400 },
  16: { easy: 1600, medium: 3200, hard: 4800, deadly: 7200 },
  17: { easy: 2000, medium: 3900, hard: 5900, deadly: 8800 },
  18: { easy: 2100, medium: 4200, hard: 6300, deadly: 9500 },
  19: { easy: 2400, medium: 4900, hard: 7300, deadly: 10900 },
  20: { easy: 2800, medium: 5700, hard: 8500, deadly: 12700 },
};

const CR_XP_TABLE: Array<[number, number]> = [
  [0, 10],
  [0.125, 25],
  [0.25, 50],
  [0.5, 100],
  [1, 200],
  [2, 450],
  [3, 700],
  [4, 1100],
  [5, 1800],
  [6, 2300],
  [7, 2900],
  [8, 3900],
  [9, 5000],
  [10, 5900],
  [11, 7200],
  [12, 8400],
  [13, 10000],
  [14, 11500],
  [15, 13000],
  [16, 15000],
  [17, 18000],
  [18, 20000],
  [19, 22000],
  [20, 25000],
  [21, 33000],
  [22, 41000],
  [23, 50000],
  [24, 62000],
  [25, 75000],
  [26, 90000],
  [27, 105000],
  [28, 120000],
  [29, 135000],
  [30, 155000],
];

export function crToXp5e(cr: string | number | undefined): number {
  const num = typeof cr === 'number' ? cr : parseCrNumber5e(cr);
  if (num <= 0) return 10;
  let best = 10;
  for (const [k, xp] of CR_XP_TABLE) {
    if (Math.abs(k - num) < 0.01) return xp;
    if (k <= num) best = xp;
  }
  return best;
}

export function evaluateEncounterDifficulty5e(opts: {
  partyLevels: number[];
  monsterCrs: Array<string | number>;
}): {
  partyThresholds: { easy: number; medium: number; hard: number; deadly: number };
  monsterCount: number;
  rawXp: number;
  multiplier: number;
  adjustedXp: number;
  xpPerPlayer: number;
  difficulty: 'trivial' | 'easy' | 'medium' | 'hard' | 'deadly';
  difficultyLabel: string;
} {
  const levels = opts.partyLevels.length > 0 ? opts.partyLevels : [1];
  const partyThresholds = { easy: 0, medium: 0, hard: 0, deadly: 0 };
  for (const rawLvl of levels) {
    const lvl = Math.max(1, Math.min(20, Math.floor(rawLvl || 1)));
    const t = DMG_XP_THRESHOLDS_BY_LEVEL[lvl];
    partyThresholds.easy += t.easy;
    partyThresholds.medium += t.medium;
    partyThresholds.hard += t.hard;
    partyThresholds.deadly += t.deadly;
  }

  const monsterCount = opts.monsterCrs.length;
  const rawXp = opts.monsterCrs.reduce<number>((sum, cr) => sum + crToXp5e(cr), 0);

  // DMG p.82 Monster Count Multiplier (adjusted for small party <3 or large party >=6)
  const tiers = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  let idx =
    monsterCount <= 1
      ? 1
      : monsterCount === 2
        ? 2
        : monsterCount <= 6
          ? 3
          : monsterCount <= 10
            ? 4
            : monsterCount <= 14
              ? 5
              : 6;
  if (levels.length < 3) idx = Math.min(tiers.length - 1, idx + 1);
  else if (levels.length >= 6) idx = Math.max(0, idx - 1);

  const multiplier = monsterCount === 0 ? 1 : tiers[idx];
  const adjustedXp = Math.round(rawXp * multiplier);
  const xpPerPlayer = Math.floor(rawXp / levels.length);

  let difficulty: 'trivial' | 'easy' | 'medium' | 'hard' | 'deadly' = 'trivial';
  let difficultyLabel = '轻松';
  if (adjustedXp >= partyThresholds.deadly && adjustedXp > 0) {
    difficulty = 'deadly';
    difficultyLabel = '致命 (Deadly)';
  } else if (adjustedXp >= partyThresholds.hard && adjustedXp > 0) {
    difficulty = 'hard';
    difficultyLabel = '困难 (Hard)';
  } else if (adjustedXp >= partyThresholds.medium && adjustedXp > 0) {
    difficulty = 'medium';
    difficultyLabel = '中等 (Medium)';
  } else if (adjustedXp >= partyThresholds.easy && adjustedXp > 0) {
    difficulty = 'easy';
    difficultyLabel = '简单 (Easy)';
  }

  return {
    partyThresholds,
    monsterCount,
    rawXp,
    multiplier,
    adjustedXp,
    xpPerPlayer,
    difficulty,
    difficultyLabel,
  };
}

// ============================================================================
// 5. V26 Tier-3: Group Check Tally (PHB p.175) & Game Clock Helpers
// ============================================================================

export function evaluateGroupCheck5e(
  results: Array<{ passed: boolean }>,
  totalParticipants: number
): {
  passedCount: number;
  requiredPasses: number;
  completedCount: number;
  allSubmitted: boolean;
  groupPassed: boolean;
} {
  const total = Math.max(1, totalParticipants);
  const passedCount = results.filter((r) => r.passed).length;
  const requiredPasses = Math.ceil(total / 2);
  const completedCount = results.length;
  return {
    passedCount,
    requiredPasses,
    completedCount,
    allSubmitted: completedCount >= total,
    groupPassed: passedCount >= requiredPasses,
  };
}

export function formatGameClock5e(clock?: GameClockState): {
  day: number;
  hour: number;
  minute: number;
  formatted: string;
  timeOfDayLabel: string;
  longRestCooldownRemainingMin: number;
} {
  const total = Math.max(0, Math.floor(clock?.totalMinutes ?? 480)); // default Day 1 08:00
  const day = Math.floor(total / 1440) + 1;
  const minInDay = total % 1440;
  const hour = Math.floor(minInDay / 60);
  const minute = minInDay % 60;
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const timeOfDayLabel =
    hour >= 6 && hour < 12
      ? '清晨/上午'
      : hour >= 12 && hour < 18
        ? '午后'
        : hour >= 18 && hour < 21
          ? '黄昏'
          : '深夜';
  const longRestCooldownRemainingMin =
    clock?.lastLongRestMinute !== undefined
      ? Math.max(0, 1440 - (total - clock.lastLongRestMinute))
      : 0;
  return {
    day,
    hour,
    minute,
    formatted: `第 ${day} 天 ${hh}:${mm}`,
    timeOfDayLabel,
    longRestCooldownRemainingMin,
  };
}

// ============================================================================
// 6. V26 Tier-3: DM Screen Reference Tables & Ambient Audio Presets
// ============================================================================

export const AMBIENT_AUDIO_PRESETS: Array<{
  id: AmbientAudioPresetId;
  label: string;
  emoji: string;
  desc: string;
}> = [
  { id: 'none', label: '静音关闭', emoji: '🔇', desc: '关闭背景氛围音' },
  { id: 'tavern', label: '酒馆炉火', emoji: '🔥', desc: '温暖壁炉噼啪声与柔和低鸣' },
  { id: 'dungeon', label: '幽暗地城', emoji: '🕯️', desc: '深邃回响与水滴低频嗡鸣' },
  { id: 'rain', label: '荒野夜雨', emoji: '🌧️', desc: '沙沙雨声与远方微风' },
  { id: 'forest', label: '幽谷林风', emoji: '🌲', desc: '轻柔林间风声与自然白噪' },
  { id: 'battle', label: '史诗战鼓', emoji: '🥁', desc: '低沉紧张的战斗节奏脉冲' },
];

export const DM_SCREEN_REFERENCE_5E = {
  typicalDcs: [
    { label: '非常简单', dc: 5, example: '攀爬有绳结的岩壁、推开未锁木门' },
    { label: '简单', dc: 10, example: '听清隔壁低语、跨过浅溪' },
    { label: '中等', dc: 15, example: '撬开普通铜锁、辨识常见魔法符文' },
    { label: '困难', dc: 20, example: '翻越湿滑高墙、说服怀有戒心的卫队长' },
    { label: '非常困难', dc: 25, example: '破解大师级机关锁、在暴风雪中辨认踪迹' },
    { label: '几乎不可能', dc: 30, example: '徒手掰断精金铁栅、欺骗远古巨龙' },
  ],
  cover: [
    { level: '半掩体', bonus: '+2 AC 与敏捷豁免', example: '矮墙、家具、其他生物遮挡' },
    { level: '四分之三掩体', bonus: '+5 AC 与敏捷豁免', example: '箭垛、粗树干、吊闸' },
    { level: '全身掩体', bonus: '无法成为攻击或法术直接目标', example: '完全藏身于实心石墙后' },
  ],
  lighting: [
    { level: '明亮光照', rule: '正常视物；日光敏感生物攻击与视觉察觉劣势' },
    { level: '微光光照', rule: '轻度遮蔽：视觉察觉检定劣势（黑暗视觉视为明亮）' },
    { level: '完全黑暗', rule: '重度遮蔽：无特殊视觉者视同目盲（黑暗视觉视为微光）' },
  ],
  movementAndSurvival: [
    { topic: '助跑跳远', rule: '距离 = 力量值（尺）；原地跳远减半（需消耗移动力）' },
    { topic: '助跑跳高', rule: '高度 = 3 + 力量调整值（尺）；原地跳高减半' },
    { topic: '坠落伤害', rule: '每 10 尺 1d6 钝击（上限 20d6），受伤则倒地' },
    { topic: '屏息憋气', rule: '1 + 体质调整值 分钟（最少 30 秒）；窒息后可撑 体质调整值 轮（最少 1 轮）' },
    { topic: '旅行速度', rule: '快速 4 英里/时（被动察觉 -5）；普通 3 英里/时；慢速 2 英里/时（可隐匿）' },
    { topic: '光源时长', rule: '火把 20/40尺 (1小时)；提灯 30/60尺 (6小时)；光亮术 20/40尺 (1小时)' },
  ],
};

// ============================================================================
// 7. V27: Tactical Walls / Doors Line-of-Sight, Auto-Reveal Fog, Traps & Recap
// ============================================================================

function segmentsProperlyIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const cross = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.min(px, qx) - 1e-6 <= rx &&
    rx <= Math.max(px, qx) + 1e-6 &&
    Math.min(py, qy) - 1e-6 <= ry &&
    ry <= Math.max(py, qy) + 1e-6;
  if (Math.abs(d1) < 1e-6 && onSeg(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(d2) < 1e-6 && onSeg(cx, cy, dx, dy, bx, by)) return true;
  if (Math.abs(d3) < 1e-6 && onSeg(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(d4) < 1e-6 && onSeg(ax, ay, bx, by, dx, dy)) return true;
  return false;
}

/**
 * Returns the first closed wall/door segment intersecting the line from (x1,y1) to (x2,y2),
 * or null if line-of-sight / movement is unobstructed.
 */
export function findBlockingWall5e(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  walls: MapWallSegment[] | undefined
): MapWallSegment | null {
  if (!walls || walls.length === 0) return null;
  for (const w of walls) {
    if (w.kind !== 'wall' && w.isOpen) continue;
    if (segmentsProperlyIntersect(x1, y1, x2, y2, w.x1, w.y1, w.x2, w.y2)) {
      return w;
    }
  }
  return null;
}

/**
 * Computes Fog-of-War grid cells ("gx,gy") visible from a token within `visionRadiusFt`,
 * respecting closed walls and closed doors via 2D ray-wall intersection.
 */
export function computeAutoRevealFogCells5e(opts: {
  originX: number;
  originY: number;
  visionRadiusFt: number;
  gridSize: number;
  walls?: MapWallSegment[];
  worldWidth?: number;
  worldHeight?: number;
}): string[] {
  const g = Math.max(16, opts.gridSize || 64);
  const maxW = opts.worldWidth ?? 1600;
  const maxH = opts.worldHeight ?? 1040;
  const radiusCells = Math.max(1, Math.ceil(opts.visionRadiusFt / 5));
  const originGx = Math.floor(opts.originX / g);
  const originGy = Math.floor(opts.originY / g);
  const maxCols = Math.ceil(maxW / g);
  const maxRows = Math.ceil(maxH / g);

  const revealed: string[] = [];
  for (let gx = Math.max(0, originGx - radiusCells); gx <= Math.min(maxCols - 1, originGx + radiusCells); gx++) {
    for (let gy = Math.max(0, originGy - radiusCells); gy <= Math.min(maxRows - 1, originGy + radiusCells); gy++) {
      const cx = gx * g + g / 2;
      const cy = gy * g + g / 2;
      const distFt = (Math.hypot(cx - opts.originX, cy - opts.originY) / g) * 5;
      if (distFt > opts.visionRadiusFt + 2.5) continue;
      if (gx === originGx && gy === originGy) {
        revealed.push(`${gx},${gy}`);
        continue;
      }
      const blocked = findBlockingWall5e(opts.originX, opts.originY, cx, cy, opts.walls);
      if (!blocked) {
        revealed.push(`${gx},${gy}`);
      }
    }
  }
  return revealed;
}

/**
 * Finds armed traps touched along a token's movement segment from (prevX,prevY) to (x,y).
 */
export function findTriggeredTrapsOnPath5e(opts: {
  prevX: number;
  prevY: number;
  x: number;
  y: number;
  gridSize: number;
  traps?: MapTrap[];
}): MapTrap[] {
  const { prevX, prevY, x, y, traps } = opts;
  if (!traps || traps.length === 0) return [];
  const g = Math.max(16, opts.gridSize || 64);
  const hit: MapTrap[] = [];

  for (const trap of traps) {
    if (trap.disarmed) continue;
    if (trap.oneShot && trap.triggered) continue;
    const radPx = Math.max(0.45, trap.radiusCells || 0.7) * g;
    // Closest point on movement segment [prev -> curr] to trap center
    const dx = x - prevX;
    const dy = y - prevY;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0.001) {
      t = Math.max(0, Math.min(1, ((trap.x - prevX) * dx + (trap.y - prevY) * dy) / lenSq));
    }
    const nearX = prevX + t * dx;
    const nearY = prevY + t * dy;
    const dist = Math.hypot(trap.x - nearX, trap.y - nearY);
    if (dist <= radPx) {
      hit.push(trap);
    }
  }
  return hit;
}

/**
 * Formats a clean Markdown session recap report with MVP leaderboards, quests, and key highlights.
 */
export function formatSessionRecapMarkdown5e(opts: {
  roomCode: string;
  moduleTitle?: string;
  stats?: SessionRecapStats;
  quests?: QuestEntry[];
  logs?: LogEntry[];
}): string {
  const dateStr = new Date().toLocaleString('zh-CN');
  const title = opts.moduleTitle ? `${opts.moduleTitle}（房间 ${opts.roomCode}）` : `秘境桌台跑团战报 · 房间 ${opts.roomCode}`;
  const actors = Object.values(opts.stats?.byActor || {});
  const byDmg = [...actors].sort((a, b) => b.damageDealt - a.damageDealt);
  const byHeal = [...actors].filter((a) => a.healingDone > 0).sort((a, b) => b.healingDone - a.healingDone);
  const byTank = [...actors].filter((a) => a.damageTaken > 0).sort((a, b) => b.damageTaken - a.damageTaken);

  const lines: string[] = [
    `# ${title}`,
    ``,
    `> 导出时间：${dateStr}`,
    ``,
    `## 一、本场 MVP 与战斗统计`,
    ``,
  ];

  if (actors.length === 0) {
    lines.push(`暂无战斗伤害或掷骰统计记录。`, ``);
  } else {
    lines.push(`| 角色/单位 | 阵营 | 总输出 | 总治疗 | 承伤 | 击杀 | 大成功 (NAT 20) | 大失败 (NAT 1) |`);
    lines.push(`| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`);
    for (const a of byDmg) {
      lines.push(
        `| ${a.name} | ${a.isPc ? '冒险者' : 'NPC/怪物'} | ${a.damageDealt} | ${a.healingDone} | ${a.damageTaken} | ${a.kills} | ${a.nat20s} | ${a.nat1s} |`
      );
    }
    lines.push(``);
    if (byDmg[0]?.damageDealt > 0) {
      lines.push(`- ⚔️ **最高输出 MVP**：${byDmg[0].name}（累计 ${byDmg[0].damageDealt} 点伤害）`);
    }
    if (byHeal[0]?.healingDone > 0) {
      lines.push(`- 💚 **最强治疗**：${byHeal[0].name}（累计恢复 ${byHeal[0].healingDone} HP）`);
    }
    if (byTank[0]?.damageTaken > 0) {
      lines.push(`- 🛡️ **铜墙铁壁**：${byTank[0].name}（累计承受 ${byTank[0].damageTaken} 点伤害）`);
    }
    lines.push(``);
  }

  if (opts.quests && opts.quests.length > 0) {
    lines.push(`## 二、冒险任务进度`, ``);
    for (const q of opts.quests) {
      const st = q.status === 'completed' ? '✅ 已完成' : q.status === 'failed' ? '❌ 已失败' : '🧭 进行中';
      lines.push(`- **${q.kind === 'main' ? '[主线]' : '[支线]'} ${q.title}**（${st}）${q.summary ? `：${q.summary}` : ''}`);
    }
    lines.push(``);
  }

  const highlights = opts.stats?.highlights || [];
  if (highlights.length > 0) {
    lines.push(`## 三、高光时刻`, ``);
    for (const h of highlights.slice(-40)) {
      lines.push(`- ${h.text}`);
    }
    lines.push(``);
  }

  const publicLogs = (opts.logs || []).filter((l) => l.visibility === 'public' && (l.kind === 'readAloud' || l.kind === 'handout' || l.kind === 'roll'));
  if (publicLogs.length > 0) {
    lines.push(`## 四、冒险日志精选（最近 ${Math.min(60, publicLogs.length)} 条）`, ``);
    for (const l of publicLogs.slice(-60)) {
      const tag = l.kind === 'readAloud' ? '📜 旁白' : l.kind === 'handout' ? '💌 线索' : '🎲 掷骰';
      const body = l.roll
        ? `${l.title || ''} → **${l.roll.total}** (\`${l.roll.expression}\`)`
        : (l.content || l.title || '').replace(/\n+/g, ' ');
      lines.push(`- [${tag}] **${l.senderName}**：${body}`);
    }
    lines.push(``);
  }

  return lines.join('\n');
}
