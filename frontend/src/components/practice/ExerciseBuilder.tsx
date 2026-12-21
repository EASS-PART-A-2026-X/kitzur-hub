/**
 * A practice form that builds with the student: each answered step reveals the next one.
 */
import { Button, Group, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnswerTypeValues } from "../../api/generated";
import type { AnswerType, Lecture, PracticeSummary } from "../../api/types";
import { PRACTICE_COUNTS } from "../../config/constants";
import type { GeneratePracticeRequest } from "../../hooks/useGeneratePractice";
import { revealOnMount } from "../../lib/motion";
import { PracticeSummaryLine } from "./PracticeSummaryLine";

/** Select value for "every lecture of the course". */
const ALL = "all";

interface ExerciseBuilderProps {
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
  /** Open the steps at once instead of behind the "create new" button. */
  initiallyExpanded?: boolean;
}

/**
 * Add or remove one answer type from the chosen set, keeping the display order.
 *
 * @param chosen The types chosen so far.
 * @param type The type clicked.
 * @returns The new set.
 */
function toggleType(chosen: AnswerType[], type: AnswerType): AnswerType[] {
  const next = chosen.includes(type) ? chosen.filter((t) => t !== type) : [...chosen, type];
  return AnswerTypeValues.filter((t) => next.includes(t));
}

/**
 * Intro, the practice-or-create choice, then lecture, question types, count and "generate".
 *
 * @param props Lectures, existing practice, the generate handler and the start state.
 * @returns The builder.
 */
export function ExerciseBuilder({
  lectures,
  fixedLectureId,
  hasExisting,
  summary,
  onPracticeExisting,
  onGenerate,
  starting,
  failed,
  busy,
  initiallyExpanded = false,
}: ExerciseBuilderProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [lectureId, setLectureId] = useState<number | null>(fixedLectureId ?? null);
  const [types, setTypes] = useState<AnswerType[]>([]);
  const [count, setCount] = useState<number | null>(null);

  return (
    <Stack className="kh-builder" gap="lg">
      <Text className="kh-builder-intro">{t("practice.builder.intro")}</Text>
      {summary && <PracticeSummaryLine summary={summary} />}
      {!expanded && (
        <Group gap="sm">
          {hasExisting && onPracticeExisting && (
            <Button onClick={onPracticeExisting}>{t("practice.builder.practiceExisting")}</Button>
          )}
          <Button
            variant={hasExisting && onPracticeExisting ? "default" : "filled"}
            size={hasExisting ? "sm" : "md"}
            onClick={() => setExpanded(true)}
          >
            {t("practice.builder.createNew")}
          </Button>
        </Group>
      )}

      {expanded && (
        // Opened on mount, the first step is where the page already is: only a click reveals it.
        <section className="kh-builder-step" ref={initiallyExpanded ? undefined : revealOnMount}>
          {fixedLectureId === undefined && (
            <Select
              label={t("practice.builder.stepLecture")}
              value={lectureId === null ? ALL : String(lectureId)}
              allowDeselect={false}
              data={[
                { value: ALL, label: t("practice.allLectures") },
                ...lectures.map((lecture) => ({ value: String(lecture.id), label: lecture.title })),
              ]}
              onChange={(value) => setLectureId(value && value !== ALL ? Number(value) : null)}
            />
          )}
          <Text fw={600} className="kh-builder-question">
            {t("practice.builder.stepTypes")}
          </Text>
          <div className="kh-builder-options">
            {AnswerTypeValues.map((type) => (
              <button
                key={type}
                type="button"
                className="kh-builder-option"
                aria-pressed={types.includes(type)}
                onClick={() => setTypes((chosen) => toggleType(chosen, type))}
              >
                {t(`practice.types.${type}`)}
              </button>
            ))}
          </div>
        </section>
      )}

      {expanded && types.length > 0 && (
        <section className="kh-builder-step" ref={revealOnMount}>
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
                onClick={() => setCount(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </section>
      )}

      {expanded && types.length > 0 && count !== null && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Button
            size="lg"
            className="kh-self-start"
            loading={starting}
            onClick={() => onGenerate({ lecture_id: lectureId, answer_types: types, count })}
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
