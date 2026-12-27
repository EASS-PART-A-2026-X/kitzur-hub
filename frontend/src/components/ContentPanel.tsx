/**
 * The main content panel of the app frame, with a subtle entrance transition per route.
 */
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { CONTENT_ID } from "../config/shell";

/**
 * Wrap routed content in the frame's content panel and animate route changes gently.
 *
 * @param props The content.
 * @returns The panel.
 */
export function ContentPanel({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <main id={CONTENT_ID} className="kh-content">
      <div key={pathname} className="kh-route-enter">
        {children}
      </div>
    </main>
  );
}
