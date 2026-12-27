/**
 * Practice options with how many questions stand behind each, shown before a session starts. A
 * lecture without questions offers to create them instead.
 */
import { Button, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { AnswerTypeValues } from "../../api/generated";
import type { Lecture, PracticeLectureCount, PracticeSummary } from "../../api/types";
import { PRACTICE_COUNTS } from "../../config/constants";
import type { PracticeGeneration } from "../../hooks/useGeneratePractice";
import type { PracticeOptions } from "../../hooks/usePractice";
import { isAnswerType } from "../../lib/guards";
import { questionCounts } from "../../lib/practiceCounts";
import { LectureSelect } from "../LectureSelect";
import { LecturePracticeOffer } from "./LecturePracticeOffer";
import { PracticeSummaryLine } from "./PracticeSummaryLine";

/** Value of the "every answer type" segment. */
const ALL = "all";

interface PracticeSetupProps {
  options: PracticeOptions;
  onChange: (options: PracticeOptions) => void;
  onStart: () => void;
  /** Go to the builder of new questions. */
  onCreateNew: () => void;
  lectures: Lecture[];
  summary: PracticeSummary | undefined;
  /** Questions per lecture; every choice stays open while they are not known. */
  counts: PracticeLectureCount[] | undefined;
  generation: PracticeGeneration;
}

/**
 * Let the user pick a lecture, an answer type and a session size.
 *
 * Developer note: a lecture without questions can still be chosen when it has a transcript, because
 * choosing it is how the student gets the offer to create its questions.
 *
 * @param props Current options, lectures to choose from, totals, counts and handlers.
 * @returns The setup panel.
 */
export function PracticeSetup({
  options,
  onChange,
  onStart,
  onCreateNew,
  lectures,
  summary,
  counts,
  generation,
}: PracticeSetupProps) {
  const { t } = useTranslation();
  const chosen = counts && questionCounts(counts, options.lectureId);
  const emptyLecture =
    chosen?.questions === 0 ? lectures.find(({ id }) => id === options.lectureId) : undefined;

  /** How many questions a lecture has, and whether choosing it leads anywhere. @param id The lecture. */
  const noteOf = (id: number | null) => {
    const count = questionCounts(counts ?? [], id).questions;
    const lecture = lectures.find((item) => item.id === id);
    return {
      text: t("practice.optionCount", { count }),
      disabled: count === 0 && lecture?.segment_count === 0,
    };
  };

  /** Choose a lecture, dropping an answer type it has no questions of. @param lectureId The choice. */
  const pickLecture = (lectureId: number | null) => {
    const { answerType } = options;
    const keeps =
      answerType === null || !counts || questionCounts(counts, lectureId).byType[answerType] > 0;
    onChange({ ...options, lectureId, answerType: keeps ? answerType : null });
  };

  /**
   * One answer type segment, closed when no question has it.
   *
   * @param value The segment's value.
   * @param label Its name.
   * @param count How many questions it has, when known.
   * @returns The segment.
   */
  const typeSegment = (value: string, label: string, count: number | undefined) => ({
    value,
    disabled: count === 0,
    label: (
      <span className="kh-type-option">
        <span>{label}</span>
        {count !== undefined && <span className="kh-figures">{count}</span>}
      </span>
    ),
  });

  return (
    <Stack gap="lg">
      {summary && <PracticeSummaryLine summary={summary} />}
      <Stack className="kh-panel-line">
        <LectureSelect
          label={t("practice.lecture")}
          lectures={lectures}
          value={options.lectureId}
          onChange={pickLecture}
          noteOf={counts && noteOf}
          allLabel={t("practice.allLectures")}
        />
        <Group align="flex-end" gap="lg">
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {t("practice.type")}
            </Text>
            <SegmentedControl
              aria-label={t("practice.type")}
              value={options.answerType ?? ALL}
              onChange={(value) => {
                if (value === ALL) onChange({ ...options, answerType: null });
                else if (isAnswerType(value)) onChange({ ...options, answerType: value });
              }}
              data={[
                typeSegment(ALL, t("practice.types.all"), chosen?.questions),
                ...AnswerTypeValues.map((type) =>
                  typeSegment(type, t(`practice.types.${type}`), chosen?.byType[type]),
                ),
              ]}
            />
          </Stack>
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {t("practice.count")}
            </Text>
            <SegmentedControl
              aria-label={t("practice.count")}
              value={String(options.count)}
              onChange={(value) => onChange({ ...options, count: Number(value) })}
              data={PRACTICE_COUNTS.map((n) => ({ value: String(n), label: String(n) }))}
            />
          </Stack>
        </Group>
        {emptyLecture && (
          <LecturePracticeOffer
            lecture={emptyLecture}
            count={options.count}
            generation={generation}
          />
        )}
        <Group gap="sm">
          {!emptyLecture && (
            <Button disabled={chosen?.questions === 0} onClick={onStart}>
              {t("practice.start")}
            </Button>
          )}
          <Button variant="subtle" onClick={onCreateNew}>
            {t("practice.builder.createNew")}
          </Button>
        </Group>
      </Stack>
    </Stack>
  );
}
