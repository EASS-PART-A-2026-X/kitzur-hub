/**
 * The ask workspace: question composer, live progress of the running job, and past answers.
 */
import { Button, Stack, Text, Textarea, Title } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isConflict } from "../api/errors";
import { FieldLimits } from "../api/generated";
import type { AskJob, Lecture } from "../api/types";
import { ASK_QUESTION_ROWS, KEY } from "../config/constants";
import { useAskDraft } from "../hooks/useAskDraft";
import { isActiveJob, useAskJobs, useAskLecture } from "../hooks/useAskLecture";
import { useErrorMessage } from "../hooks/useErrorMessage";
import { useJobEvents } from "../hooks/useJobEvents";
import { AskAnswerCard } from "./AskAnswerCard";
import { AskProgress } from "./AskProgress";
import { LectureSelect } from "./LectureSelect";
import { QueryState } from "./QueryState";

interface AskWorkspaceProps {
  /** The course questions are asked in. */
  courseId: number;
  /** The course's lectures, for the scope picker and answer scope titles. */
  lectures: Lecture[];
  /** Locks the scope to this lecture, hides the picker and lists only its questions. */
  fixedLectureId?: number;
  /** Lecture to preselect in the picker (from the URL), when it belongs to the course. */
  initialLectureId?: string | null;
}

/**
 * Composer, live progress and past questions in one centered column.
 *
 * Developer note: the running job is found in the job list, not kept in local
 * state, so a page reload (or a second tab) reconnects to its event stream.
 *
 * @param props The course, its lectures and an optional fixed or initial lecture scope.
 * @returns The workspace.
 */
export function AskWorkspace({
  courseId,
  lectures,
  fixedLectureId,
  initialLectureId = null,
}: AskWorkspaceProps) {
  const { t } = useTranslation();
  const jobs = useAskJobs(courseId);
  const ask = useAskLecture(courseId);
  const describeError = useErrorMessage();
  const { draft: question, setDraft: setQuestion } = useAskDraft(courseId);
  // Undefined until the user picks a scope; null is their choice of all lectures.
  const [picked, setPicked] = useState<number | null>();
  // The server allows one question per course, so any running job blocks, whatever its lecture.
  const active = jobs.data?.find(isActiveJob) ?? null;
  const progress = useJobEvents(active?.id ?? null);
  // Keep the just-sent question visible between submit success and the invalidated /jobs refetch.
  const pendingQuestion =
    !active && ask.isSuccess && !jobs.data?.some((job) => job.id === ask.data.id)
      ? ask.variables.question
      : null;
  const workingQuestion = active?.input.question ?? pendingQuestion;

  const fromUrl = lectures.find((l) => String(l.id) === initialLectureId)?.id ?? null;
  const scope = fixedLectureId ?? (picked === undefined ? fromUrl : picked);
  const busy = ask.isPending || active !== null;
  const conflict = isConflict(ask.error);
  const trimmed = question.trim();

  // A "still being answered" refusal is only true until the job that caused it ends.
  const activeId = active?.id ?? null;
  const resetAsk = ask.reset;
  useEffect(() => {
    if (activeId !== null) return resetAsk;
  }, [activeId, resetAsk]);

  /**
   * Whether a job belongs in this workspace's list.
   *
   * @param job A job from the course list.
   * @returns True for every job, or only the fixed lecture's jobs when one is set.
   */
  const inScope = (job: AskJob) =>
    fixedLectureId === undefined || job.input.lecture_id === fixedLectureId;

  /**
   * Send the question unless one is already in progress.
   *
   * @param event Form submit event.
   */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || busy) return;
    ask.mutate({ question: trimmed, lecture_id: scope });
  };

  return (
    <div className="kh-ask-shell">
      <form onSubmit={submit} className="kh-ask-form kh-ask-composer">
        <Textarea
          variant="unstyled"
          label={t("ask.question")}
          placeholder={t("ask.placeholder")}
          value={question}
          onChange={(event) => setQuestion(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === KEY.ENTER && !event.shiftKey && !event.nativeEvent.isComposing) {
              submit(event);
            }
          }}
          maxLength={FieldLimits.AskLectureCreate.question}
          autosize
          minRows={ASK_QUESTION_ROWS.MIN}
          maxRows={ASK_QUESTION_ROWS.MAX}
          dir={question ? "auto" : "rtl"}
        />
        <div className="kh-ask-composer-foot">
          {fixedLectureId === undefined && (
            <LectureSelect
              label={t("ask.scope")}
              lectures={lectures}
              value={scope}
              onChange={setPicked}
              allLabel={t("ask.allLectures")}
              className="kh-ask-scope"
            />
          )}
          <Button type="submit" loading={ask.isPending} disabled={!trimmed || busy}>
            {t("ask.submit")}
          </Button>
        </div>
        {(busy || conflict) && (
          <Text size="sm" c="dimmed">
            {t("ask.busy")}
          </Text>
        )}
        {ask.isError && !conflict && (
          <Text className="kh-error" role="alert">
            {describeError(ask.error).summary}
          </Text>
        )}
      </form>

      {workingQuestion && (
        <AskProgress question={workingQuestion} progress={active ? progress : null} />
      )}

      <section className="kh-ask-list">
        <Title order={2} size="h4" className="kh-panel-line">
          {t("ask.recent")}
        </Title>
        {/* Only a scope with no questions at all is empty: a first question in flight shows above. */}
        <QueryState
          query={jobs}
          isEmpty={(data) => !data.some(inScope)}
          empty={active ? undefined : t("ask.empty")}
        >
          {(data) => (
            <AnswerList
              courseId={courseId}
              jobs={data.filter((job) => inScope(job) && !isActiveJob(job))}
              lectures={lectures}
            />
          )}
        </QueryState>
      </section>
    </div>
  );
}

/**
 * Finished jobs, newest first, each with the title of the lecture it was limited to.
 *
 * @param props The course, the finished jobs to show and the course's lectures.
 * @returns The list.
 */
function AnswerList({
  courseId,
  jobs,
  lectures,
}: {
  courseId: number;
  jobs: AskJob[];
  lectures: Lecture[];
}) {
  const titles = new Map(lectures.map((lecture) => [lecture.id, lecture.title]));
  return (
    <Stack gap="md">
      {jobs.map((job) => {
        const lectureId = job.input.lecture_id;
        const scopeTitle = typeof lectureId === "number" ? titles.get(lectureId) : undefined;
        return <AskAnswerCard key={job.id} courseId={courseId} job={job} scopeTitle={scopeTitle} />;
      })}
    </Stack>
  );
}
