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
/** An operator, an arrow, a call such as O(n), a spaced minus or times, or a negative number. */
const FORMULA_SIGN = /[=<>≤≥≠+^∈∪∩≈√∑←-⇿]|[\p{L}\d_][([]|\s[-−*/]\s|^[-−]\d/u;
/** What an operator needs on both of its sides; a formula has at least one of these. */
const OPERAND = /[\p{L}\d]/u;
/** Prose around a formula: spaces, an operator whose other side is a Hebrew word, punctuation. */
const LEADING_PROSE = /^(?:[\s,;:.?!=<>≤≥≠+*/^∈∪∩≈←-⇿]|[-−](?!\d))+/;
const TRAILING_PROSE = /[\s,;:.?!=<>≤≥≠+*/^∈∪∩≈←-⇿\-−]+$/;
/** A Hebrew prefix is joined to a formula with a hyphen, which is not a minus sign. */
const PREFIX_HYPHEN = /^-/;
const HEBREW_LETTER = /[א-ת]/;
const SEPARATOR = /[,;:.?!]/;
const SPACE = /\s/;
const OPENERS = "([{";
const CLOSERS = ")]}";
const QUOTE = '"';

/**
 * Split a run at punctuation that ends a clause, outside brackets: "2 + 3 = 5, 5 + 6 = 11" is two
 * formulas, "d(s, u)" is one.
 *
 * @param run Text without Hebrew.
 * @returns Its clauses, which join back to the run.
 */
function clausesOf(run: string): string[] {
  const clauses: string[] = [];
  let depth = 0;
  let from = 0;
  [...run].forEach((char, index, chars) => {
    if (OPENERS.includes(char)) depth += 1;
    else if (CLOSERS.includes(char)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && SEPARATOR.test(char) && SPACE.test(chars[index + 1] ?? "")) {
      clauses.push(chars.slice(from, index + 1).join(""));
      from = index + 1;
    }
  });
  return [...clauses, [...run].slice(from).join("")];
}

/**
 * How many brackets a text opens and never closes, and closes without opening.
 *
 * @param text The text.
 * @returns Both counts.
 */
function unmatched(text: string): { open: number; close: number } {
  let open = 0;
  let close = 0;
  for (const char of text) {
    if (OPENERS.includes(char)) open += 1;
    else if (CLOSERS.includes(char)) {
      if (open > 0) open -= 1;
      else close += 1;
    }
  }
  return { open, close };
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
    text = text.replace(LEADING_PROSE, "").replace(TRAILING_PROSE, "");
    const { open, close } = unmatched(text);
    if (open > 0 && OPENERS.includes(text[0])) text = text.slice(1);
    if (close > 0 && CLOSERS.includes(text.slice(-1))) text = text.slice(0, -1);
    if (text.split(QUOTE).length % 2 === 0) {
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
      if (OPERAND.test(formula) && FORMULA_SIGN.test(formula)) {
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
