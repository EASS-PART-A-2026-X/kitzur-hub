/**
 * Progressive practice builder: minimal card for creating new multiple-choice questions from a
 * lecture, used both inline on the Practice hub and inside a lecture's exercise tab.
 */
import { Button, Stack, Text } from "@mantine/core";
import { IconSparkles } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Lecture } from "../../api/types";
import { ICON_SIZE, PRACTICE_COUNTS } from "../../config/constants";
import type { GeneratePracticeRequest } from "../../hooks/useGeneratePractice";
import { revealOnMount } from "../../lib/motion";
import { type BuilderForm, practiceLectures } from "../../lib/practice";
import { LectureSelect } from "../LectureSelect";
import { PracticeNeedsLecture } from "./PracticeNeedsLecture";

interface ExerciseBuilderProps {
  courseId: number;
  /** Kept by the caller, because the builder unmounts while a generation runs. */
  form: BuilderForm;
  onFormChange: (form: BuilderForm) => void;
  lectures: Lecture[];
  /** Inside a lecture page: generate for this lecture and skip the lecture step. */
  fixedLectureId?: number;
  hasExisting: boolean;
  onGenerate: (request: GeneratePracticeRequest) => void;
  starting: boolean;
  failed: boolean;
  busy: boolean;
}

/**
 * Minimal Night Studio card for building new practice questions: either a compact collapsed prompt
 * (on an empty lecture exercise tab) or the lecture picker, tactile count pills and generate button.
 *
 * @param props The form state, lectures, generation flags and submit handler.
 * @returns The minimal builder card.
 */
export function ExerciseBuilder({
  courseId,
  form,
  onFormChange,
  lectures,
  fixedLectureId,
  hasExisting,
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
  const canCreate = lectureId !== null;
  const isLectureMode = fixedLectureId !== undefined;

  if (!canCreate) {
    return (
      <div className="kh-practice-empty-card">
        <PracticeNeedsLecture courseId={courseId} />
      </div>
    );
  }

  if (!form.expanded) {
    return (
      <div className="kh-builder-minimal">
        <Text className="kh-builder-intro">{t("practice.builder.intro")}</Text>
        <Button
          variant={hasExisting ? "default" : "filled"}
          leftSection={<IconSparkles size={ICON_SIZE.TEXT} aria-hidden />}
          className="kh-self-start"
          onClick={() => onFormChange({ ...form, expanded: true })}
        >
          {t("practice.builder.createNew")}
        </Button>
        {failed && <Text className="kh-error">{t("practice.builder.failed")}</Text>}
        {busy && <Text className="kh-muted">{t("practice.builder.busy")}</Text>}
      </div>
    );
  }

  return (
    <Stack
      className={isLectureMode ? "kh-builder-card kh-builder-compact" : "kh-builder-card"}
      gap="md"
      ref={opened.expanded ? undefined : revealOnMount}
    >
      {!isLectureMode && (
        <LectureSelect
          label={t("practice.builder.stepLecture")}
          lectures={usable}
          value={lectureId}
          onChange={(id) => onFormChange({ ...form, lectureId: id })}
        />
      )}

      <div className="kh-builder-step">
        <Text fw={600} className="kh-builder-question">
          {t("practice.builder.stepCount")}
        </Text>
        <div className="kh-builder-counts">
          {PRACTICE_COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              className="kh-builder-count kh-figures"
              aria-pressed={count === n}
              onClick={() => onFormChange({ ...form, count: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {count !== null && (
        <div className="kh-builder-action" ref={opened.count === null ? revealOnMount : undefined}>
          <Button
            className="kh-self-start"
            loading={starting}
            onClick={() => onGenerate({ lecture_id: lectureId, count })}
          >
            {t("practice.builder.generate")}
          </Button>
        </div>
      )}

      {failed && <Text className="kh-error">{t("practice.builder.failed")}</Text>}
      {busy && <Text className="kh-muted">{t("practice.builder.busy")}</Text>}
    </Stack>
  );
}
