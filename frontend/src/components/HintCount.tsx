/**
 * How many exam hints something holds, as a small number badge.
 */
import { VisuallyHidden } from "@mantine/core";
import { useTranslation } from "react-i18next";

/**
 * Show the bare number; screen readers get it with its noun ("3 hints"). The space before the
 * badge keeps that noun apart from a label in the same button.
 *
 * @param props The number of hints.
 * @returns The badge.
 */
export function HintCount({ count }: { count: number }) {
  const { t } = useTranslation();
  return (
    <>
      {" "}
      <span className="kh-hint-count kh-figures">
        <span aria-hidden>{count}</span>
        <VisuallyHidden>{t("exams.radar.hitCount", { count })}</VisuallyHidden>
      </span>
    </>
  );
}
