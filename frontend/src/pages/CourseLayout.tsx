/**
 * Course frame: the side column and the course's routed content.
 */
import { useEffect } from "react";
import { Outlet, useMatch } from "react-router";
import { ApiError } from "../api/errors";
import type { Course } from "../api/types";
import { ContentPanel } from "../components/ContentPanel";
import { CourseBreadcrumb } from "../components/CourseBreadcrumb";
import { CourseSidebar } from "../components/CourseSidebar";
import { HomeFrame } from "../components/HomeFrame";
import { QueryState } from "../components/QueryState";
import { API_ERROR_KIND, ROUTE_PATTERNS, SKELETON_ROWS } from "../config/constants";
import { type CourseOutletContext, useCourseId } from "../hooks/useCourseRoute";
import { useCourse, useCourses } from "../hooks/useCourses";
import { useExamFocusMode } from "../hooks/useExamFocusMode";
import { useLastCourse } from "../hooks/useLocalMemory";
import { NotFoundPage } from "./NotFoundPage";

/**
 * Validate the URL, load the course and render its frame.
 *
 * @returns The course frame or the not-found page.
 */
export function CourseLayout() {
  const courseId = useCourseId();
  if (courseId === null) {
    return (
      <HomeFrame>
        <NotFoundPage />
      </HomeFrame>
    );
  }
  // Keyed so a course switch starts fresh: no state (upload results, open dialogs) leaks across.
  return <LoadedCourse key={courseId} courseId={courseId} />;
}

/**
 * Course frame once the id is known to be well formed.
 *
 * @param props The course id.
 * @returns Loading or error in a content panel, or the course frame.
 */
function LoadedCourse({ courseId }: { courseId: number }) {
  const course = useCourse(courseId);
  const { remember } = useLastCourse();
  const found = course.isSuccess;

  // Only a course that loaded is remembered, so a mistyped URL never becomes the home course.
  useEffect(() => {
    if (found) remember(courseId);
  }, [found, courseId, remember]);

  // Once the course has loaded, a failed background refetch keeps the frame: unmounting it
  // would throw away an open practice session or a half-filled form.
  if (course.data) return <CourseFrame course={course.data} />;
  // A deleted or mistyped course id fails the same way on every retry, so offer the way home
  // instead of a retry button that can never succeed.
  if (course.error instanceof ApiError && course.error.kind === API_ERROR_KIND.NOT_FOUND) {
    return (
      <HomeFrame>
        <NotFoundPage />
      </HomeFrame>
    );
  }
  return (
    <ContentPanel>
      <QueryState query={course} skeletonRows={SKELETON_ROWS.DETAIL}>
        {(data) => <CourseFrame course={data} />}
      </QueryState>
    </ContentPanel>
  );
}

/**
 * Side column and the active course route (with a breadcrumb on every page but the desk).
 *
 * @param props The loaded course.
 * @returns The frame.
 */
function CourseFrame({ course }: { course: Course }) {
  const courses = useCourses();
  const onDesk = useMatch(ROUTE_PATTERNS.course) !== null;
  const focus = useExamFocusMode(course.id);
  const context: CourseOutletContext = { course };
  return (
    <>
      {!focus && <CourseSidebar course={course} courses={courses.data ?? [course]} />}
      <ContentPanel>
        {!onDesk && !focus && <CourseBreadcrumb course={course} />}
        <Outlet context={context} />
      </ContentPanel>
    </>
  );
}
