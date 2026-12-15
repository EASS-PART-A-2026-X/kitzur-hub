/**
 * Route helpers shared by the course frame and its pages.
 */
import { useOutletContext, useParams } from "react-router";
import type { Course } from "../api/types";

/** What CourseLayout passes down to its child routes. */
export interface CourseOutletContext {
  course: Course;
}

/** Only unsigned decimal digits are accepted as numeric route ids. */
const ROUTE_ID_PATTERN = /^\d+$/;

/**
 * Read an id route parameter.
 *
 * @param value The raw parameter.
 * @returns A positive integer id, or null when the parameter holds anything else.
 */
export function parseRouteId(value: string | undefined): number | null {
  if (!value || !ROUTE_ID_PATTERN.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Read the course id from the URL.
 *
 * @returns A positive integer id, or null when the URL holds anything else.
 */
export function useCourseId(): number | null {
  return parseRouteId(useParams().courseId);
}

/**
 * The course loaded by CourseLayout, for use inside its child routes.
 *
 * @returns The current course.
 */
export function useCurrentCourse(): Course {
  return useOutletContext<CourseOutletContext>().course;
}
