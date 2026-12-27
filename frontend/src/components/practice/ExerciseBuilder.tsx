/**
 * A practice form that builds with the student: each answered step reveals the next one.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Lecture, PracticeSummary } from "../../api/types";
import { PRACTICE_COUNTS } from "../../config/constants";
import type { GeneratePracticeRequest } from "../../hooks/useGeneratePractice";
import { revealOnMount } from "../../lib/motion";
import { type BuilderForm, practiceLectures } from "../../lib/practice";
import { LectureSelect } from "../LectureSelect";
import { PracticeNeedsLecture } from "./PracticeNeedsLecture";
import { PracticeSummaryLine } from "./PracticeSummaryLine";

interface ExerciseBuilderProps {
  courseId: number;
  /** Kept by the caller, because the builder unmounts while a generation runs. */
  form: BuilderForm;
  onFormChange: (form: BuilderForm) => void;
  lectures: Lecture[];
  /** Inside a lecture page: generate for this lecture and skip the lecture step. */
  fixedLectureId?: number;
  hasExisting: boolean;
  summary?: PracticeSummary;
  onPracticeExisting?: () => void;
  onGenerate: (request: GeneratePracticeRequest) => void;
  starting: boolean;
  failed: boolean;
  busy: boolean;
}

/**
 * Intro, the practice-or-create choice, then lecture, count and "generate".
 *
 * @param props The form, lectures, existing practice, the generate handler and the start state.
 * @returns The builder.
 */
export function ExerciseBuilder({
  courseId,
  form,
  onFormChange,
  lectures,
  fixedLectureId,
  hasExisting,
  summary,
  onPracticeExisting,
  onGenerate,
  starting,
  failed,
  busy,
}: ExerciseBuilderProps) {
  const { t } = useTranslation();
  // Steps already open on mount are where the page is: only a step opened by a click is revealed.
  const [opened] = useState(form);
  const { usable, newest } = practiceLectures(lectures);
  const lectureId = fixedLectureId ?? form.lectureId ?? newest;
  const { count } = form;
  // Without a transcript there is nothing to write questions from, so the reason shows at once.
  const canCreate = lectureId !== null;
  const canPractice = hasExisting && onPracticeExisting !== undefined;

  return (
    <Stack className="kh-builder" gap="lg">
      <Text className="kh-builder-intro">{t("practice.builder.intro")}</Text>
      {summary && <PracticeSummaryLine summary={summary} />}
      {(canPractice || (canCreate && !form.expanded)) && (
        <Group gap="sm">
          {canPractice && (
            <Button variant={form.expanded ? "default" : "filled"} onClick={onPracticeExisting}>
              {t("practice.builder.practiceExisting")}
            </Button>
          )}
          {canCreate && !form.expanded && (
            <Button
              variant={canPractice ? "default" : "filled"}
              size={hasExisting ? "sm" : "md"}
              onClick={() => onFormChange({ ...form, expanded: true })}
            >
              {t("practice.builder.createNew")}
            </Button>
          )}
        </Group>
      )}

      {!canCreate && <PracticeNeedsLecture courseId={courseId} />}

      {form.expanded && lectureId !== null && (
        <section className="kh-builder-step" ref={opened.expanded ? undefined : revealOnMount}>
          {fixedLectureId === undefined && (
            <LectureSelect
              label={t("practice.builder.stepLecture")}
              lectures={usable}
              value={lectureId}
              onChange={(id) => onFormChange({ ...form, lectureId: id })}
            />
          )}
          <Text fw={600} className="kh-builder-question">
            {t("practice.builder.stepCount")}
          </Text>
          <div className="kh-builder-counts">
            {PRACTICE_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                className="kh-builder-count"
                aria-pressed={count === n}
                onClick={() => onFormChange({ ...form, count: n })}
              >
                {n}
              </button>
            ))}
          </div>
        </section>
      )}

      {form.expanded && lectureId !== null && count !== null && (
        <section
          className="kh-builder-step"
          ref={opened.count === null ? revealOnMount : undefined}
        >
          <Button
            size="lg"
            className="kh-self-start"
            loading={starting}
            onClick={() => onGenerate({ lecture_id: lectureId, count })}
          >
            {t("practice.builder.generate")}
          </Button>
        </section>
      )}

      {failed && <Text className="kh-error">{t("practice.builder.failed")}</Text>}
      {busy && <Text className="kh-muted">{t("practice.builder.busy")}</Text>}
    </Stack>
  );
}
