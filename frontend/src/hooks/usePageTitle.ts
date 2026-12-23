/**
 * Set the browser-tab title in Hebrew as "<page> · <course> · Kitzur Hub".
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** Separator between the page name, optional course name and app name in document.title. */
const TITLE_SEPARATOR = " · ";

/**
 * Keep `document.title` in sync with the active page and optional course.
 *
 * Pass `null` for `page` when a child fallback (such as NotFoundPage) owns the title instead.
 *
 * @param page The current page heading, or null to leave the title to a child view.
 * @param course The active course name, when inside a course.
 */
export function usePageTitle(page: string | null, course?: string | null): void {
  const { t } = useTranslation();
  const appName = t("app.name");

  useEffect(() => {
    if (page === null) return;
    document.title = [page, course, appName].filter(Boolean).join(TITLE_SEPARATOR);
    return () => {
      document.title = appName;
    };
  }, [page, course, appName]);
}
