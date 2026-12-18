/**
 * On-demand practice generation: start a `generate_practice` job, follow it, and refresh the
 * practice queries once its questions are saved.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, request } from "../api/client";
import { isConflict } from "../api/errors";
import { JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type { AnswerType } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { useJobEvents } from "./useJobEvents";
import { useNotify } from "./useNotify";

/** How often the running job is re-read to pick up its terminal status. */
const JOB_POLL_MS = 2000;

/** What the student asked to generate. */
export interface GeneratePracticeRequest {
  lecture_id: number | null;
  answer_types: AnswerType[];
  count: number;
}

/**
 * Start practice generation for a course and follow the job until it ends.
 *
 * Developer note: the job is followed by id rather than through `/jobs`, because only a job this
 * page started should open the new questions. A 409 means one is already running for the
 * course; it is shown inline as `conflict`, every other start error as a toast.
 *
 * @param courseId Course to generate practice for.
 * @param onGenerated Called once the job is done and the practice queries were invalidated.
 * @returns The start mutation, live progress, and the running, failed and conflict flags.
 */
export function useGeneratePractice(courseId: number, onGenerated: () => void) {
  const client = useQueryClient();
  const notify = useNotify();
  const [activeJobId, setActiveJobId] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const onGeneratedRef = useRef(onGenerated);
  onGeneratedRef.current = onGenerated;

  const start = useMutation({
    mutationFn: async (body: GeneratePracticeRequest): Promise<number> => {
      const created = await request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/practice/generate", {
          params: { path: { course_id: courseId } },
          body,
        }),
      );
      return created.id;
    },
    onMutate: () => setFailed(false),
    onSuccess: (jobId) => setActiveJobId(jobId),
    onError: (error) => {
      if (!isConflict(error)) notify.error(error);
    },
  });

  const progress = useJobEvents(activeJobId);
  const job = useQuery({
    queryKey: queryKeys.jobs.generatePractice(activeJobId ?? 0),
    enabled: activeJobId !== null,
    refetchInterval: JOB_POLL_MS,
    queryFn: () =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/jobs/{job_id}", { params: { path: { job_id: activeJobId ?? 0 } } }),
      ),
  });
  const status = activeJobId !== null && job.data?.id === activeJobId ? job.data.status : null;

  useEffect(() => {
    if (status === JOB_STATUS.DONE) {
      setActiveJobId(null);
      void client.invalidateQueries({ queryKey: queryKeys.practice.all });
      onGeneratedRef.current();
    } else if (status === JOB_STATUS.FAILED) {
      setActiveJobId(null);
      setFailed(true);
    }
  }, [status, client]);

  return {
    start,
    progress,
    running: activeJobId !== null || start.isPending,
    failed,
    conflict: isConflict(start.error),
  };
}
