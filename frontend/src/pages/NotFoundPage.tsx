/**
 * Fallback for unknown URLs.
 */
import { Button, Stack } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link, useOutletContext } from "react-router";
import { BrandMark } from "../components/BrandMark";
import { PageTitle } from "../components/PageTitle";
import { ROUTES } from "../config/constants";
import type { CourseOutletContext } from "../hooks/useCourseRoute";
import { usePageTitle } from "../hooks/usePageTitle";

/**
 * Tell the user the page does not exist and offer a way back.
 *
 * @returns The page.
 */
export function NotFoundPage() {
  const { t } = useTranslation();
  const context = useOutletContext<CourseOutletContext | null>();
  usePageTitle(t("notFound.title"), context?.course?.name);
  return (
    <div className="kh-page kh-page-narrow kh-not-found">
      <Stack align="center" gap="md">
        <BrandMark />
        <PageTitle>{t("notFound.title")}</PageTitle>
        <Button component={Link} to={ROUTES.home} variant="filled">
          {t("notFound.back")}
        </Button>
      </Stack>
    </div>
  );
}
