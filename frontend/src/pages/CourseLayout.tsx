/**
 * Course frame: the side column and the course's routed content.
 */
import { Button, Group } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, Outlet, useMatch } from "react-router";
import { ApiError } from "../api/errors";
import type { Course } from "../api/types";
import { ContentPanel } from "../components/ContentPanel";
import { CourseBreadcrumb } from "../components/CourseBreadcrumb";
import { CourseSidebar } from "../components/CourseSidebar";
import { HomeFrame } from "../components/HomeFrame";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { API_ERROR_KIND, ROUTE_PATTERNS, ROUTES, SKELETON_ROWS } from "../config/constants";
import { type CourseOutletContext, useCourseId } from "../hooks/useCourseRoute";
import { useCourse, useCourses } from "../hooks/useCourses";
import { useExamFocusMode } from "../hooks/useExamFocusMode";
import { useLastCourse } from "../hooks/useLocalMemory";
import { usePageTitle } from "../hooks/usePageTitle";
import { useSectionLabel } from "../hooks/useSectionLabel";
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
 * Developer note: the menu needs only the id, so it shows at once and stays when the course fails
 * to load. The course list holds the same record, so a page opens from whichever answers first.
 *
 * @param props The course id.
 * @returns The side column beside the page, or beside its loading or error state.
 */
function LoadedCourse({ courseId }: { courseId: number }) {
  const query = useCourse(courseId);
  const courses = useCourses();
  const { remember } = useLastCourse();
  const onDesk = useMatch(ROUTE_PATTERNS.course) !== null;
  // Practice has inner screens only it knows about, so that page renders its own breadcrumb.
  const onPractice = useMatch(ROUTES.section(courseId, "practice")) !== null;
  const focus = useExamFocusMode(courseId);
  const course = query.data ?? courses.data?.find((listed) => listed.id === courseId);
  const found = query.isSuccess;

  // Only a course that loaded is remembered, so a mistyped URL never becomes the home course.
  useEffect(() => {
    if (found) remember(courseId);
  }, [found, courseId, remember]);

  // A deleted or mistyped course id fails the same way on every retry, so offer the way home
  // instead of a retry button that can never succeed. Once the course has loaded, a failed
  // background refetch keeps the frame: unmounting it would throw away an open practice session
  // or a half-filled form.
  const missing = query.error instanceof ApiError && query.error.kind === API_ERROR_KIND.NOT_FOUND;
  if (!query.data && missing) {
    return (
      <HomeFrame>
        <NotFoundPage />
      </HomeFrame>
    );
  }
  const context: CourseOutletContext | null = course ? { course } : null;
  return (
    <>
      {!(focus && course) && (
        <CourseSidebar
          courseId={courseId}
          course={course}
          courses={courses.data ?? (course ? [course] : [])}
        />
      )}
      <ContentPanel>
        {course ? (
          <>
            {!onDesk && !onPractice && !focus && <CourseBreadcrumb course={course} />}
            <Outlet context={context} />
          </>
        ) : (
          <PendingCourse courseId={courseId} query={query} />
        )}
      </ContentPanel>
    </>
  );
}

/**
 * The content panel while the course itself is unknown: the page's name over the loading or error
 * state, and ways out when it failed.
 *
 * @param props The course id and its query.
 * @returns The placeholder page.
 */
function PendingCourse({ courseId, query }: { courseId: number; query: UseQueryResult<Course> }) {
  const { t } = useTranslation();
  const title = useSectionLabel(courseId) ?? t("nav.label");
  usePageTitle(title);
  return (
    <div className="kh-page">
      <PageTitle>{title}</PageTitle>
      <QueryState query={query} skeletonRows={SKELETON_ROWS.DETAIL}>
        {() => null}
      </QueryState>
      {query.isError && (
        <Group gap="sm">
          <Button component={Link} to={ROUTES.home} variant="default">
            {t("shell.toHome")}
          </Button>
          <Button component={Link} to={ROUTES.status} variant="default">
            {t("shell.toStatus")}
          </Button>
        </Group>
      )}
    </div>
  );
}
