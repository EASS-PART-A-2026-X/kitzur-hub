/**
 * The centered state shown in place of the exercise builder while new practice is generated.
 */
import { Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { JOB_EVENT_TYPE } from "../../api/generated";
import type { JobProgress } from "../../hooks/useJobEvents";
import { BRAND_LOADER_SIZE, BrandLoader } from "../BrandLoader";

/**
 * How many characters the model has streamed so far, from the newest count step.
 *
 * @param progress Live job progress, or null before the job is known.
 * @returns The character count, or null when none arrived yet.
 */
function streamedChars(progress: JobProgress | null): number | null {
  const steps = progress?.steps ?? [];
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (step?.type === JOB_EVENT_TYPE.CHARS_RECEIVED) return step.chars;
  }
  return null;
}

/**
 * Brand loader with a title and a live line about the generation.
 *
 * @param props The live job progress.
 * @returns The generating view.
 */
export function ExerciseGeneratingView({ progress }: { progress: JobProgress | null }) {
  const { t } = useTranslation();
  const chars = streamedChars(progress);
  return (
    <section className="kh-gen-view" aria-live="polite" data-testid="practice-generating">
      <BrandLoader size={BRAND_LOADER_SIZE.LG} />
      <Title order={3}>{t("practice.builder.generatingTitle")}</Title>
      <Text className="kh-muted kh-gen-line">
        {chars === null
          ? t("practice.builder.generatingBody")
          : t("jobs.progress.chars", { count: chars })}
      </Text>
    </section>
  );
}
