/**
 * Page frame shared by every route: a skip link, then a wrapping row that holds the side column
 * and the content.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { LeaveGuardProvider } from "../components/LeaveGuardProvider";
import { CONTENT_ID } from "../config/shell";
import { useNavigationFocus } from "../hooks/useNavigationFocus";

/**
 * Render the frame around the active route.
 *
 * @param props Content to frame instead of the active route, for the error page.
 * @returns The frame.
 */
export function Layout({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const focusContent = useNavigationFocus();
  return (
    <div className="kh-frame">
      <a
        href={`#${CONTENT_ID}`}
        className="kh-skip-link"
        onClick={(event) => {
          // Following the anchor would put the fragment in the URL and in the history.
          event.preventDefault();
          focusContent();
        }}
      >
        {t("shell.skipToContent")}
      </a>
      <LeaveGuardProvider>{children ?? <Outlet />}</LeaveGuardProvider>
    </div>
  );
}
