/**
 * Live progress of an "ask the lecture" job.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../api/generated";
import type { JobProgress } from "../hooks/useJobEvents";
import { dirOf } from "../lib/text";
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
  /** The question currently being answered, kept visible above the live progress. */
  question: string;
  /** Live progress of the running question, or null before the job stream attaches. */
  progress: JobProgress | null;
}

/**
 * Show the active question above the measured steps of its answer being prepared.
 *
 * @param props The active question and its live progress.
 * @returns The working question card with live progress.
 */
export function AskProgress({ question, progress }: AskProgressProps) {
  const { t } = useTranslation();
  return (
    <article className="kh-ask-card kh-ask-working">
      <Stack gap="sm">
        <Text fw={600} dir={dirOf(question)}>
          {question}
        </Text>
        {progress && (
          <JobProgressCard
            progress={progress}
            title={t("ask.progress.title")}
            wordStep={describeAskStep}
          />
        )}
      </Stack>
    </article>
  );
}
