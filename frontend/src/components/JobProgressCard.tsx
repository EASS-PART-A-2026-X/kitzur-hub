/**
 * Live progress of an "ask the lecture" job, built only from measured job events.
 */
import { Group, Loader, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ANSWER_MODE, JOB_EVENT_TYPE } from "../api/generated";
import type { JobProgress, JobStep } from "../hooks/useAskLecture";

/** Translation function. */
type Translate = ReturnType<typeof useTranslation>["t"];

/** Turns one measured step into a line of text. */
export type DescribeStep = (step: JobStep, t: Translate) => string;

/**
 * One line of text per step, in the current language.
 *
 * @param step A measured step.
 * @param t Translation function.
 * @returns The step's text.
 */
export function stepText(step: JobStep, t: Translate): string {
  switch (step.type) {
    case JOB_EVENT_TYPE.QUEUED:
      return t("ask.progress.queued", { position: step.position });
    case JOB_EVENT_TYPE.ATTEMPT_STARTED:
      return t("ask.progress.attempt_started");
    case JOB_EVENT_TYPE.SEGMENTS_RETRIEVED:
      return step.segments === 0
        ? t("ask.progress.noSegments")
        : t("ask.progress.segments", { segments: step.segments, lectures: step.lectures });
    case JOB_EVENT_TYPE.AI_REQUEST_SENT:
      return t(
        step.mode === ANSWER_MODE.GENERAL
          ? "ask.progress.requestGeneral"
          : "ask.progress.requestLecture",
      );
    case JOB_EVENT_TYPE.CHARS_RECEIVED:
      return t("ask.progress.chars", { count: step.chars });
    case JOB_EVENT_TYPE.VALIDATOR_RETRY:
      return t("ask.progress.validatorRetry", { retry: step.retry });
    case JOB_EVENT_TYPE.RETRY_SCHEDULED:
      return t("ask.progress.retryScheduled");
    case JOB_EVENT_TYPE.LEASE_EXPIRED:
      return t("ask.progress.leaseExpired");
    case JOB_EVENT_TYPE.MATERIALS_LOADED:
      return t("ask.progress.materialsLoaded", { count: step.exams });
    case JOB_EVENT_TYPE.EXAM_PLAN_BUILT:
      return t("ask.progress.examPlanBuilt", { total: step.total_questions });
    case JOB_EVENT_TYPE.QUESTION_STARTED:
      return t("ask.progress.questionStarted", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.QUESTION_RETRIED:
      return t("ask.progress.questionRetried", { index: step.index });
    case JOB_EVENT_TYPE.QUESTION_VERIFIED:
      return t("ask.progress.questionVerified", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.QUESTION_DROPPED:
      return t("ask.progress.questionDropped", { index: step.index });
  }
}

interface JobProgressCardProps {
  progress: JobProgress;
  /** The card's heading; the ask page's when not given. */
  title?: string;
  /** How a step reads; the ask page's wording when not given. */
  wordStep?: DescribeStep;
}

/**
 * Card listing the steps of the job's current attempt. No percentages: the
 * duration of a model call is unknown, so only facts that happened are shown.
 *
 * @param props The job's live progress, and optionally its heading and step wording.
 * @returns The card.
 */
export function JobProgressCard({ progress, title, wordStep = stepText }: JobProgressCardProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-answer" aria-live="polite" data-testid="job-progress">
      <Stack gap="xs">
        <Group gap="xs">
          <Loader size="xs" />
          <Text fw={500}>{title ?? t("ask.progress.title")}</Text>
          {progress.attempt > 1 && (
            <Text size="sm" className="kh-muted">
              {t("ask.progress.attempt", { attempt: progress.attempt })}
            </Text>
          )}
        </Group>
        {progress.attempt > 1 && (
          <Text size="sm" className="kh-error">
            {t("ask.progress.retryNote")}
          </Text>
        )}
        <Stack gap={4} component="ol" m={0} ps="md">
          {progress.steps.map((step, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps only grow within an attempt, so a position never changes meaning
            <Text key={`${step.type}-${index}`} component="li" size="sm" c="dimmed">
              {wordStep(step, t)}
            </Text>
          ))}
        </Stack>
      </Stack>
    </section>
  );
}
