/**
 * The heading block at the top of a course section page.
 */

/**
 * Render the page's one level-1 heading.
 *
 * @param props The heading text.
 * @returns The title block.
 */
export function PageTitle({ children }: { children: string }) {
  return (
    <header className="kh-title-block">
      <h1>{children}</h1>
    </header>
  );
}
