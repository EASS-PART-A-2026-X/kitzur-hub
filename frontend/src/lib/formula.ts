/**
 * Find the formulas inside Hebrew text, so they can be shown left to right.
 *
 * Developer note: in right-to-left text the browser places signs, brackets and spaces by their
 * neighbours, so "|d(s, u) - d(s, v)| ≤ 1" is drawn in the wrong order and may break in the
 * middle. A run without Hebrew that holds an operator or a call is one formula.
 */

/** A stretch of text, and whether it is a formula. */
interface TextPiece {
  text: string;
  formula: boolean;
  /** Where the piece starts in the text. */
  start: number;
}

const NON_HEBREW_RUN = /[^֐-׿\n]+/g;
/** Comparisons, sums, set relations, products and arrows, as the body of a character class. */
const SIGNS = "=<>≤≥≠≡+^∈∉∪∩∧⊂-⊇≈×÷←-⇿";
/** Functions that are often written without brackets, as regex alternatives. */
const FUNCTION_NAMES = "log|ln|lg|exp|sin|cos|tan|min|max";
/**
 * An operator, a call such as O(n), a spaced times, or a negative number. A spaced minus counts
 * unless a word follows it: "2 - TCP handshake" is a title, "n - 1", "2 - f(x)" and "2 - log n" are
 * formulas.
 */
const FORMULA_SIGN = new RegExp(
  `[${SIGNS}√∑]|[\\p{L}\\d_][([]|\\s[*/]\\s|\\s[-−]\\s(?!(?!(?:${FUNCTION_NAMES})\\b)\\p{L}{2,}(?![\\p{L}\\d_([]))|^[-−]\\d`,
  "u",
);
/** What an operator needs on both of its sides; a formula has at least one of these. */
const OPERAND = /[\p{L}\d]/u;
/**
 * Prose around a formula: spaces, an operator whose other side is a Hebrew word, punctuation. A
 * minus joined to a number, a one-letter variable or a bracket is part of the formula.
 */
const LEADING_PROSE = new RegExp(
  `^(?:[\\s,;:.?!*/${SIGNS}]|[-−](?!\\d|\\p{L}(?!\\p{L})|\\())+`,
  "u",
);
const TRAILING_PROSE = new RegExp(`[\\s,;:.?!*/${SIGNS}\\-−]+$`);
const FACTORIAL = "!";
/** Text up to a "!" that an operator follows, so the sign is a factorial and not punctuation. */
const FACTORIAL_THEN_OPERATOR = new RegExp(`^[\\p{L}\\d)]!\\s+[*/${SIGNS}\\-−]`, "u");
/**
 * A closing "!" that is a factorial: of a lone letter, of a bracket group that is no call, or after
 * another factorial.
 */
const ENDS_IN_FACTORIAL = /(?<![\p{L}\d_])(?:\p{L}|\([^()]*\))!$|[\p{L}\d)]!.*[\p{L}\d)]!$/u;
/** A Hebrew prefix is joined to a formula with a hyphen, which is not a minus sign. */
const PREFIX_HYPHEN = /^-/;
const HEBREW_LETTER = /[א-ת]/;
const SEPARATOR = /[,;:.?!]/;
const SPACE = /\s/;
const OPENERS = "([{";
const CLOSERS = ")]}";
const QUOTE = '"';
/** Splitting at n quote marks gives n + 1 pieces, so an even count means one mark has no pair. */
const EVEN_DIVISOR = 2;

/**
 * Find the brackets a text opens and never closes, or closes without opening.
 *
 * @param chars The text's characters.
 * @returns Their positions.
 */
function unmatchedBrackets(chars: string[]): Set<number> {
  const open: number[] = [];
  const unmatched = new Set<number>();
  chars.forEach((char, index) => {
    if (OPENERS.includes(char)) open.push(index);
    else if (CLOSERS.includes(char) && open.pop() === undefined) unmatched.add(index);
  });
  for (const index of open) unmatched.add(index);
  return unmatched;
}

/**
 * Split a run at punctuation that ends a clause, outside brackets: "2 + 3 = 5, 5 + 6 = 11" is two
 * formulas, "d(s, u)" is one.
 *
 * Developer note: a bracket whose other half is past a Hebrew word belongs to the sentence, so it
 * ends a clause too. The opener of a call stays with its name ("O("), which marks the clause as
 * half a formula.
 *
 * @param run Text without Hebrew.
 * @returns Its clauses, which join back to the run.
 */
function clausesOf(run: string): string[] {
  const chars = [...run];
  const unmatched = unmatchedBrackets(chars);
  const clauses: string[] = [];
  let depth = 0;
  let from = 0;
  /** End the clause before a position. @param end The position. */
  const endClause = (end: number) => {
    clauses.push(chars.slice(from, end).join(""));
    from = end;
  };
  chars.forEach((char, index) => {
    const before = chars[index - 1] ?? "";
    if (unmatched.has(index)) {
      if (CLOSERS.includes(char)) endClause(index + 1);
      else if (!OPERAND.test(before)) endClause(index);
    } else if (OPENERS.includes(char)) depth += 1;
    else if (CLOSERS.includes(char)) depth -= 1;
    else if (depth === 0 && SEPARATOR.test(char) && SPACE.test(chars[index + 1] ?? "")) {
      const factorial =
        char === FACTORIAL && FACTORIAL_THEN_OPERATOR.test(before + chars.slice(index).join(""));
      if (!factorial) endClause(index + 1);
    }
  });
  endClause(chars.length);
  return clauses;
}

/**
 * Trim closing prose, keeping a factorial sign.
 *
 * @param text The end of a clause.
 * @returns The trimmed text.
 */
function trimEnd(text: string): string {
  const trimmed = text.replace(TRAILING_PROSE, "");
  const factorial = trimmed + FACTORIAL;
  return text.startsWith(factorial) && ENDS_IN_FACTORIAL.test(factorial) ? factorial : trimmed;
}

/**
 * Trim the prose around a formula, with a bracket or quote mark that belongs to the sentence.
 *
 * @param clause A clause without Hebrew.
 * @returns The trimmed clause.
 */
function trimProse(clause: string): string {
  let text = clause;
  for (;;) {
    const before = text;
    text = trimEnd(text.replace(LEADING_PROSE, ""));
    const unmatched = unmatchedBrackets([...text]);
    if (CLOSERS.includes(text.slice(-1)) && unmatched.has([...text].length - 1)) {
      text = text.slice(0, -1);
    }
    if (unmatched.has(0)) text = text.slice(1);
    if (text.split(QUOTE).length % EVEN_DIVISOR === 0) {
      if (text.startsWith(QUOTE)) text = text.slice(1);
      else if (text.endsWith(QUOTE)) text = text.slice(0, -1);
    }
    if (text === before) return text;
  }
}

/**
 * Split text into prose and formulas.
 *
 * @param text Text that may mix Hebrew and formulas.
 * @returns The pieces in order; they join back to the text.
 */
export function splitFormulas(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let done = 0;
  for (const match of text.matchAll(NON_HEBREW_RUN)) {
    let at = match.index;
    for (const clause of clausesOf(match[0])) {
      const joined = HEBREW_LETTER.test(text[at - 1] ?? "");
      const formula = trimProse(joined ? clause.replace(PREFIX_HYPHEN, " ") : clause);
      const whole = unmatchedBrackets([...formula]).size === 0;
      if (whole && OPERAND.test(formula) && FORMULA_SIGN.test(formula)) {
        const start = at + clause.indexOf(formula, joined && clause.startsWith("-") ? 1 : 0);
        if (start > done) {
          pieces.push({ text: text.slice(done, start), formula: false, start: done });
        }
        pieces.push({ text: formula, formula: true, start });
        done = start + formula.length;
      }
      at += clause.length;
    }
  }
  if (done < text.length) pieces.push({ text: text.slice(done), formula: false, start: done });
  return pieces;
}
