/**
 * Live progress of an "ask the lecture" job.
 */
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../api/generated";
import type { JobProgress } from "../hooks/useJobEvents";
import { type DescribeStep, JobProgressCard, stepText } from "./JobProgressCard";

/**
 * Word the steps an answer differs in; the shared wording covers the rest.
 *
 * @param step A measured step.
 * @param t Translation function.
 * @returns The step's text.
 */
const describeAskStep: DescribeStep = (step, t) => {
  if (step.type === JOB_EVENT_TYPE.VALIDATOR_RETRY) {
    return t("ask.progress.validatorRetry", { retry: step.retry });
  }
  return stepText(step, t);
};

interface AskProgressProps {
  /** Live progress of the running question. */
  progress: JobProgress;
}

/**
 * Show the measured steps of a question being answered.
 *
 * @param props The question's live progress.
 * @returns The progress card.
 */
export function AskProgress({ progress }: AskProgressProps) {
  const { t } = useTranslation();
  return (
    <JobProgressCard
      progress={progress}
      title={t("ask.progress.title")}
      wordStep={describeAskStep}
    />
  );
}
