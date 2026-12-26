/**
 * The course an import goes to, starting from the last one opened on this device.
 */
import { useState } from "react";
import type { Course } from "../api/types";
import { useLastCourse } from "./useLocalMemory";

/**
 * Keep a chosen course, preselecting the last opened one when it still exists.
 *
 * @param courses The courses to choose from; never empty.
 * @returns The chosen course id and its setter.
 */
export function useCourseChoice(courses: Course[]) {
  const { lastCourseId } = useLastCourse();
  const initial = courses.find((course) => course.id === lastCourseId) ?? courses[0];
  return useState(initial.id);
}
