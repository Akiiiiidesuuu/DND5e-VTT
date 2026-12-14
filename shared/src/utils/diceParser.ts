import type { AdvantageMode, DiceTermResult, RollResult } from '../types/dice.js';

function rollSingleDie(sides: number): number {
  return Math.floor(Math.random() * sides) + 1;
}

/**
 * Doubles all dice counts in an expression for 5e Critical Hit damage.
 * E.g. "1d8+3" -> "2d8+3", "2d6 + 1d4 + 4" -> "4d6 + 2d4 + 4"
 */
export function doubleDamageDiceExpression(expr: string): string {
  return expr.replace(/(\d*)[dD](\d+)/g, (_match, countStr, sidesStr) => {
    const count = countStr ? parseInt(countStr, 10) : 1;
    return `${count * 2}d${sidesStr}`;
  });
}

/**
 * Parses and evaluates D&D 5e dice expressions such as:
 * "1d20+5", "2d6+3", "d20-1", "4d6+2d4-2", "1d100"
 */
export function rollDiceExpression(
  rawExpression: string,
  advantage: AdvantageMode = 'normal'
): RollResult {
  const cleaned = rawExpression.replace(/\s+/g, '').toLowerCase();
  if (!cleaned) {
    throw new Error('掷骰表达式不能为空');
  }

  // Tokenize into signed terms like +1d20, -2, +2d6
  const normalized = cleaned.startsWith('+') || cleaned.startsWith('-') ? cleaned : `+${cleaned}`;
  const tokenRegex = /([+-])(\d*d\d+|\d+)/g;
  const terms: DiceTermResult[] = [];
  let modifier = 0;
  let matchedLen = 0;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(normalized)) !== null) {
    matchedLen += match[0].length;
    const sign: 1 | -1 = match[1] === '-' ? -1 : 1;
    const body = match[2];

    if (body.includes('d')) {
      const [countStr, sidesStr] = body.split('d');
      const count = countStr === '' ? 1 : parseInt(countStr, 10);
      const sides = parseInt(sidesStr, 10);

      if (!Number.isFinite(count) || !Number.isFinite(sides) || count < 1 || count > 100 || sides < 2 || sides > 1000) {
        throw new Error(`无效的骰子项: ${body}`);
      }

      // Apply 5e Advantage/Disadvantage when rolling a single positive d20
      const applyAdv =
        advantage !== 'normal' &&
        sign === 1 &&
        count === 1 &&
        sides === 20 &&
        terms.every((t) => t.sides !== 20);

      if (applyAdv) {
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
          sign,
        });
      } else {
        const rolls: number[] = [];
        for (let i = 0; i < count; i++) {
          rolls.push(rollSingleDie(sides));
        }
        terms.push({
          sides,
          count,
          rolls,
          kept: [...rolls],
          dropped: [],
          sign,
        });
      }
    } else {
      const num = parseInt(body, 10);
      if (!Number.isFinite(num)) {
        throw new Error(`无效的修正值: ${body}`);
      }
      modifier += sign * num;
    }
  }

  if (matchedLen !== normalized.length || (terms.length === 0 && modifier === 0)) {
    throw new Error(`无法解析掷骰公式: "${rawExpression}"，示例：1d20+5 或 2d6+3`);
  }

  let total = modifier;
  for (const t of terms) {
    const sum = t.kept.reduce((a, b) => a + b, 0);
    total += t.sign * sum;
  }

  // Check Natural 20 / Natural 1 on a single d20 roll
  const primaryD20 = terms.find((t) => t.sides === 20 && t.count === 1 && t.sign === 1);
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
  };
}

/**
 * Parses slash command like "/r 2d6+3 挥砍伤害" or "/gm 1d20 暗骰察觉"
 */
export function parseSlashRollCommand(input: string): {
  isCommand: boolean;
  isSecret: boolean;
  expression: string;
  label: string;
  advantage: AdvantageMode;
} | null {
  const trimmed = input.trim();
  const cmdMatch = /^\/(r|roll|gm|gr)\s+(.+)$/i.exec(trimmed);
  if (!cmdMatch) return null;

  const cmd = cmdMatch[1].toLowerCase();
  const isSecret = cmd === 'gm' || cmd === 'gr';
  let rest = cmdMatch[2].trim();

  // Optional adv/dis keyword at start or end
  let advantage: AdvantageMode = 'normal';
  if (/^(adv|优势)\s+/i.test(rest)) {
    advantage = 'advantage';
    rest = rest.replace(/^(adv|优势)\s+/i, '');
  } else if (/^(dis|劣势)\s+/i.test(rest)) {
    advantage = 'disadvantage';
    rest = rest.replace(/^(dis|劣势)\s+/i, '');
  }

  // First whitespace-delimited token is dice expression, rest is label
  const spaceIdx = rest.indexOf(' ');
  const expression = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
  const label = spaceIdx === -1 ? '' : rest.slice(spaceIdx + 1).trim();

  return {
    isCommand: true,
    isSecret,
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
