/**
 * Text direction for user content in a Hebrew-first UI.
 */

const HEBREW = /[֐-׿]/;
const LATIN_OR_DIGIT = /[A-Za-z0-9]/;

/**
 * @param text The text to check.
 * @returns True when it holds a Hebrew letter, so it is shown right to left.
 */
export function hasHebrew(text: string): boolean {
  return HEBREW.test(text);
}

/**
 * Pick the direction to display a piece of user text in.
 *
 * Developer note: the browser's dir="auto" follows the first strong letter, so
 * "EASS שיעור 2: HTTP" would render left to right with its Hebrew words in the
 * wrong order. Here any Hebrew letter makes the text right to left; only text
 * with Latin letters or digits and no Hebrew at all (an English course name,
 * "-2", "3 - 5 = 2") is shown left to right: right to left moves its signs and
 * reverses its order.
 *
 * @param text The text to show.
 * @returns "rtl" or "ltr".
 */
export function dirOf(text: string | null | undefined): "rtl" | "ltr" {
  return text && !HEBREW.test(text) && LATIN_OR_DIGIT.test(text) ? "ltr" : "rtl";
}
