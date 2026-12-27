/**
 * The heading block at the top of a course section page.
 */
import type { Ref } from "react";

interface PageTitleProps {
  children: string;
  /** Set to let the page move focus to the heading. */
  headingRef?: Ref<HTMLHeadingElement>;
}

/**
 * Render the page's one level-1 heading.
 *
 * @param props The heading text and an optional ref to focus it.
 * @returns The title block.
 */
export function PageTitle({ children, headingRef }: PageTitleProps) {
  return (
    <header className="kh-title-block">
      <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        {children}
      </h1>
    </header>
  );
}
