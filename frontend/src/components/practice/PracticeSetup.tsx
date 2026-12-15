/**
 * Practice options and a one-line summary of the course totals, shown before a session starts.
 */
import { Button, Group, SegmentedControl, Select, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { AnswerTypeValues } from "../../api/generated";
import type { Lecture, PracticeSummary } from "../../api/types";
import { PERCENT, PRACTICE_COUNTS } from "../../config/constants";
import type { PracticeOptions } from "../../hooks/usePractice";
import { isAnswerType } from "../../lib/guards";

const ALL = "all";

interface PracticeSetupProps {
  options: PracticeOptions;
  onChange: (options: PracticeOptions) => void;
  onStart: () => void;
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
  lectures,
  summary,
}: PracticeSetupProps) {
  const { t } = useTranslation();
  return (
    <Stack gap="lg">
      {summary && (
        <Text size="lg">
          {summary.attempted_questions > 0 && summary.accuracy != null
            ? t("practice.summary", {
                attempted: summary.attempted_questions,
                total: summary.questions,
                accuracy: Math.round(summary.accuracy * PERCENT),
              })
            : t("practice.summaryFresh", { count: summary.questions })}
        </Text>
      )}
      <Stack className="kh-panel-line">
        <Select
          label={t("practice.lecture")}
          value={options.lectureId ? String(options.lectureId) : ALL}
          allowDeselect={false}
          data={[
            { value: ALL, label: t("practice.allLectures") },
            ...lectures.map((lecture) => ({ value: String(lecture.id), label: lecture.title })),
          ]}
          onChange={(value) =>
            onChange({ ...options, lectureId: value && value !== ALL ? Number(value) : null })
          }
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
        <Button onClick={onStart} className="kh-self-start">
          {t("practice.start")}
        </Button>
      </Stack>
    </Stack>
  );
}
