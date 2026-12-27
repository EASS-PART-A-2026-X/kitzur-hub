/**
 * The course an import goes to, starting from the open course, or the last one opened on this device.
 */
import { useState } from "react";
import type { Course } from "../api/types";
import { useCourseId } from "./useCourseRoute";
import { useLastCourse } from "./useLocalMemory";

/**
 * Keep a chosen course, preselecting the one in the URL, or else the last opened one, when it exists.
 *
 * @param courses The courses to choose from; never empty.
 * @returns The chosen course id and its setter.
 */
export function useCourseChoice(courses: Course[]) {
  const { lastCourseId } = useLastCourse();
  const preferred = useCourseId() ?? lastCourseId;
  const initial = courses.find((course) => course.id === preferred) ?? courses[0];
  return useState(initial.id);
}
