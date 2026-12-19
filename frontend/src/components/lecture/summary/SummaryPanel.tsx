/**
 * One titled block of a lecture summary (admin, topic map, glossary, questions, notes, self-check).
 */
import type { ReactNode } from "react";

interface SummaryPanelProps {
  title: string;
  /** Extra class for the block's own look, such as the warm admin box. */
  className?: string;
  children: ReactNode;
}

/**
 * White panel with a small heading; the title also names the region for screen readers.
 *
 * @param props The title, an optional modifier class and the block body.
 * @returns The panel.
 */
export function SummaryPanel({ title, className, children }: SummaryPanelProps) {
  return (
    <section
      className={className ? `kh-sum-panel ${className}` : "kh-sum-panel"}
      aria-label={title}
    >
      <h3 className="kh-sum-panel-title">{title}</h3>
      {children}
    </section>
  );
}
