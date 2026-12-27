/**
 * What a practice round shows when no question matches it.
 */
import { Stack, Text, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Lecture } from "../../api/types";
import type { PracticeGeneration } from "../../hooks/useGeneratePractice";
import { LecturePracticeOffer } from "./LecturePracticeOffer";

interface PracticeEmptyRoundProps {
  /** The lecture the round was limited to, when that lecture has no questions at all. */
  lecture: Lecture | undefined;
  count: number;
  generation: PracticeGeneration;
  onExit: () => void;
}

/**
 * Offer to create the lecture's first questions, or say that nothing matches the choice.
 *
 * @param props The lecture, the round's size, the course's generation and the way back.
 * @returns The empty round.
 */
export function PracticeEmptyRound({
  lecture,
  count,
  generation,
  onExit,
}: PracticeEmptyRoundProps) {
  const { t } = useTranslation();
  return (
    <Stack gap="lg" align="flex-start">
      {lecture ? (
        <LecturePracticeOffer lecture={lecture} count={count} generation={generation} />
      ) : (
        <Text c="dimmed">{t("practice.noQuestions")}</Text>
      )}
      <UnstyledButton className="kh-text-action" onClick={onExit}>
        {t("practice.back")}
      </UnstyledButton>
    </Stack>
  );
}
