import type { AdvantageMode, DiceTermResult, RollResult } from '../types/dice.js';

export const DICE_MAX_EXPRESSION_LENGTH = 200;
export const DICE_MAX_TERMS = 20;
export const DICE_MAX_TOTAL_DICE = 100;
export const DICE_MAX_SIDES = 1000;
export const DICE_MAX_PAREN_DEPTH = 6;
export const DICE_MAX_REROLLS_PER_DIE = 10;

type DiceRngFn = (sides: number) => number;
let customDiceRng: DiceRngFn | null = null;

/**
 * Injects a custom RNG (e.g., Node.js `crypto.randomInt(1, sides + 1)` on the server,
 * or deterministic stub in tests). Pass `null` to restore default `Math.random()`.
 */
export function setDiceRng(fn: DiceRngFn | null): void {
  customDiceRng = fn;
}

export function rollSingleDie(sides: number): number {
  const s = Math.floor(sides);
  if (!Number.isFinite(s) || s < 1) return 1;
  if (customDiceRng) {
    const val = Math.floor(customDiceRng(s));
    if (Number.isFinite(val) && val >= 1 && val <= s) {
      return val;
    }
  }
  return Math.floor(Math.random() * s) + 1;
}

/**
 * Doubles all dice counts in an expression for 5e Critical Hit damage,
 * preserving modifiers like `r<=2`, `kh1`, and `[火焰]` tags.
 * E.g. "1d8[挥砍]+3" -> "2d8[挥砍]+3", "2d6r<=2 + 1d4[火焰] + 4" -> "4d6r<=2 + 2d4[火焰] + 4"
 */
export function doubleDamageDiceExpression(expr: string): string {
  return expr.replace(/(\d*)[dD](\d+)/g, (_match, countStr, sidesStr) => {
    const count = countStr ? parseInt(countStr, 10) : 1;
    return `${count * 2}d${sidesStr}`;
  });
}

type Token =
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'tag'; value: string }
  | { type: 'number'; value: number }
  | {
      type: 'dice';
      raw: string;
      count: number;
      sides: number;
      keepMode?: 'kh' | 'kl' | 'dh' | 'dl';
      keepCount?: number;
      rerollOnce?: boolean;
      rerollOp?: '<=' | '<' | '>=' | '>' | '=';
      rerollVal?: number;
    };

function tokenizeDiceExpression(rawExpression: string): Token[] {
  const trimmed = rawExpression.trim();
  if (!trimmed) {
    throw new Error('掷骰表达式不能为空');
  }
  if (trimmed.length > DICE_MAX_EXPRESSION_LENGTH) {
    throw new Error(`掷骰表达式过长（最多 ${DICE_MAX_EXPRESSION_LENGTH} 字符）`);
  }

  const tokens: Token[] = [];
  let i = 0;
  let termCount = 0;
  let totalDice = 0;
  let parenDepth = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      parenDepth += 1;
      if (parenDepth > DICE_MAX_PAREN_DEPTH) {
        throw new Error(`括号嵌套过深（最多 ${DICE_MAX_PAREN_DEPTH} 层）`);
      }
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth < 0) {
        throw new Error(`括号不匹配: "${rawExpression}"`);
      }
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === '[') {
      const closeIdx = trimmed.indexOf(']', i + 1);
      if (closeIdx === -1) {
        throw new Error(`伤害类型标签缺少右括号 "]": "${rawExpression}"`);
      }
      const tag = trimmed.slice(i + 1, closeIdx).trim();
      if (!tag || tag.length > 24 || tag.includes('[')) {
        throw new Error(`无效的伤害类型标签: "${trimmed.slice(i, closeIdx + 1)}"`);
      }
      tokens.push({ type: 'tag', value: tag });
      i = closeIdx + 1;
      continue;
    }

    const slice = trimmed.slice(i);

    // Dice atom: optional count, d/D, sides, plus optional keep/drop & reroll modifiers (in either order)
    const diceMatch = /^(\d*)[dD](\d+)((?:(?:kh|kl|dh|dl|k)\d*|ro?(?:<=|<|>=|>|=)?\d+)*)/i.exec(slice);
    if (diceMatch) {
      const [full, countStr, sidesStr, modsStr] = diceMatch;
      const count = countStr === '' ? 1 : parseInt(countStr, 10);
      const sides = parseInt(sidesStr, 10);

      if (
        !Number.isFinite(count) ||
        !Number.isFinite(sides) ||
        count < 1 ||
        count > DICE_MAX_TOTAL_DICE ||
        sides < 2 ||
        sides > DICE_MAX_SIDES
      ) {
        throw new Error(`无效的骰子项: ${full}`);
      }

      termCount += 1;
      totalDice += count;
      if (termCount > DICE_MAX_TERMS) {
        throw new Error(`掷骰项数过多（最多 ${DICE_MAX_TERMS} 项）`);
      }
      if (totalDice > DICE_MAX_TOTAL_DICE) {
        throw new Error(`单次掷骰总数不能超过 ${DICE_MAX_TOTAL_DICE} 颗骰子`);
      }

      let keepMode: 'kh' | 'kl' | 'dh' | 'dl' | undefined;
      let keepCount: number | undefined;
      let rerollOnce: boolean | undefined;
      let rerollOp: '<=' | '<' | '>=' | '>' | '=' | undefined;
      let rerollVal: number | undefined;

      if (modsStr) {
        const modRegex = /(kh|kl|dh|dl|k)(\d*)|(ro?)(<=|<|>=|>|=)?(\d+)/gi;
        let consumed = 0;
        let m: RegExpExecArray | null;
        while ((m = modRegex.exec(modsStr)) !== null) {
          consumed += m[0].length;
          if (m[1]) {
            const km = m[1].toLowerCase();
            keepMode = km === 'k' ? 'kh' : (km as 'kh' | 'kl' | 'dh' | 'dl');
            keepCount = m[2] ? parseInt(m[2], 10) : 1;
            if (!Number.isFinite(keepCount) || keepCount < 1) {
              throw new Error(`无效的取舍数量: ${m[0]}`);
            }
          } else if (m[3]) {
            rerollOnce = m[3].toLowerCase() === 'ro';
            rerollOp = (m[4] as '<=' | '<' | '>=' | '>' | '=' | undefined) || '=';
            rerollVal = parseInt(m[5], 10);
            if (!Number.isFinite(rerollVal) || rerollVal < 1 || rerollVal > sides) {
              throw new Error(`无效的重骰阈值: ${m[0]}`);
            }
          }
        }
        if (consumed !== modsStr.length) {
          throw new Error(`无法解析骰子修饰符: ${full}`);
        }
      }

      // Guard against infinite reroll condition that matches EVERY face of the die
      if (rerollVal !== undefined && rerollOp && !rerollOnce) {
        let matchesAll = true;
        for (let face = 1; face <= sides; face++) {
          if (!matchesCompare(face, rerollOp, rerollVal)) {
            matchesAll = false;
            break;
          }
        }
        if (matchesAll) {
          throw new Error(`重骰条件 "${full}" 会匹配所有骰面导致无限重骰`);
        }
      }

      tokens.push({
        type: 'dice',
        raw: full,
        count,
        sides,
        keepMode,
        keepCount,
        rerollOnce,
        rerollOp,
        rerollVal,
      });
      i += full.length;
      continue;
    }

    // Integer literal
    const numMatch = /^\d+/.exec(slice);
    if (numMatch) {
      const value = parseInt(numMatch[0], 10);
      if (!Number.isFinite(value) || value > 1_000_000) {
        throw new Error(`无效的修正值: ${numMatch[0]}`);
      }
      termCount += 1;
      if (termCount > DICE_MAX_TERMS) {
        throw new Error(`掷骰项数过多（最多 ${DICE_MAX_TERMS} 项）`);
      }
      tokens.push({ type: 'number', value });
      i += numMatch[0].length;
      continue;
    }

    throw new Error(`无法解析掷骰公式: "${rawExpression}"，示例：1d20+5、2d20kh1+3 或 1d8[挥砍]+1d6[火焰]+3`);
  }

  if (parenDepth !== 0) {
    throw new Error(`括号不匹配: "${rawExpression}"`);
  }
  if (tokens.length === 0) {
    throw new Error('掷骰表达式不能为空');
  }
  return tokens;
}

function matchesCompare(val: number, op: '<=' | '<' | '>=' | '>' | '=', target: number): boolean {
  switch (op) {
    case '<=':
      return val <= target;
    case '<':
      return val < target;
    case '>=':
      return val >= target;
    case '>':
      return val > target;
    default:
      return val === target;
  }
}

interface EvalContribution {
  value: number;
  damageType?: string;
  /** Per-type subtotals contributed inside this subtree */
  typedParts: Array<{ damageType?: string; amount: number }>;
  usedMulDiv: boolean;
}

/**
 * Parses and evaluates D&D 5e dice expressions safely (zero eval/Function):
 * - Basic & compound: "1d20+5", "2d6+1d4+3", "d20-1", "0"
 * - Parentheses & precedence: "(1d8+3)*2", "1d8+(1d4+2)"
 * - Keep/Drop: "2d20kh1+5", "2d20kl1", "4d6kh3", "4d6dl1"
 * - Reroll: "1d10r1", "2d6r<=2", "1d20ro1"
 * - Multi-damage tags: "1d8[挥砍] + 1d6[火焰] + 3"
 */
export function rollDiceExpression(
  rawExpression: string,
  advantage: AdvantageMode = 'normal'
): RollResult {
  const tokens = tokenizeDiceExpression(rawExpression);
  const terms: DiceTermResult[] = [];
  let pos = 0;
  let advApplied = false;
  let flatModifier = 0;
  let hasAnyMulDiv = false;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  const evalDiceToken = (
    tok: Extract<Token, { type: 'dice' }>,
    sign: 1 | -1,
    damageType?: string
  ): EvalContribution => {
    const applyAdv =
      !advApplied &&
      advantage !== 'normal' &&
      sign === 1 &&
      tok.count === 1 &&
      tok.sides === 20 &&
      !tok.keepMode;

    if (applyAdv) {
      advApplied = true;
      const r1 = rollSingleDie(20);
      const r2 = rollSingleDie(20);
      const keptVal = advantage === 'advantage' ? Math.max(r1, r2) : Math.min(r1, r2);
      const droppedVal = keptVal === r1 ? r2 : r1;
      terms.push({
        sides: 20,
        count: 1,
        rolls: [r1, r2],
        kept: [keptVal],
        dropped: [droppedVal],
        damageType,
        sign,
      });
      const signedVal = sign * keptVal;
      return {
        value: signedVal,
        damageType,
        typedParts: [{ damageType, amount: signedVal }],
        usedMulDiv: false,
      };
    }

    const finalRolls: number[] = [];
    const allRolls: number[] = [];
    const rerolled: number[] = [];

    for (let idx = 0; idx < tok.count; idx++) {
      let val = rollSingleDie(tok.sides);
      allRolls.push(val);
      if (tok.rerollVal !== undefined && tok.rerollOp) {
        let attempts = 0;
        const limit = tok.rerollOnce ? 1 : DICE_MAX_REROLLS_PER_DIE;
        while (attempts < limit && matchesCompare(val, tok.rerollOp, tok.rerollVal)) {
          rerolled.push(val);
          val = rollSingleDie(tok.sides);
          allRolls.push(val);
          attempts += 1;
        }
      }
      finalRolls.push(val);
    }

    let kept: number[];
    let dropped: number[];

    if (tok.keepMode && tok.keepCount !== undefined) {
      const indexed = finalRolls.map((v, i) => ({ v, i }));
      if (tok.keepMode === 'kh' || tok.keepMode === 'dl') {
        indexed.sort((a, b) => b.v - a.v || a.i - b.i);
      } else {
        indexed.sort((a, b) => a.v - b.v || a.i - b.i);
      }
      const keepN =
        tok.keepMode === 'kh' || tok.keepMode === 'kl'
          ? Math.min(finalRolls.length, tok.keepCount)
          : Math.max(0, finalRolls.length - tok.keepCount);
      const keptIdx = new Set(indexed.slice(0, keepN).map((x) => x.i));
      kept = finalRolls.filter((_v, i) => keptIdx.has(i));
      dropped = finalRolls.filter((_v, i) => !keptIdx.has(i));
    } else {
      kept = [...finalRolls];
      dropped = [];
    }

    // Also include rerolled values in dropped for display clarity while keeping rerolled separate
    const droppedAll = rerolled.length > 0 ? [...rerolled, ...dropped] : dropped;

    terms.push({
      sides: tok.sides,
      count: tok.count,
      rolls: allRolls,
      kept,
      dropped: droppedAll,
      ...(rerolled.length > 0 ? { rerolled } : {}),
      ...(damageType ? { damageType } : {}),
      sign,
    });

    const sum = kept.reduce((a, b) => a + b, 0);
    const signedVal = sign * sum;
    return {
      value: signedVal,
      damageType,
      typedParts: [{ damageType, amount: signedVal }],
      usedMulDiv: false,
    };
  };

  const parseExpr = (outerSign: 1 | -1): EvalContribution => {
    let left = parseTerm(outerSign);
    while (true) {
      const nxt = peek();
      if (nxt?.type === 'op' && (nxt.value === '+' || nxt.value === '-')) {
        consume();
        const opSign: 1 | -1 = nxt.value === '-' ? -1 : 1;
        const effectiveSign: 1 | -1 = outerSign * opSign === -1 ? -1 : 1;
        const right = parseTerm(effectiveSign);
        left = {
          value: left.value + right.value,
          damageType: left.damageType || right.damageType,
          typedParts: [...left.typedParts, ...right.typedParts],
          usedMulDiv: left.usedMulDiv || right.usedMulDiv,
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (outerSign: 1 | -1): EvalContribution => {
    let left = parseUnary(outerSign);
    while (true) {
      const nxt = peek();
      if (nxt?.type === 'op' && (nxt.value === '*' || nxt.value === '/')) {
        consume();
        hasAnyMulDiv = true;
        const right = parseUnary(1);
        if (nxt.value === '/' && right.value === 0) {
          throw new Error('掷骰表达式不能除以 0');
        }
        const combinedVal =
          nxt.value === '*' ? left.value * right.value : Math.floor(left.value / right.value);
        const dominantType = left.damageType || right.damageType;
        left = {
          value: combinedVal,
          damageType: dominantType,
          typedParts: [{ damageType: dominantType, amount: combinedVal }],
          usedMulDiv: true,
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (outerSign: 1 | -1): EvalContribution => {
    const nxt = peek();
    if (nxt?.type === 'op' && (nxt.value === '+' || nxt.value === '-')) {
      consume();
      const flipped: 1 | -1 = nxt.value === '-' ? (outerSign === 1 ? -1 : 1) : outerSign;
      return parseUnary(flipped);
    }
    return parsePrimary(outerSign);
  };

  const parsePrimary = (outerSign: 1 | -1): EvalContribution => {
    const nxt = peek();
    if (!nxt) {
      throw new Error(`掷骰公式不完整: "${rawExpression}"`);
    }

    if (nxt.type === 'lparen') {
      consume();
      const inner = parseExpr(outerSign);
      const closing = peek();
      if (!closing || closing.type !== 'rparen') {
        throw new Error(`括号不匹配: "${rawExpression}"`);
      }
      consume();
      let groupTag: string | undefined;
      if (peek()?.type === 'tag') {
        groupTag = (consume() as Extract<Token, { type: 'tag' }>).value;
      }
      if (groupTag) {
        return {
          value: inner.value,
          damageType: groupTag,
          typedParts: inner.typedParts.map((p) => ({
            damageType: p.damageType || groupTag,
            amount: p.amount,
          })),
          usedMulDiv: inner.usedMulDiv,
        };
      }
      return inner;
    }

    if (nxt.type === 'dice') {
      consume();
      let tag: string | undefined;
      if (peek()?.type === 'tag') {
        tag = (consume() as Extract<Token, { type: 'tag' }>).value;
      }
      return evalDiceToken(nxt, outerSign, tag);
    }

    if (nxt.type === 'number') {
      consume();
      let tag: string | undefined;
      if (peek()?.type === 'tag') {
        tag = (consume() as Extract<Token, { type: 'tag' }>).value;
      }
      const signedVal = outerSign * nxt.value;
      if (!hasAnyMulDiv) {
        flatModifier += signedVal;
      }
      return {
        value: signedVal,
        damageType: tag,
        typedParts: [{ damageType: tag, amount: signedVal }],
        usedMulDiv: false,
      };
    }

    throw new Error(`无法解析掷骰公式: "${rawExpression}"，示例：1d20+5 或 2d6+3`);
  };

  const evaluated = parseExpr(1);
  if (pos !== tokens.length) {
    throw new Error(`无法解析掷骰公式: "${rawExpression}"，示例：1d20+5 或 2d6+3`);
  }

  const total = evaluated.value;
  let diceTotal = 0;
  for (const t of terms) {
    diceTotal += t.sign * t.kept.reduce((a, b) => a + b, 0);
  }
  const modifier = hasAnyMulDiv ? total - diceTotal : flatModifier;

  // Build breakdownByType ONLY when at least one [damageType] tag is present
  const firstTag = evaluated.typedParts.find((p) => Boolean(p.damageType))?.damageType;
  let breakdownByType: Record<string, number> | undefined;
  if (firstTag) {
    breakdownByType = {};
    for (const part of evaluated.typedParts) {
      const key = part.damageType || firstTag;
      breakdownByType[key] = (breakdownByType[key] || 0) + part.amount;
    }
  }

  // Check Natural 20 / Natural 1 on a single kept d20 roll (works for 1d20, adv/dis, AND 2d20kh1 / 2d20kl1!)
  const primaryD20 = terms.find((t) => t.sides === 20 && t.kept.length === 1 && t.sign === 1);
  const isCritSuccess = primaryD20 ? primaryD20.kept[0] === 20 : false;
  const isCritFail = primaryD20 ? primaryD20.kept[0] === 1 : false;

  return {
    expression: rawExpression.trim(),
    advantage,
    terms,
    modifier,
    total,
    isCritSuccess,
    isCritFail,
    ...(breakdownByType ? { breakdownByType } : {}),
  };
}

/**
 * Safe non-throwing wrapper for server-side handlers so malformed inputs never crash the process.
 */
export function tryRollDiceExpression(
  rawExpression: string,
  advantage: AdvantageMode = 'normal'
): { ok: true; result: RollResult } | { ok: false; error: string } {
  try {
    return { ok: true, result: rollDiceExpression(rawExpression, advantage) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '掷骰公式解析失败',
    };
  }
}

/**
 * Extracts a leading dice expression (allowing spaces around +-* / operators and [type] tags)
 * from the remainder of a slash roll command, leaving trailing text as label.
 */
function splitExpressionAndLabel(rest: string): { expression: string; label: string } {
  const atomPattern =
    '(?:[+-]\\s*)*(?:\\([^)]*\\)|\\d*[dD]\\d+(?:(?:kh|kl|dh|dl|k)\\d*|ro?(?:<=|<|>=|>|=)?\\d+)*|\\d+)(?:\\s*\\[[^\\[\\]]{1,24}\\])?';
  // Allow nested parens cleanly by using an iterative scan when parens exist, or greedy operator chain
  let i = 0;
  const len = rest.length;
  let lastValidEnd = 0;
  let parenDepth = 0;
  let expectAtom = true;

  const atomRegex =
    /^(?:\d*[dD]\d+(?:(?:kh|kl|dh|dl|k)\d*|ro?(?:<=|<|>=|>|=)?\d+)*|\d+)/i;

  while (i < len) {
    while (i < len && /\s/.test(rest[i])) i += 1;
    if (i >= len) break;

    if (expectAtom) {
      if (rest[i] === '+' || rest[i] === '-') {
        i += 1;
        continue;
      }
      if (rest[i] === '(') {
        parenDepth += 1;
        i += 1;
        continue;
      }
      const m = atomRegex.exec(rest.slice(i));
      if (!m) break;
      i += m[0].length;
      // Optional [tag] immediately after atom
      if (rest[i] === '[') {
        const close = rest.indexOf(']', i + 1);
        if (close === -1) break;
        i = close + 1;
      }
      expectAtom = false;
      if (parenDepth === 0) lastValidEnd = i;
    } else {
      if (rest[i] === ')' && parenDepth > 0) {
        parenDepth -= 1;
        i += 1;
        if (rest[i] === '[') {
          const close = rest.indexOf(']', i + 1);
          if (close === -1) break;
          i = close + 1;
        }
        if (parenDepth === 0) lastValidEnd = i;
        continue;
      }
      if (rest[i] === '+' || rest[i] === '-' || rest[i] === '*' || rest[i] === '/') {
        i += 1;
        expectAtom = true;
        continue;
      }
      break;
    }
  }

  void atomPattern;
  if (lastValidEnd > 0) {
    const expr = rest.slice(0, lastValidEnd).trim();
    const label = rest.slice(lastValidEnd).trim();
    // Make sure trailing junk immediately stuck to the expression (e.g. "1d-6" or "1d20abc") stays in expression so parser reports a clear error
    if (lastValidEnd < len && !/\s/.test(rest[lastValidEnd])) {
      const spaceIdx = rest.indexOf(' ');
      return {
        expression: spaceIdx === -1 ? rest : rest.slice(0, spaceIdx),
        label: spaceIdx === -1 ? '' : rest.slice(spaceIdx + 1).trim(),
      };
    }
    return { expression: expr, label };
  }

  const spaceIdx = rest.indexOf(' ');
  return {
    expression: spaceIdx === -1 ? rest : rest.slice(0, spaceIdx),
    label: spaceIdx === -1 ? '' : rest.slice(spaceIdx + 1).trim(),
  };
}

/**
 * Parses slash command like:
 * - "/r 2d6 + 3 挥砍伤害"
 * - "/gm 1d20 暗骰察觉" (DM-only secret)
 * - "/pr 1d20+4 秘密潜行" or "/w 1d20+4 秘密潜行" (Private: roller + DM only)
 */
export function parseSlashRollCommand(input: string): {
  isCommand: boolean;
  isSecret: boolean;
  isPrivate: boolean;
  expression: string;
  label: string;
  advantage: AdvantageMode;
} | null {
  const trimmed = input.trim();
  const cmdMatch = /^\/(r|roll|gm|gr|pr|w|whisper)\s+(.+)$/i.exec(trimmed);
  if (!cmdMatch) return null;

  const cmd = cmdMatch[1].toLowerCase();
  const isSecret = cmd === 'gm' || cmd === 'gr';
  const isPrivate = cmd === 'pr' || cmd === 'w' || cmd === 'whisper';
  let rest = cmdMatch[2].trim();

  // Optional adv/dis keyword at start
  let advantage: AdvantageMode = 'normal';
  if (/^(adv|优势)\s+/i.test(rest)) {
    advantage = 'advantage';
    rest = rest.replace(/^(adv|优势)\s+/i, '');
  } else if (/^(dis|劣势)\s+/i.test(rest)) {
    advantage = 'disadvantage';
    rest = rest.replace(/^(dis|劣势)\s+/i, '');
  }

  const { expression, label } = splitExpressionAndLabel(rest);

  return {
    isCommand: true,
    isSecret,
    isPrivate,
    expression,
    label,
    advantage,
  };
}

/**
 * Rolls 4d6 drop lowest six times for 5e character creation
 */
export function roll4d6DropLowestSet(): Array<{ rolls: number[]; dropped: number; total: number }> {
  return Array.from({ length: 6 }, () => {
    const rolls = [rollSingleDie(6), rollSingleDie(6), rollSingleDie(6), rollSingleDie(6)];
    const sorted = [...rolls].sort((a, b) => a - b);
    const dropped = sorted[0];
    const total = sorted[1] + sorted[2] + sorted[3];
    return { rolls, dropped, total };
  });
}
