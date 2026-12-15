/**
 * Live progress of a template extraction, or the reason the last one failed.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../../api/generated";
import type { JobProgress } from "../../hooks/useAskLecture";
import { type DescribeStep, JobProgressCard, stepText } from "../JobProgressCard";

/**
 * Word the steps an extraction differs in; the shared wording covers the rest.
 *
 * @param step A measured step.
 * @param t Translation function.
 * @returns The step's text.
 */
const describeExtractStep: DescribeStep = (step, t) => {
  if (step.type === JOB_EVENT_TYPE.AI_REQUEST_SENT) return t("exams.progress.request");
  if (step.type === JOB_EVENT_TYPE.VALIDATOR_RETRY) {
    return t("exams.progress.validatorRetry", { retry: step.retry });
  }
  return stepText(step, t);
};

interface TemplateExtractProgressProps {
  /** Live progress of the running extraction, or null when none runs. */
  progress: JobProgress | null;
  /** True when the newest extraction failed after the template was last saved. */
  failed: boolean;
}

/**
 * Show the measured steps of a running extraction, or a calm failure line.
 *
 * @param props The progress and whether the last extraction failed.
 * @returns The progress card, the failure line, or nothing.
 */
export function TemplateExtractProgress({ progress, failed }: TemplateExtractProgressProps) {
  const { t } = useTranslation();
  if (progress) {
    return (
      <JobProgressCard
        progress={progress}
        title={t("exams.progress.title")}
        wordStep={describeExtractStep}
      />
    );
  }
  if (!failed) return null;
  return (
    <Text role="alert" className="kh-error">
      {t("exams.progress.failed")}
    </Text>
  );
}
