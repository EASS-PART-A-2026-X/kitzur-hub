/**
 * Page frame shared by every route: a wrapping row that holds the side column and the content.
 */
import type { ReactNode } from "react";
import { Outlet } from "react-router";

/**
 * Render the frame around the active route.
 *
 * @param props Content to frame instead of the active route, for the error page.
 * @returns The frame.
 */
export function Layout({ children }: { children?: ReactNode }) {
  return <div className="kh-frame">{children ?? <Outlet />}</div>;
}
