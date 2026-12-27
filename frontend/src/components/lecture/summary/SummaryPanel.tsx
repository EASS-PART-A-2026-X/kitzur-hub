/**
 * One titled block of a lecture summary (admin, topic map, glossary, questions, notes, self-check).
 */
import type { ReactNode, Ref } from "react";

interface SummaryPanelProps {
  title: string;
  /** Extra class for the block's own look, such as the warm admin box. */
  className?: string;
  /** The block's element, so the topic map can follow and scroll to it. */
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}

/**
 * White panel with a small heading; the title also names the region for screen readers.
 *
 * @param props The title, an optional modifier class, the ref and the block body.
 * @returns The panel.
 */
export function SummaryPanel({ title, className, ref, children }: SummaryPanelProps) {
  return (
    <section
      ref={ref}
      className={className ? `kh-sum-panel ${className}` : "kh-sum-panel"}
      aria-label={title}
    >
      <h3 className="kh-sum-panel-title">{title}</h3>
      {children}
    </section>
  );
}
