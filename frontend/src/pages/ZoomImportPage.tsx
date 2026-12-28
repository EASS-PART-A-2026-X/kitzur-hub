/**
 * Import a lecture straight from a Zoom recording: the bookmarklet's landing page.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import { IconArrowRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link, useOutletContext } from "react-router";
import { CourseFormModal } from "../components/CourseFormModal";
import { InvalidHandoff } from "../components/InvalidHandoff";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { ZoomImportForm } from "../components/ZoomImportForm";
import { ZoomInstallSteps } from "../components/ZoomInstallSteps";
import { ZoomPhoneUpload } from "../components/ZoomPhoneUpload";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { TOUCH_OR_PHONE_QUERY } from "../config/touch";
import type { CourseOutletContext } from "../hooks/useCourseRoute";
import { useCourses } from "../hooks/useCourses";
import { usePageTitle } from "../hooks/usePageTitle";
import { useZoomHandoff } from "../hooks/useZoomHandoff";
import type { ZoomTranscript } from "../lib/zoomHandoff";

/**
 * Without a transcript in the URL, explain the bookmarklet (or offer file upload on phones);
 * with one, import it.
 *
 * @returns The page.
 */
export function ZoomImportPage() {
  const { t } = useTranslation();
  // Only the page inside a course has one; the bookmarklet opens the page outside every course.
  const course = useOutletContext<CourseOutletContext | null>()?.course;
  usePageTitle(t("zoomImport.title"), course?.name);
  const { hasFragment, query, clear } = useZoomHandoff();
  return (
    <Stack className={hasFragment ? "kh-page-narrow" : "kh-zoom-import"}>
      <Group justify="space-between">
        <PageTitle>{t("zoomImport.title")}</PageTitle>
        <Button
          component={Link}
          to={course ? ROUTES.course(course.id) : ROUTES.home}
          variant="default"
          leftSection={<IconArrowRight size={ICON_SIZE.TEXT} aria-hidden />}
          onClick={clear}
        >
          {t(course ? "nav.backToCourse" : "zoomImport.back")}
        </Button>
      </Group>
      {hasFragment ? (
        <QueryState query={query} skeletonRows={SKELETON_ROWS.SHORT}>
          {(transcript) =>
            transcript ? (
              <ChooseCourse transcript={transcript} onComplete={clear} />
            ) : (
              <InvalidHandoff />
            )
          }
        </QueryState>
      ) : (
        <Install />
      )}
    </Stack>
  );
}

/**
 * Load the courses and show the import form, or open the course modal inline so zero-course users
 * keep their transcript while creating their first course.
 *
 * @param props The decoded transcript and completion callback.
 * @returns The course step.
 */
function ChooseCourse({
  transcript,
  onComplete,
}: {
  transcript: ZoomTranscript;
  onComplete: () => void;
}) {
  const { t } = useTranslation();
  const courses = useCourses();
  const [creating, createModal] = useDisclosure(false);
  return (
    <>
      <QueryState
        query={courses}
        skeletonRows={SKELETON_ROWS.SHORT}
        empty={t("zoomImport.noCourses")}
        emptyAction={{ label: t("zoomImport.createCourse"), onClick: createModal.open }}
      >
        {(items) => (
          <ZoomImportForm transcript={transcript} courses={items} onComplete={onComplete} />
        )}
      </QueryState>
      <CourseFormModal opened={creating} onClose={createModal.close} />
    </>
  );
}

/**
 * The setup: desktop bookmarklet steps, or file upload with a short computer note on touch/phone.
 *
 * @returns The install view.
 */
function Install() {
  const { t } = useTranslation();
  const touchOrPhone = useMediaQuery(TOUCH_OR_PHONE_QUERY);
  if (touchOrPhone) return <ZoomPhoneUpload />;
  return (
    <Stack gap="lg">
      <Text className="kh-zoom-intro">{t("zoomImport.intro")}</Text>
      <ZoomInstallSteps />
    </Stack>
  );
}
