/**
 * The main content panel of the app frame.
 */
import type { ReactNode } from "react";

/**
 * Wrap routed content in the frame's content panel.
 *
 * @param props The content.
 * @returns The panel.
 */
export function ContentPanel({ children }: { children: ReactNode }) {
  return <main className="kh-content">{children}</main>;
}
