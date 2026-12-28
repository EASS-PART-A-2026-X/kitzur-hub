/**
 * Past questions of an ask workspace, a page at a time, with "show more" while older ones exist.
 */
import { Button, Stack, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { AskLectureCreate, Lecture } from "../api/types";
import { isActiveJob, type useAskHistory } from "../hooks/useAskLecture";
import { AskAnswerCard } from "./AskAnswerCard";
import { QueryState } from "./QueryState";

interface AskHistoryProps {
  courseId: number;
  /** The course's lectures, for the titles of limited questions; undefined while loading. */
  lectures: Lecture[] | undefined;
  /** The history query of this workspace's scope. */
  history: ReturnType<typeof useAskHistory>;
  /** The sentence shown before the first question; none while that question is being answered. */
  empty?: string;
  /** A question is being sent or answered, so nothing can be asked again now. */
  busy: boolean;
  /** Ask a failed question again, with the same scope. */
  onRetry: (body: AskLectureCreate) => void;
}

/**
 * Finished questions, newest first, each with the title of the lecture it was limited to.
 *
 * @param props The history query, the course's lectures, the empty sentence and the retry handler.
 * @returns The section.
 */
export function AskHistory({ courseId, lectures, history, empty, busy, onRetry }: AskHistoryProps) {
  const { t } = useTranslation();
  const byId = new Map(lectures?.map((lecture) => [lecture.id, lecture]));
  const knownLectureIds = lectures ? new Set(lectures.map((lecture) => lecture.id)) : undefined;
  return (
    <section className="kh-ask-list">
      <Title order={2} size="h4" className="kh-panel-line">
        {t("ask.recent")}
      </Title>
      <QueryState query={history} isEmpty={({ jobs }) => jobs.length === 0} empty={empty}>
        {({ jobs }) => (
          <Stack gap="md">
            {jobs
              .filter((job) => !isActiveJob(job))
              .map((job) => (
                <AskAnswerCard
                  key={job.id}
                  courseId={courseId}
                  job={job}
                  scopeTitle={byId.get(job.input.lecture_id ?? 0)?.title}
                  knownLectureIds={knownLectureIds}
                  nothingToSearch={lectures?.every(
                    (lecture) => Date.parse(lecture.created_at) > Date.parse(job.created_at),
                  )}
                  busy={busy}
                  onRetry={onRetry}
                />
              ))}
            {history.hasNextPage && (
              <Button
                variant="default"
                className="kh-ask-more"
                loading={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                {t("ask.more")}
              </Button>
            )}
          </Stack>
        )}
      </QueryState>
    </section>
  );
}
