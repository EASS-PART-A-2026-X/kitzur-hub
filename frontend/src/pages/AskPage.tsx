/**
 * Course section "ask the lectures": ask a question, follow the job live, read recent answers.
 */
import { Button, Group, Select, Stack, Text, Textarea, Title } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ApiError } from "../api/errors";
import { FieldLimits } from "../api/generated";
import type { AskJob, Lecture } from "../api/types";
import { AskAnswerCard } from "../components/AskAnswerCard";
import { AskProgress } from "../components/AskProgress";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { API_ERROR_KIND, ASK_QUESTION_ROWS, KEY, SEARCH_PARAMS } from "../config/constants";
import { isActiveJob, useAskJobs, useAskLecture } from "../hooks/useAskLecture";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useErrorMessage } from "../hooks/useErrorMessage";
import { useJobEvents } from "../hooks/useJobEvents";
import { useLectures } from "../hooks/useLectures";

/** Select value for "all lectures" (Mantine options need a non-empty value). */
const ALL = "all";

/**
 * The ask page: form, live progress of the running job, and recent answers.
 *
 * Developer note: the running job is found in the job list, not kept in local
 * state, so a page reload (or a second tab) reconnects to its event stream.
 *
 * @returns The page content.
 */
export function AskPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const [params] = useSearchParams();
  const lectures = useLectures(course.id);
  const jobs = useAskJobs(course.id);
  const ask = useAskLecture(course.id);
  const describeError = useErrorMessage();
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const active = jobs.data?.find(isActiveJob) ?? null;
  const progress = useJobEvents(active?.id ?? null);

  const lectureList = lectures.data ?? [];
  const fromUrl = params.get(SEARCH_PARAMS.lecture);
  const scope =
    picked ?? (lectureList.some((l) => String(l.id) === fromUrl) && fromUrl ? fromUrl : ALL);
  const busy = ask.isPending || active !== null;
  // The server allows one question per course at a time (a second tab may have asked).
  const conflict = ask.error instanceof ApiError && ask.error.kind === API_ERROR_KIND.CONFLICT;
  const trimmed = question.trim();

  /**
   * Send the question unless one is already in progress.
   *
   * @param event Form submit event.
   */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || busy) return;
    ask.mutate(
      { question: trimmed, lecture_id: scope === ALL ? null : Number(scope) },
      { onSuccess: () => setQuestion("") },
    );
  };

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.ask")}</PageTitle>
      <form onSubmit={submit} className="kh-ask-form">
        <Stack>
          <Textarea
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
          <Group align="flex-end">
            <Select
              label={t("ask.scope")}
              value={scope}
              allowDeselect={false}
              data={[
                { value: ALL, label: t("ask.allLectures") },
                ...lectureList.map((lecture) => ({
                  value: String(lecture.id),
                  label: lecture.title,
                })),
              ]}
              onChange={setPicked}
              flex={1}
            />
            <Button type="submit" loading={ask.isPending} disabled={!trimmed || busy}>
              {t("ask.submit")}
            </Button>
          </Group>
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
        </Stack>
      </form>

      {active && progress && <AskProgress progress={progress} />}

      <Title order={2} size="h4" className="kh-panel-line">
        {t("ask.recent")}
      </Title>
      {/* Only a course with no questions at all is empty: a first question in flight shows above. */}
      <QueryState query={jobs} empty={active ? undefined : t("ask.empty")}>
        {(data) => <AnswerList courseId={course.id} jobs={data} lectures={lectureList} />}
      </QueryState>
    </div>
  );
}

/**
 * Finished jobs, newest first, each with the title of the lecture it was limited to.
 *
 * @param props The course, jobs from the list and the course's lectures.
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
    <Stack>
      {jobs
        .filter((job) => !isActiveJob(job))
        .map((job) => {
          const lectureId = job.input.lecture_id;
          const scopeTitle = typeof lectureId === "number" ? (titles.get(lectureId) ?? null) : null;
          return (
            <AskAnswerCard key={job.id} courseId={courseId} job={job} scopeTitle={scopeTitle} />
          );
        })}
    </Stack>
  );
}
