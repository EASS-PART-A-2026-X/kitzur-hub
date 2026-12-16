/**
 * The course-wide exam radar: every flagged lecture moment and the topic weights that feed
 * mock exam generation.
 */
import { useQuery } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { CourseRadar } from "../api/types";
import { HTTP_METHOD } from "../config/constants";

/**
 * Read the course's radar hits and topic weights.
 *
 * @param courseId Course id.
 * @returns The query for the radar.
 */
export function useCourseRadar(courseId: number) {
  return useQuery({
    queryKey: queryKeys.courses.radar(courseId),
    queryFn: (): Promise<CourseRadar> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/radar", { params: { path: { course_id: courseId } } }),
      ),
  });
}
