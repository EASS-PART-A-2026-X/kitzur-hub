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
    ["מתקיים n! = n * (n-1)! לכל n", ["n! = n * (n-1)!"]],
    ["כלומר n! = n * (n-1)!.", ["n! = n * (n-1)!"]],
    ["לכן 5! = 5 * 4! בדיוק", ["5! = 5 * 4!"]],
    ["(התשובה היא 2 * n!)", ["2 * n!"]],
    ["וזה יוצא 2 + 3 = 5! כל הכבוד", ["2 + 3 = 5"]],
    ["זמן הריצה הוא O(n)!", ["O(n)"]],
    ["מטריצה בגודל 3 × 4 בלבד", ["3 × 4"]],
    ["המסלול 3 → 5 → 7 קצר", ["3 → 5 → 7"]],
    ["לכן A ⊆ B תמיד", ["A ⊆ B"]],
    ["הביטוי -x + 1 שלילי", ["-x + 1"]],
    ["הביטוי -(a + b) שלילי", ["-(a + b)"]],
    ["לכן p ∧ q נכון", ["p ∧ q"]],
    ["לכן x ∉ S תמיד", ["x ∉ S"]],
    ["לכן a ≡ b תמיד", ["a ≡ b"]],
    ["נחשב 6 ÷ 2 כאן", ["6 ÷ 2"]],
    ["לכן rank - 1 צמתים", ["rank - 1"]],
    ["נשארו n - 1 צמתים", ["n - 1"]],
    ["1) 2 + 3 = 5 ולכן", ["2 + 3 = 5"]],
    ["א) 2 + 3 = 5 ולכן", ["2 + 3 = 5"]],
    ["קיבלנו 2 + 3 = 5 (סכום)", ["2 + 3 = 5"]],
    ["זמן O(V + E) (BFS רגיל)", ["O(V + E)"]],
  ])("finds the formulas of %s", (text, expected) => {
    expect(formulas(text)).toEqual(expected);
  });

  it.each([
    ["נקבל 2 - log n תמיד", "2 - log n"],
    ["הערך 1 - max x הוא", "1 - max x"],
  ])("reads a function name after a minus as a formula: %s", (text, formula) => {
    expect(formulas(text)).toEqual([formula]);
  });

  it.each([
    "אלגוריתם BFS (Breadth First Search) סורק",
    "פריטים 1, 2 ו-3",
    "קובץ → שמירה",
    "הערך = הסכום",
    "ל-5 סטודנטים",
    "עמודים 8-10",
    "שלב 2 - TCP handshake",
    "שלב 2 - login flow",
    "O(מספר הקשתות)",
    "f(קלט) = 5",
    "d[מקור] = 0",
    "max(מספר א, מספר ב) + 1",
    "T(n) = O(מספר הקשתות)",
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
