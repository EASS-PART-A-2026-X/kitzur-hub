/**
 * Offer to continue the practice round the student left unfinished.
 */
import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { OpenRound } from "../../lib/practiceRound";

interface OpenRoundOfferProps {
  round: OpenRound;
  onContinue: (round: OpenRound) => void;
  /** Give the round up and start another. */
  onDiscard: () => void;
}

/**
 * Say where the round stopped, and lead with continuing it.
 *
 * @param props The open round and the two choices.
 * @returns The offer.
 */
export function OpenRoundOffer({ round, onContinue, onDiscard }: OpenRoundOfferProps) {
  const { t } = useTranslation();
  return (
    <Stack className="kh-practice-end" align="flex-start" gap="lg">
      <Stack gap="xs">
        <Title order={2} size="h3">
          {t("practice.open.title")}
        </Title>
        <Text className="kh-figures">
          {t("practice.open.body", {
            current: round.position + 1,
            total: round.questions.length,
          })}
        </Text>
      </Stack>
      <Group gap="sm" className="kh-practice-end-actions">
        <Button onClick={() => onContinue(round)}>{t("practice.open.continue")}</Button>
        <Button variant="default" onClick={onDiscard}>
          {t("practice.open.discard")}
        </Button>
      </Group>
    </Stack>
  );
}
