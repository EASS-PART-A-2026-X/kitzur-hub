/**
 * Live progress of any background job, built only from measured job events.
 */
import { Group, Stack, Text } from "@mantine/core";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../api/generated";
import type { JobProgress, JobStep } from "../hooks/useJobEvents";
import { BRAND_LOADER_SIZE, BrandLoader } from "./BrandLoader";

/** Translation function. */
type Translate = TFunction<"translation", undefined>;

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
      return t("jobs.progress.queued", { position: step.position });
    case JOB_EVENT_TYPE.ATTEMPT_STARTED:
      return t("jobs.progress.attemptStarted");
    case JOB_EVENT_TYPE.SEGMENTS_RETRIEVED:
      return step.segments === 0
        ? t("jobs.progress.noSegments")
        : t("jobs.progress.segments", { segments: step.segments, lectures: step.lectures });
    case JOB_EVENT_TYPE.AI_REQUEST_SENT:
      return t(`jobs.progress.request.${step.mode}`);
    case JOB_EVENT_TYPE.CHARS_RECEIVED:
      return t("jobs.progress.chars", { count: step.chars });
    case JOB_EVENT_TYPE.VALIDATOR_RETRY:
      return t("jobs.progress.validatorRetry", { retry: step.retry });
    case JOB_EVENT_TYPE.RETRY_SCHEDULED:
      return t("jobs.progress.retryScheduled");
    case JOB_EVENT_TYPE.LEASE_EXPIRED:
      return t("jobs.progress.leaseExpired");
    case JOB_EVENT_TYPE.MATERIALS_LOADED:
      return t("jobs.progress.materialsLoaded", { count: step.exams });
    case JOB_EVENT_TYPE.EXAM_PLAN_BUILT:
      return t("jobs.progress.examPlanBuilt", { count: step.total_questions });
    case JOB_EVENT_TYPE.QUESTION_STARTED:
      return t("jobs.progress.questionStarted", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.QUESTION_RETRIED:
      return t("jobs.progress.questionRetried", { index: step.index });
    case JOB_EVENT_TYPE.QUESTION_VERIFIED:
      return t("jobs.progress.questionVerified", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.QUESTION_DROPPED:
      return t("jobs.progress.questionDropped", { index: step.index });
    case JOB_EVENT_TYPE.RADAR_SCANNED:
      return t("jobs.progress.radarScanned", {
        segments: step.segments,
        candidates: step.candidates,
      });
    case JOB_EVENT_TYPE.RADAR_CLASSIFIED:
      return t("jobs.progress.radarClassified", {
        candidates: step.candidates,
        hits: step.hits,
      });
    case JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT:
      return t("jobs.progress.summaryPlanBuilt", {
        chunks: step.total_chunks,
        segments: step.segments,
      });
    case JOB_EVENT_TYPE.CHUNK_STARTED:
      return t("jobs.progress.chunkStarted", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.CHUNK_SUMMARIZED:
      return t("jobs.progress.chunkSummarized", { index: step.index, total: step.total });
    case JOB_EVENT_TYPE.SUMMARY_WRITTEN:
      return t("jobs.progress.summaryWritten", { sections: step.sections, terms: step.terms });
    case JOB_EVENT_TYPE.CARDS_WRITTEN:
      return t("jobs.progress.cardsWritten", { count: step.cards });
    case JOB_EVENT_TYPE.TASKS_EXTRACTED:
      return t("jobs.progress.tasksExtracted", {
        candidates: step.candidates,
        tasks: step.tasks,
      });
  }
}

interface JobProgressCardProps {
  progress: JobProgress;
  /** The card's heading, naming what the job produces. */
  title: string;
  /** How a step reads; the shared wording when not given. */
  wordStep?: DescribeStep;
}

/**
 * Card listing the steps of the job's current attempt. No percentages: the
 * duration of a model call is unknown, so only facts that happened are shown.
 *
 * @param props The job's live progress, its heading and optionally its step wording.
 * @returns The card.
 */
export function JobProgressCard({ progress, title, wordStep = stepText }: JobProgressCardProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-answer" aria-live="polite" data-testid="job-progress">
      <Stack gap="xs">
        <Group gap="xs">
          <BrandLoader size={BRAND_LOADER_SIZE.SM} />
          <Text fw={500}>{title}</Text>
          {progress.attempt > 1 && (
            <Text size="sm" className="kh-muted">
              {t("jobs.progress.attempt", { attempt: progress.attempt })}
            </Text>
          )}
        </Group>
        {progress.attempt > 1 && (
          <Text size="sm" className="kh-error">
            {t("jobs.progress.retryNote")}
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
