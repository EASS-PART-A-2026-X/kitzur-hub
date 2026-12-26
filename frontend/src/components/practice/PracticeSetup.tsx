/**
 * Practice options and a one-line summary of the course totals, shown before a session starts.
 */
import { Button, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { AnswerTypeValues } from "../../api/generated";
import type { Lecture, PracticeSummary } from "../../api/types";
import { PRACTICE_COUNTS } from "../../config/constants";
import type { PracticeOptions } from "../../hooks/usePractice";
import { isAnswerType } from "../../lib/guards";
import { LectureSelect } from "../LectureSelect";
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
}

/**
 * Let the user pick a lecture, an answer type and a session size.
 *
 * @param props Current options, lectures to choose from, totals and handlers.
 * @returns The setup panel.
 */
export function PracticeSetup({
  options,
  onChange,
  onStart,
  onCreateNew,
  lectures,
  summary,
}: PracticeSetupProps) {
  const { t } = useTranslation();
  return (
    <Stack gap="lg">
      {summary && <PracticeSummaryLine summary={summary} />}
      <Stack className="kh-panel-line">
        <LectureSelect
          label={t("practice.lecture")}
          lectures={lectures}
          value={options.lectureId}
          onChange={(lectureId) => onChange({ ...options, lectureId })}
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
                { value: ALL, label: t("practice.types.all") },
                ...AnswerTypeValues.map((type) => ({
                  value: type,
                  label: t(`practice.types.${type}`),
                })),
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
        <Group gap="sm">
          <Button onClick={onStart}>{t("practice.start")}</Button>
          <Button variant="subtle" onClick={onCreateNew}>
            {t("practice.builder.createNew")}
          </Button>
        </Group>
      </Stack>
    </Stack>
  );
}
