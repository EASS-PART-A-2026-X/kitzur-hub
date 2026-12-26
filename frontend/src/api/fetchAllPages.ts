/**
 * Read a paged list endpoint to its end, so no screen silently works on a cut list.
 */
import { LIST_PAGE_SIZE } from "../config/constants";

/**
 * Collect every row of a list, one page after another.
 *
 * @param fetchPage Reads up to `LIST_PAGE_SIZE` rows starting at the given offset.
 * @returns All rows, in server order.
 */
export async function fetchAllPages<T>(fetchPage: (offset: number) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  let page: T[];
  do {
    page = await fetchPage(rows.length);
    rows.push(...page);
  } while (page.length === LIST_PAGE_SIZE);
  return rows;
}
