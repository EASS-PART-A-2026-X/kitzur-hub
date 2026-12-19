/**
 * Live progress of a mock exam generation, built only from its measured job events, or the
 * line that says the newest generation failed.
 */
import { Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../../api/generated";
import type { JobProgress, JobStep } from "../../hooks/useJobEvents";
import { dirOf } from "../../lib/text";
import { BRAND_LOADER_SIZE, BrandLoader } from "../BrandLoader";
import { stepText } from "../JobProgressCard";

/** What the generation's steps add up to. */
interface GenerationFacts {
  /** The question being written, or null before the first one starts. */
  current: Extract<JobStep, { type: typeof JOB_EVENT_TYPE.QUESTION_STARTED }> | null;
  verified: number;
  retried: number;
  dropped: number;
  /** The newest step, for the line shown before the first question starts. */
  last: JobStep | null;
}

/**
 * Add up the steps of the current attempt.
 *
 * @param steps The attempt's steps, oldest first.
 * @returns The current question and the counts.
 */
function summarize(steps: JobStep[]): GenerationFacts {
  const facts: GenerationFacts = {
    current: null,
    verified: 0,
    retried: 0,
    dropped: 0,
    last: steps.at(-1) ?? null,
  };
  for (const step of steps) {
    if (step.type === JOB_EVENT_TYPE.QUESTION_STARTED) facts.current = step;
    else if (step.type === JOB_EVENT_TYPE.QUESTION_VERIFIED) facts.verified += 1;
    else if (step.type === JOB_EVENT_TYPE.QUESTION_RETRIED) facts.retried += 1;
    else if (step.type === JOB_EVENT_TYPE.QUESTION_DROPPED) facts.dropped += 1;
  }
  return facts;
}

/** Step events that always surface, even after question generation has started. */
const RETRY_EVENT_TYPES: readonly JobStep["type"][] = [
  JOB_EVENT_TYPE.RETRY_SCHEDULED,
  JOB_EVENT_TYPE.LEASE_EXPIRED,
];

interface MockExamGenerateProgressProps {
  /** Live progress of the running generation, or null when none runs. */
  progress: JobProgress | null;
  /** True when the newest generation failed. */
  failed: boolean;
}

/**
 * The question being written, its topic and the verified, retried and dropped counts. No bar
 * or timer: how long a model call takes is unknown, so only what happened is shown.
 *
 * @param props The progress and whether the newest generation failed.
 * @returns The progress card, the failure line, or nothing.
 */
export function MockExamGenerateProgress({ progress, failed }: MockExamGenerateProgressProps) {
  const { t } = useTranslation();
  if (!progress) {
    return failed ? (
      <Text role="alert" className="kh-error">
        {t("exams.mock.progress.failed")}
      </Text>
    ) : null;
  }
  const { current, verified, retried, dropped, last } = summarize(progress.steps);
  const showLastStep = last !== null && (!current || RETRY_EVENT_TYPES.includes(last.type));
  return (
    <section className="kh-answer kh-generate" aria-live="polite" data-testid="mock-progress">
      <Group gap="xs">
        <BrandLoader size={BRAND_LOADER_SIZE.SM} />
        <Text fw={500}>{t("exams.mock.progress.title")}</Text>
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
      {current && (
        <>
          <Text className="kh-generate-count kh-figures">
            {t("exams.mock.progress.question", { index: current.index, total: current.total })}
          </Text>
          <Text dir={dirOf(current.topic)}>{current.topic}</Text>
        </>
      )}
      {showLastStep && <Text className="kh-muted">{stepText(last, t)}</Text>}
      <p className="kh-facts kh-muted">
        <span>{t("exams.mock.progress.verified", { count: verified })}</span>
        {retried > 0 && <span>{t("exams.mock.progress.retried", { count: retried })}</span>}
        {dropped > 0 && <span>{t("exams.mock.progress.dropped", { count: dropped })}</span>}
      </p>
    </section>
  );
}
