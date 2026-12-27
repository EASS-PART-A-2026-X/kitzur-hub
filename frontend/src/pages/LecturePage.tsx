/**
 * Lecture route: validate the URL, load the lecture and show the transcript viewer.
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { LectureView } from "../components/LectureView";
import { QueryState } from "../components/QueryState";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useLecture } from "../hooks/useLectures";
import { useOpenedLectures } from "../hooks/useLocalMemory";
import { usePageTitle } from "../hooks/usePageTitle";
import { NotFoundPage } from "./NotFoundPage";

/**
 * Validate the URL and load the lecture.
 *
 * @returns The viewer or the not-found page.
 */
export function LecturePage() {
  const id = Number(useParams().lectureId);
  if (!Number.isInteger(id) || id <= 0) return <NotFoundPage />;
  // Keyed so moving to another lecture starts fresh: no search or page count carries over.
  return <LoadedLecture key={id} lectureId={id} />;
}

/**
 * Lecture loader with the shared query states.
 *
 * @param props Lecture id.
 * @returns Loading, error, the viewer, or not found for a lecture of another course.
 */
function LoadedLecture({ lectureId }: { lectureId: number }) {
  const { t } = useTranslation();
  const lecture = useLecture(lectureId);
  const course = useCurrentCourse();
  const { markOpened } = useOpenedLectures();
  const wrongCourse = lecture.data !== undefined && lecture.data.course_id !== course.id;
  usePageTitle(wrongCourse ? null : (lecture.data?.title ?? t("nav.lectures")), course.name);
  const loaded = lecture.isSuccess && lecture.data.course_id === course.id;

  // Only a lecture that actually loaded counts as opened (not a 404 or a failed request).
  useEffect(() => {
    if (loaded) markOpened(lectureId);
  }, [loaded, lectureId, markOpened]);

  return (
    <QueryState
      query={lecture}
      skeletonRows={SKELETON_ROWS.DOCUMENT}
      missingLink={{ label: t("errors.missing.lectures"), to: ROUTES.lectures(course.id) }}
    >
      {(data) =>
        // A lecture is only shown under its own course, never under whatever course the URL names.
        data.course_id === course.id ? <LectureView lecture={data} /> : <NotFoundPage />
      }
    </QueryState>
  );
}
