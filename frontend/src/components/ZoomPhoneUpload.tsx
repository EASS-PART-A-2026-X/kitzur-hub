/**
 * Phone and touch fallback on the Zoom import page: a short note that the bookmarklet needs a
 * computer, followed by the existing transcript file upload path into a chosen course.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Course } from "../api/types";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCourseChoice } from "../hooks/useCourseChoice";
import { useCourses } from "../hooks/useCourses";
import { useTranscriptUploads } from "../hooks/useTranscriptUploads";
import { CourseSelect } from "./CourseSelect";
import { QueryState } from "./QueryState";
import { TranscriptUpload } from "./TranscriptUpload";

/**
 * Load courses and render the transcript file upload controls for phones and touch devices.
 *
 * @returns The phone upload view.
 */
export function ZoomPhoneUpload() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const courses = useCourses();

  return (
    <Stack gap="lg" className="kh-zoom-phone">
      <Text className="kh-zoom-intro">{t("zoomImport.phoneNotice")}</Text>
      <QueryState
        query={courses}
        skeletonRows={SKELETON_ROWS.SHORT}
        empty={t("zoomImport.noCourses")}
        emptyAction={{ label: t("zoomImport.createCourse"), onClick: () => navigate(ROUTES.home) }}
      >
        {(items) => <PhoneCourseUpload courses={items} />}
      </QueryState>
    </Stack>
  );
}

/**
 * Course picker plus the shared transcript file drop zone and upload results.
 *
 * @param props Non-empty course list.
 * @returns The upload form.
 */
function PhoneCourseUpload({ courses }: { courses: Course[] }) {
  const [courseId, setCourseId] = useCourseChoice(courses);
  const uploads = useTranscriptUploads(courseId);
  return (
    <Stack gap="md">
      <CourseSelect courses={courses} value={courseId} onChange={setCourseId} />
      <TranscriptUpload uploads={uploads} />
    </Stack>
  );
}
