/**
 * Importing transcripts (files or video links), one at a time or through an upload queue.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, postMultipart, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { Lecture } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { useUploadQueue } from "./useUploadQueue";

/** What a lecture is imported from: a transcript file or a video link. */
type TranscriptSource = File | string;

/** One import and the course it goes to. */
export interface TranscriptImport {
  courseId: number;
  source: TranscriptSource;
}

/**
 * Import one transcript.
 *
 * Developer note: the course travels with each call instead of being a hook argument, because
 * a mutation reads its hook's latest options: a queued file would follow a later course change.
 *
 * @returns The mutation; call `mutateAsync({ courseId, source })`.
 */
export function useImportTranscript() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, source }: TranscriptImport): Promise<Lecture> =>
      typeof source === "string"
        ? request(HTTP_METHOD.POST, () =>
            api.POST("/courses/{course_id}/lectures/import-link", {
              params: { path: { course_id: courseId } },
              body: { url: source },
            }),
          )
        : postMultipart<Lecture>(`/courses/${courseId}/lectures/import`, { file: source }),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.lectures.all }),
        client.invalidateQueries({ queryKey: queryKeys.courses.all }),
      ]),
  });
}

/**
 * Row name for an import.
 *
 * @param item The queued import.
 * @returns The file name or the link itself.
 */
function importName({ source }: TranscriptImport): string {
  return typeof source === "string" ? source : source.name;
}

/**
 * Queue transcript imports, each into the course that was chosen when it was added.
 *
 * @param courseId Course for sources added from now on.
 * @returns The upload queue; `add` takes files or links.
 */
export function useTranscriptUploads(courseId: number) {
  const queue = useUploadQueue(useImportTranscript().mutateAsync, importName);
  /** Queue files or links for the current course. */
  const add = (sources: TranscriptSource[]) =>
    queue.add(sources.map((source) => ({ courseId, source })));
  return { ...queue, add };
}
