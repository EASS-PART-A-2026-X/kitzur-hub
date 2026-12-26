/**
 * Finding the formulas inside Hebrew text.
 */
import { describe, expect, it } from "vitest";
import { splitFormulas } from "../src/lib/formula";

/** The formulas found in a text. @param text The text. */
const formulas = (text: string) =>
  splitFormulas(text)
    .filter((piece) => piece.formula)
    .map((piece) => piece.text);

describe("splitFormulas", () => {
  it.each([
    [
      "לכל קשת (u, v) מתקיים |d(s, u) - d(s, v)| ≤ 1, כאשר d(s, x) הוא מספר הקשתות",
      ["|d(s, u) - d(s, v)| ≤ 1", "d(s, x)"],
    ],
    ["ולכן זמן הריצה הוא O(nW)", ["O(nW)"]],
    ["(זמן הריצה הוא O(n))", ["O(n)"]],
    ["המיזוגים: 2 + 3 = 5, 5 + 6 = 11.", ["2 + 3 = 5", "5 + 6 = 11"]],
    ["נניח ש-d(s, u) ≤ d(s, v). מכאן", ["d(s, u) ≤ d(s, v)"]],
    ["ו-A-C היא הקלה (X >= 4 > 1), ולכן", ["(X >= 4 > 1)"]],
    ["התשובה היא -5 בלבד", ["-5"]],
    ["הסדרה 1 → 2 → 3 עולה", ["1 → 2 → 3"]],
    ["אם A ⇒ B → אז", ["A ⇒ B"]],
    ['מה עושה extra="forbid" במודל?', ['extra="forbid"']],
    ["מה קורה בבקשה GET /courses?limit=101?", ["GET /courses?limit=101"]],
  ])("finds the formulas of %s", (text, expected) => {
    expect(formulas(text)).toEqual(expected);
  });

  it.each([
    "אלגוריתם BFS (Breadth First Search) סורק",
    "פריטים 1, 2 ו-3",
    "קובץ → שמירה",
    "הערך = הסכום",
    "ל-5 סטודנטים",
    "עמודים 8-10",
    "",
  ])("leaves plain text alone: %s", (text) => {
    expect(formulas(text)).toEqual([]);
  });

  it("keeps a sign whose other side is Hebrew out of the formula", () => {
    expect(formulas("הערך = 5 + 2")).toEqual(["5 + 2"]);
  });

  it("joins back to the text", () => {
    const text = "אם X < 4:\nבחתך {A, B} הצלע A-C (X) קלה, ולכן 1 + 2 = 3.";
    expect(
      splitFormulas(text)
        .map((piece) => piece.text)
        .join(""),
    ).toBe(text);
  });
});
