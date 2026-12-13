/**
 * Live progress of an "ask the lecture" job, built only from measured job events.
 */
import { Group, Loader, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { JobProgress, JobStep } from "../hooks/useAskLecture";

/**
 * One line of text per step, in the current language.
 *
 * @param step A measured step.
 * @param t Translation function.
 * @returns The step's text.
 */
function stepText(step: JobStep, t: ReturnType<typeof useTranslation>["t"]): string {
  switch (step.type) {
    case "queued":
      return t("ask.progress.queued", { position: step.position });
    case "attempt_started":
      return t("ask.progress.attempt_started");
    case "segments_retrieved":
      return step.segments === 0
        ? t("ask.progress.noSegments")
        : t("ask.progress.segments", { segments: step.segments, lectures: step.lectures });
    case "ai_request_sent":
      return t(
        step.mode === "general" ? "ask.progress.requestGeneral" : "ask.progress.requestLecture",
      );
    case "chars_received":
      return t("ask.progress.chars", { count: step.chars });
    case "validator_retry":
      return t("ask.progress.validatorRetry", { retry: step.retry });
    case "retry_scheduled":
      return t("ask.progress.retryScheduled");
    case "lease_expired":
      return t("ask.progress.leaseExpired");
  }
}

/**
 * Card listing the steps of the job's current attempt. No percentages: the
 * duration of a model call is unknown, so only facts that happened are shown.
 *
 * @param props The job's live progress.
 * @returns The card.
 */
export function JobProgressCard({ progress }: { progress: JobProgress }) {
  const { t } = useTranslation();
  return (
    <section className="kh-answer" aria-live="polite" data-testid="job-progress">
      <Stack gap="xs">
        <Group gap="xs">
          <Loader size="xs" />
          <Text fw={500}>{t("ask.progress.title")}</Text>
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
              {stepText(step, t)}
            </Text>
          ))}
        </Stack>
      </Stack>
    </section>
  );
}
