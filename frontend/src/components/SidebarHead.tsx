/**
 * Top of every side column: the app name and "my courses", both leading to the Control Center.
 */
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router";
import { ROUTES } from "../config/constants";

/**
 * Render the app name and the "my courses" link.
 *
 * @returns The two links.
 */
export function SidebarHead() {
  const { t } = useTranslation();
  return (
    <>
      <Link to={ROUTES.home} className="kh-app-name">
        {t("app.name")}
      </Link>
      <NavLink to={ROUTES.home} end className="kh-side-label kh-side-home">
        {t("nav.myCourses")}
      </NavLink>
    </>
  );
}
