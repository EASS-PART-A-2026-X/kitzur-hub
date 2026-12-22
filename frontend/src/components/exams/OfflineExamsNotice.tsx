/**
 * The notice that offline mode returns a fixed example instead of reading the student's exams.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";

/**
 * Say what extraction and generation return in the current mode.
 *
 * Developer note: a stored template or exam does not record the mode that made it, so the text
 * describes the actions in this mode and never labels the result on screen.
 *
 * @returns The notice.
 */
export function OfflineExamsNotice() {
  const { t } = useTranslation();
  return (
    <section className="kh-exam-warnings" aria-label={t("exams.offlineNotice.title")}>
      <Text fw={600}>{t("exams.offlineNotice.title")}</Text>
      <Text size="sm">{t("exams.offlineNotice.body")}</Text>
    </section>
  );
}
