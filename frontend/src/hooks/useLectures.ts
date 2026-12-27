/**
 * Lecture data hooks: list, detail, rename and delete.
 */
import { hashKey, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import { lecturesQuery } from "../api/queries";
import type { Lecture, LectureDetail, LectureUpdate } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { forgetLectureInDrafts } from "./useAskDraft";
import { useDropOnLeave } from "./useDropOnLeave";
import { forgetOpenedLectures } from "./useLocalMemory";

/**
 * List a course's lectures by date.
 *
 * @param courseId Course id.
 * @returns The query for the lecture list.
 */
export function useLectures(courseId: number) {
  return useQuery(lecturesQuery(courseId));
}

/**
 * Load one lecture with its transcript.
 *
 * @param lectureId Lecture id.
 * @returns The query for that lecture.
 */
export function useLecture(lectureId: number) {
  return useQuery({
    queryKey: queryKeys.lectures.detail(lectureId),
    queryFn: (): Promise<LectureDetail> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/lectures/{lecture_id}", { params: { path: { lecture_id: lectureId } } }),
      ),
  });
}

/**
 * Refetch lecture lists and course queries (their lecture counts) after a write.
 *
 * @returns The invalidation function.
 */
function useInvalidateLectures() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.lectures.all }),
      client.invalidateQueries({ queryKey: queryKeys.courses.all }),
    ]);
}

/**
 * Rename or re-date a lecture.
 *
 * @param lectureId Lecture to update.
 * @returns The mutation; call `mutate(changes)`.
 */
export function useUpdateLecture(lectureId: number) {
  const invalidate = useInvalidateLectures();
  return useMutation({
    mutationFn: (body: LectureUpdate): Promise<Lecture> =>
      request(HTTP_METHOD.PATCH, () =>
        api.PATCH("/lectures/{lecture_id}", { params: { path: { lecture_id: lectureId } }, body }),
      ),
    onSettled: invalidate,
  });
}

/**
 * Delete a lecture, and drop what this device kept about it: the database may give its id to
 * the next lecture. Its practice questions go with it, and its tasks lose their lecture.
 *
 * Developer note: the refetches are not awaited, so the caller leaves the lecture's page at once,
 * and they skip the deleted lecture itself: that page would turn into a "not found" error.
 *
 * @param lecture Lecture to delete.
 * @returns The mutation; call `mutate()`.
 */
export function useDeleteLecture({
  id: lectureId,
  course_id: courseId,
}: Pick<Lecture, "id" | "course_id">) {
  const client = useQueryClient();
  const dropOnLeave = useDropOnLeave();
  const own = [
    queryKeys.lectures.detail(lectureId),
    queryKeys.lectures.analysis(lectureId),
    queryKeys.practice.lectureSummary(courseId, lectureId),
  ];
  return useMutation({
    mutationFn: (): Promise<void> =>
      request(HTTP_METHOD.DELETE, () =>
        api.DELETE("/lectures/{lecture_id}", { params: { path: { lecture_id: lectureId } } }),
      ),
    onSuccess: () => {
      forgetOpenedLectures([lectureId]);
      forgetLectureInDrafts(lectureId);
      dropOnLeave([...own, queryKeys.jobs.analyzeLecture(courseId, lectureId)]);
      client.setQueryData(lecturesQuery(courseId).queryKey, (lectures) =>
        lectures?.filter((lecture) => lecture.id !== lectureId),
      );
    },
    onSettled: () => {
      const ownHashes = new Set(own.map((queryKey) => hashKey(queryKey)));
      for (const queryKey of [
        queryKeys.lectures.all,
        queryKeys.courses.all,
        queryKeys.practice.all,
        queryKeys.tasks.all,
      ])
        void client.invalidateQueries({
          queryKey,
          predicate: (query) => !ownHashes.has(query.queryHash),
        });
    },
  });
}
