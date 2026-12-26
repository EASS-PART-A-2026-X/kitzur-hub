/**
 * App logo at the top of the sidebar: the full logo, or only the magnifier mark in the rail.
 */
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import logoDark from "../../assets/logo/logo-dark.png";
import logoLight from "../../assets/logo/logo-light.png";
import markDark from "../../assets/logo/mark-dark.png";
import markLight from "../../assets/logo/mark-light.png";
import { ROUTES } from "../../config/constants";

/**
 * Render the logo as the link home. CSS shows the image that matches the scheme and the rail state.
 *
 * @param props Optional callback invoked when the link is clicked (for closing a mobile Drawer).
 * @returns The link.
 */
export function SidebarLogo({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <Link to={ROUTES.home} className="kh-app-name" aria-label={t("app.name")} onClick={onNavigate}>
      <img src={logoLight} alt="" className="kh-logo kh-logo-full kh-logo-light" />
      <img src={logoDark} alt="" className="kh-logo kh-logo-full kh-logo-dark" />
      <img src={markLight} alt="" className="kh-logo kh-logo-mark kh-logo-light" />
      <img src={markDark} alt="" className="kh-logo kh-logo-mark kh-logo-dark" />
    </Link>
  );
}
