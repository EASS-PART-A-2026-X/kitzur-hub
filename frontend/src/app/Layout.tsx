/**
 * Page frame shared by every route: a wrapping row that holds the side column and the content.
 */
import { Outlet } from "react-router";

/**
 * Render the frame around the active route.
 *
 * @returns The frame.
 */
export function Layout() {
  return (
    <div className="kh-frame">
      <Outlet />
    </div>
  );
}
