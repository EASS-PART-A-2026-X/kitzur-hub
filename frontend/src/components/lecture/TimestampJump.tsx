/**
 * A `M:SS` timestamp action that opens the transcript snippet at one block.
 */
import { UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { formatClock } from "../../lib/format";

interface TimestampJumpProps {
  /** When the block starts, in seconds. */
  seconds: number;
  /** Open the transcript at the block. */
  onJump: () => void;
}

/**
 * Time chip that jumps to the transcript; the time reads left to right in RTL text.
 *
 * @param props The block's start time and the jump handler.
 * @returns The button.
 */
export function TimestampJump({ seconds, onJump }: TimestampJumpProps) {
  const { t } = useTranslation();
  const time = formatClock(seconds);
  return (
    <UnstyledButton
      className="kh-text-action kh-ts"
      dir="ltr"
      aria-label={t("lectureAnalysis.jumpLabel", { time })}
      onClick={onJump}
    >
      {t("lectureAnalysis.jump", { time })}
    </UnstyledButton>
  );
}
