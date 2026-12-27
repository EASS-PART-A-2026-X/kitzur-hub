/**
 * Transcript file upload on the Zoom import page, into a course chosen there.
 */
import { Stack } from "@mantine/core";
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
 * Load the courses and render the upload, or ask for a course first.
 *
 * @returns The upload view.
 */
export function ZoomFileUpload() {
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
      {(items) => <CourseUpload courses={items} />}
    </QueryState>
  );
}

/**
 * Course picker plus the shared transcript file drop zone and upload results.
 *
 * @param props Non-empty course list.
 * @returns The upload form.
 */
function CourseUpload({ courses }: { courses: Course[] }) {
  const [courseId, setCourseId] = useCourseChoice(courses);
  const uploads = useTranscriptUploads(courseId);
  return (
    <Stack gap="md">
      <CourseSelect courses={courses} value={courseId} onChange={setCourseId} />
      <TranscriptUpload uploads={uploads} />
    </Stack>
  );
}
