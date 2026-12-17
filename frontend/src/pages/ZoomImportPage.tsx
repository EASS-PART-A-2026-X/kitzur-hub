/**
 * Import a lecture straight from a Zoom recording: the bookmarklet's landing page.
 */
import { Anchor, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { ContentPanel } from "../components/ContentPanel";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { ZoomImportForm } from "../components/ZoomImportForm";
import { ZoomInstallSteps } from "../components/ZoomInstallSteps";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCourses } from "../hooks/useCourses";
import { useZoomHandoff } from "../hooks/useZoomHandoff";
import type { ZoomTranscript } from "../lib/zoomHandoff";

/**
 * Without a transcript in the URL, explain the bookmarklet; with one, import it.
 *
 * @returns The page.
 */
export function ZoomImportPage() {
  const { t } = useTranslation();
  const { hasFragment, query } = useZoomHandoff();
  return (
    <ContentPanel>
      <Stack>
        <PageTitle>{t("zoomImport.title")}</PageTitle>
        {hasFragment ? (
          <QueryState
            query={query}
            skeletonRows={SKELETON_ROWS.SHORT}
            isEmpty={(transcript) => transcript === null}
            empty={t("zoomImport.invalid")}
          >
            {(transcript) => transcript && <ChooseCourse transcript={transcript} />}
          </QueryState>
        ) : (
          <Install />
        )}
      </Stack>
    </ContentPanel>
  );
}

/**
 * Load the courses and show the import form, or ask for a course first.
 *
 * @param props The decoded transcript.
 * @returns The course step.
 */
function ChooseCourse({ transcript }: { transcript: ZoomTranscript }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const courses = useCourses();
  return (
    <QueryState
      query={courses}
      skeletonRows={SKELETON_ROWS.SHORT}
      empty={t("zoomImport.noCourses")}
      emptyAction={{ label: t("zoomImport.createCourse"), onClick: () => navigate(ROUTES.home) }}
    >
      {(items) => <ZoomImportForm transcript={transcript} courses={items} />}
    </QueryState>
  );
}

/**
 * The one-time setup: one line, the two steps, and a way back.
 *
 * @returns The install view.
 */
function Install() {
  const { t } = useTranslation();
  return (
    <Stack align="flex-start" gap="lg">
      <Text size="lg">{t("zoomImport.intro")}</Text>
      <ZoomInstallSteps />
      <Anchor component={Link} to={ROUTES.home} size="sm">
        {t("zoomImport.back")}
      </Anchor>
    </Stack>
  );
}
