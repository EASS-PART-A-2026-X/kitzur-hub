/**
 * What a route shows instead of its page when rendering it threw.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PageTitle } from "../components/PageTitle";
import { ROUTES } from "../config/constants";
import { usePageTitle } from "../hooks/usePageTitle";

/**
 * Say in plain words that the page broke, and offer a reload and the way home.
 *
 * @returns The error page content.
 */
export function RouteError() {
  const { t } = useTranslation();
  usePageTitle(t("errors.crash.title"));
  return (
    <Stack align="flex-start" role="alert">
      <PageTitle>{t("errors.crash.title")}</PageTitle>
      <Text>{t("errors.crash.body")}</Text>
      <Group gap="sm">
        <Button onClick={() => window.location.reload()}>{t("errors.crash.reload")}</Button>
        <Button component={Link} to={ROUTES.home} variant="default">
          {t("errors.crash.home")}
        </Button>
      </Group>
    </Stack>
  );
}
