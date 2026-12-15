/**
 * Stable React keys for static lists that have no ids of their own.
 */

/** One list item with the key React renders it under. */
export interface Keyed<T> {
  key: string;
  value: T;
}

/**
 * Key each item by its position. Only for data that is never reordered or edited in place
 * (a stimulus table's rows and cells), where the position is the item's identity.
 *
 * @param items The items, in display order.
 * @returns The items with their keys.
 */
export function byPosition<T>(items: readonly T[]): Keyed<T>[] {
  return items.map((value, position) => ({ key: String(position), value }));
}
