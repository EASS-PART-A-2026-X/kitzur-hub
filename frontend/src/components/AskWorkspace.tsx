/**
 * The ask workspace: question composer, live progress of the running job, and past answers.
 */
import { Button, Text, Textarea, VisuallyHidden } from "@mantine/core";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isConflict } from "../api/errors";
import { FieldLimits } from "../api/generated";
import type { AskLectureCreate, Lecture } from "../api/types";
import { ASK_QUESTION_ROWS, KEY } from "../config/constants";
import { useAskComposer } from "../hooks/useAskComposer";
import { useAskHistory, useAskLecture } from "../hooks/useAskLecture";
import { useJobEvents } from "../hooks/useJobEvents";
import { scrollToElement } from "../lib/motion";
import { AskHistory } from "./AskHistory";
import { AskNoLectures } from "./AskNoLectures";
import { AskProgress } from "./AskProgress";
import { LectureSelect } from "./LectureSelect";
import { SaveErrorMessage } from "./SaveErrorMessage";

/** The lectures while they load, one array so nothing derived from it changes between renders. */
const NOT_LOADED: Lecture[] = [];

interface AskWorkspaceProps {
  /** The course questions are asked in. */
  courseId: number;
  /** The course's lectures, for the scope picker and answer titles; undefined while loading. */
  lectures: Lecture[] | undefined;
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
  const history = useAskHistory(courseId, fixedLectureId);
  const ask = useAskLecture(courseId, fixedLectureId);
  const { question, scope, setQuestion, setScope } = useAskComposer({
    courseId,
    lectures: lectures ?? NOT_LOADED,
    fixedLectureId,
    initialLectureId,
  });
  // The server allows one question per course, so any running job blocks, whatever its lecture.
  const active = history.data?.active ?? null;
  const progress = useJobEvents(active?.id ?? null);
  // Keep the just-sent question visible between submit success and the invalidated /jobs refetch.
  const pendingQuestion =
    !active && ask.isSuccess && !history.data?.jobs.some((job) => job.id === ask.data.id)
      ? ask.variables.question
      : null;
  const workingQuestion = active?.input.question ?? pendingQuestion;

  const busy = ask.isPending || active !== null;
  const conflict = isConflict(ask.error);
  const trimmed = question.trim();

  // A "still being answered" refusal is only true until the job that caused it ends.
  const activeId = active?.id ?? null;
  const resetAsk = ask.reset;
  useEffect(() => {
    if (activeId !== null) return resetAsk;
  }, [activeId, resetAsk]);

  // The progress leaves the page with its live region, so the end is told in one that stays.
  // A quick answer is never seen running, so a sent question is followed too.
  const [followedId, setFollowedId] = useState<number | null>(null);
  const currentId = activeId ?? ask.data?.id ?? null;
  if (currentId !== null && currentId !== followedId) setFollowedId(currentId);
  const answered = history.data?.jobs.some((job) => job.id === followedId && job.result !== null);

  const wholeCourseText = lectures?.length === 0 ? "ask.emptyCourse" : "ask.empty";
  const emptyText = fixedLectureId === undefined ? wholeCourseText : "ask.emptyLecture";

  const form = useRef<HTMLFormElement>(null);
  /**
   * Ask a failed question again and show its progress, which appears under the composer.
   *
   * @param body The same question and scope.
   */
  const retry = (body: AskLectureCreate) => {
    ask.mutate(body);
    if (form.current) scrollToElement(form.current);
  };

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
      <VisuallyHidden role="status">{answered && t("ask.ready")}</VisuallyHidden>
      {lectures?.length === 0 && <AskNoLectures courseId={courseId} />}
      <form ref={form} onSubmit={submit} className="kh-ask-form kh-ask-composer">
        <Textarea
          variant="default"
          className="kh-ask-field"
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
              lectures={lectures ?? NOT_LOADED}
              value={scope}
              onChange={setScope}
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
            {t(conflict ? "ask.conflict" : "ask.busy")}
          </Text>
        )}
        {ask.isError && !conflict && (
          <Text component="div" className="kh-error" role="alert">
            <SaveErrorMessage error={ask.error} />
          </Text>
        )}
      </form>

      {workingQuestion && (
        <>
          {fixedLectureId !== undefined &&
            active !== null &&
            active.input.lecture_id !== fixedLectureId && (
              <Text size="sm" c="dimmed">
                {t("ask.activeElsewhere")}
              </Text>
            )}
          <AskProgress question={workingQuestion} progress={active ? progress : null} />
        </>
      )}

      <AskHistory
        courseId={courseId}
        lectures={lectures}
        history={history}
        // Only a scope with no questions at all is empty: a first question in flight shows above.
        empty={active ? undefined : t(emptyText)}
        busy={busy}
        onRetry={retry}
      />
    </div>
  );
}
