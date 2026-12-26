/**
 * App logo at the top of the sidebar: the SVG magnifier mark with the KitzurHub wordmark,
 * collapsing to the mark alone in the desktop icon rail.
 */
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ROUTES } from "../../config/constants";
import { BrandMark } from "../BrandMark";

/** Brand lockup parts, always rendered LTR to match the mark's direction. */
const BRAND_PREFIX = "Kitzur";
const BRAND_SUFFIX = "Hub";

/**
 * Render the themed SVG logo as the link home. CSS hides the wordmark in the collapsed rail.
 *
 * @param props Optional callback invoked when the link is clicked (for closing a mobile Drawer).
 * @returns The link.
 */
export function SidebarLogo({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <Link
      to={ROUTES.home}
      className="kh-app-name"
      dir="ltr"
      aria-label={t("app.name")}
      onClick={onNavigate}
    >
      <BrandMark className="kh-logo-mark" />
      <span className="kh-logo-wordmark" aria-hidden="true">
        <span>{BRAND_PREFIX}</span>
        <span className="kh-logo-hub">{BRAND_SUFFIX}</span>
      </span>
    </Link>
  );
}
