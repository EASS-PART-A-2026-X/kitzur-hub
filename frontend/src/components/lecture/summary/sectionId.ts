/**
 * DOM ids of summary topic cards, shared by the cards and the topic map that scrolls to them.
 */

const SECTION_ID_PREFIX = "kh-sum-s";

/**
 * The id of a topic card.
 *
 * @param number The card's 1-based number.
 * @returns The id, such as `kh-sum-s2`.
 */
export function summarySectionId(number: number): string {
  return `${SECTION_ID_PREFIX}${number}`;
}
