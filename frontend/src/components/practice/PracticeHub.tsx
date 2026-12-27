/**
 * Practice hub: summary line, Night Studio mode cards, inline question builder and lecture bank.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Lecture, PracticeLectureCount, PracticeSummary } from "../../api/types";
import type { GeneratePracticeRequest } from "../../hooks/useGeneratePractice";
import { type BuilderForm, practiceLectures } from "../../lib/practice";
import { ExerciseBuilder } from "./ExerciseBuilder";
import { PracticeLectureBank } from "./PracticeLectureBank";
import { PracticeModeCards } from "./PracticeModeCards";
import { PracticeNeedsLecture } from "./PracticeNeedsLecture";
import { PracticeSummaryLine } from "./PracticeSummaryLine";

interface PracticeHubProps {
  courseId: number;
  form: BuilderForm;
  onFormChange: (form: BuilderForm) => void;
  lectures: Lecture[];
  summary?: PracticeSummary;
  counts?: PracticeLectureCount[];
  onPracticeExisting: () => void;
  onPracticeLecture: (lectureId: number) => void;
  onGenerate: (request: GeneratePracticeRequest) => void;
  starting: boolean;
  failed: boolean;
  busy: boolean;
}

/**
 * Course-level practice landing view: two clear action cards (existing practice vs. create new),
 * the progressive builder when opened, and the per-lecture question bank below.
 *
 * @param props Course data, builder form state, generation flags and action handlers.
 * @returns The hub content.
 */
export function PracticeHub({
  courseId,
  form,
  onFormChange,
  lectures,
  summary,
  counts,
  onPracticeExisting,
  onPracticeLecture,
  onGenerate,
  starting,
  failed,
  busy,
}: PracticeHubProps) {
  const { t } = useTranslation();
  const { usable } = practiceLectures(lectures);
  const questionCount = summary?.questions ?? 0;
  const canCreate = usable.length > 0;

  /** Open the inline creation card pre-selected to one lecture. @param lectureId The lecture. */
  const createForLecture = (lectureId: number) =>
    onFormChange({ ...form, expanded: true, lectureId });

  return (
    <Stack className="kh-practice-hub" gap="lg">
      <div className="kh-practice-head">
        <Text className="kh-builder-intro">{t("practice.builder.intro")}</Text>
        {summary && <PracticeSummaryLine summary={summary} />}
      </div>

      <PracticeModeCards
        questionCount={questionCount}
        usableLectureCount={usable.length}
        builderOpen={form.expanded}
        onPracticeExisting={onPracticeExisting}
        onToggleBuilder={() => onFormChange({ ...form, expanded: !form.expanded })}
      />

      {!canCreate && (
        <div className="kh-practice-empty-card">
          <PracticeNeedsLecture courseId={courseId} />
        </div>
      )}

      {!form.expanded && failed && <Text className="kh-error">{t("practice.builder.failed")}</Text>}
      {!form.expanded && busy && <Text className="kh-muted">{t("practice.builder.busy")}</Text>}

      {form.expanded && canCreate && (
        <ExerciseBuilder
          courseId={courseId}
          form={form}
          onFormChange={onFormChange}
          lectures={lectures}
          hasExisting={questionCount > 0}
          onGenerate={onGenerate}
          starting={starting}
          failed={failed}
          busy={busy}
        />
      )}

      {counts !== undefined && (
        <PracticeLectureBank
          lectures={lectures}
          counts={counts}
          onPracticeLecture={onPracticeLecture}
          onCreateForLecture={createForLecture}
          onPracticeGeneral={onPracticeExisting}
        />
      )}
    </Stack>
  );
}
