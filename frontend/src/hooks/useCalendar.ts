/**
 * Calendar data: dated tasks and exam dates of one course or of every course.
 */
import { useQuery } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { CalendarItem } from "../api/types";
import { HTTP_METHOD } from "../config/constants";

/**
 * List calendar items, earliest first.
 *
 * @param courseId Only this course's items, or null for every course.
 * @returns The query for the items.
 */
export function useCalendar(courseId: number | null) {
  return useQuery({
    queryKey: queryKeys.courses.calendar(courseId),
    queryFn: (): Promise<CalendarItem[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/calendar", {
          params: { query: courseId === null ? {} : { course_id: courseId } },
        }),
      ),
  });
}
