/**
 * Practice options with how many questions stand behind each, shown before a session starts. A
 * lecture without questions offers to create them instead.
 */
import { Button, Stack, Text, UnstyledButton } from "@mantine/core";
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
import { type PillRadioOption, PracticePillRadioGroup } from "./PracticePillRadioGroup";
import { PracticeSummaryLine } from "./PracticeSummaryLine";

/** Value of the "every answer type" pill. */
const ALL = "all";

interface PracticeSetupProps {
  options: PracticeOptions;
  onChange: (options: PracticeOptions) => void;
  onStart: () => void;
  /** Return to the practice hub. */
  onBack: () => void;
  /** Go to the hub with the form that creates questions open. */
  onCreateNew: () => void;
  lectures: Lecture[];
  summary: PracticeSummary | undefined;
  /** Questions per lecture; every choice stays open while they are not known. */
  counts: PracticeLectureCount[] | undefined;
  generation: PracticeGeneration;
}

/**
 * Let the user pick a lecture, an answer type and a session size inside a Night Studio card.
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
  onBack,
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

  const typeOptions: PillRadioOption[] = [
    {
      value: ALL,
      label: t("practice.types.all"),
      count: chosen?.questions,
      disabled: chosen?.questions === 0,
    },
    ...AnswerTypeValues.map((type) => ({
      value: type,
      label: t(`practice.types.${type}`),
      count: chosen?.byType[type],
      disabled: chosen?.byType[type] === 0,
    })),
  ];

  const countOptions: PillRadioOption[] = PRACTICE_COUNTS.map((n) => ({
    value: String(n),
    label: String(n),
    numeric: true,
  }));

  return (
    <Stack gap="lg">
      <div className="kh-practice-setup-head">
        <Text className="kh-builder-intro">{t("practice.setup.intro")}</Text>
        <UnstyledButton className="kh-text-action" onClick={onBack}>
          {t("practice.hub.backToHub")}
        </UnstyledButton>
      </div>
      {summary && <PracticeSummaryLine summary={summary} />}

      <Stack className="kh-practice-panel" gap="lg">
        <LectureSelect
          label={t("practice.lecture")}
          lectures={lectures}
          value={options.lectureId}
          onChange={pickLecture}
          noteOf={counts && noteOf}
          allLabel={t("practice.allLectures")}
        />

        <div className="kh-practice-filters">
          <PracticePillRadioGroup
            label={t("practice.type")}
            value={options.answerType ?? ALL}
            options={typeOptions}
            onChange={(value) => {
              if (value === ALL) onChange({ ...options, answerType: null });
              else if (isAnswerType(value)) onChange({ ...options, answerType: value });
            }}
          />
          <PracticePillRadioGroup
            label={t("practice.count")}
            value={String(options.count)}
            options={countOptions}
            onChange={(value) => onChange({ ...options, count: Number(value) })}
          />
        </div>

        {emptyLecture && (
          <div className="kh-practice-offer">
            <LecturePracticeOffer
              lecture={emptyLecture}
              count={options.count}
              generation={generation}
            />
          </div>
        )}

        <div className="kh-practice-panel-foot">
          {!emptyLecture && (
            <Button disabled={chosen?.questions === 0} onClick={onStart}>
              {t("practice.start")}
            </Button>
          )}
          <UnstyledButton className="kh-text-action" onClick={onCreateNew}>
            {t("practice.setup.createNew")}
          </UnstyledButton>
        </div>
      </Stack>
    </Stack>
  );
}
