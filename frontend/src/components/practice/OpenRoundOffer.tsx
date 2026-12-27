/**
 * Offer to continue the practice round the student left unfinished.
 */
import { Button, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { OpenRound } from "../../lib/practiceRound";

interface OpenRoundOfferProps {
  round: OpenRound;
  onContinue: (round: OpenRound) => void;
  /** Give the round up and start another. */
  onDiscard: () => void;
}

/**
 * Say where the round stopped, and lead with continuing it inside a Night Studio panel.
 *
 * @param props The open round and the two choices.
 * @returns The offer.
 */
export function OpenRoundOffer({ round, onContinue, onDiscard }: OpenRoundOfferProps) {
  const { t } = useTranslation();
  return (
    <Stack className="kh-practice-panel kh-practice-panel-accent" align="flex-start" gap="lg">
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
      <div className="kh-practice-panel-foot">
        <Button onClick={() => onContinue(round)}>{t("practice.open.continue")}</Button>
        <UnstyledButton className="kh-text-action" onClick={onDiscard}>
          {t("practice.open.discard")}
        </UnstyledButton>
      </div>
    </Stack>
  );
}
