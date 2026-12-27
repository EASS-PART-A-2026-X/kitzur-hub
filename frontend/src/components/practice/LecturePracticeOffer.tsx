/**
 * One-button way to create practice for a lecture that has no questions yet.
 */
import { Button, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Lecture } from "../../api/types";
import type { PracticeGeneration } from "../../hooks/useGeneratePractice";
import { dirOf } from "../../lib/text";

interface LecturePracticeOfferProps {
  lecture: Lecture;
  /** How many questions to create. */
  count: number;
  generation: PracticeGeneration;
}

/**
 * Say that the lecture has no questions and offer to write some from it.
 *
 * @param props The lecture, the number of questions and the course's generation.
 * @returns The offer, without its button when there is no transcript to write from.
 */
export function LecturePracticeOffer({ lecture, count, generation }: LecturePracticeOfferProps) {
  const { t } = useTranslation();
  const canCreate = lecture.segment_count > 0;
  return (
    <Stack gap="sm" align="flex-start">
      <Text fw={600} dir={dirOf(lecture.title)}>
        {lecture.title}
      </Text>
      <Text>{t(canCreate ? "practice.empty.lecture" : "practice.empty.noTranscript")}</Text>
      {canCreate && (
        <Button
          loading={generation.starting}
          onClick={() => generation.generate({ lecture_id: lecture.id, count })}
        >
          {t("practice.empty.create", { count })}
        </Button>
      )}
      {generation.failed && generation.lectureId === lecture.id && (
        <Text className="kh-error">{t("practice.builder.failed")}</Text>
      )}
      {generation.busy && <Text className="kh-muted">{t("practice.builder.busy")}</Text>}
    </Stack>
  );
}
