/**
 * React keys for static lists whose items carry no id.
 */

/** A list item with its key. */
interface Keyed<T> {
  key: string;
  item: T;
}

/**
 * Pair every item with a key that is unique in its list.
 *
 * Developer note: AI-written lists may repeat a text (a flow that goes "check, update, check"),
 * so a repeated text also carries how many times it appeared before.
 *
 * @param items The list.
 * @param textOf The text that identifies an item, repeats allowed.
 * @returns The items in order, each with its key.
 */
export function keyed<T>(items: readonly T[], textOf: (item: T) => string): Keyed<T>[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const text = textOf(item);
    const repeat = seen.get(text) ?? 0;
    seen.set(text, repeat + 1);
    return { key: `${repeat}-${text}`, item };
  });
}
