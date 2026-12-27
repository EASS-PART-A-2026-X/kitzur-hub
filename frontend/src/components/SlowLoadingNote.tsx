/**
 * What a loading view adds once it has waited too long: a plain sentence and a retry.
 */
import { Group, Text, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useSlowLoading } from "../hooks/useSlowLoading";

/**
 * Stay empty for the first seconds of a load, then say it is slow and offer to ask again.
 *
 * @returns The note, in a live region that exists from the start so screen readers hear it.
 */
export function SlowLoadingNote() {
  const { t } = useTranslation();
  const { slow, retry } = useSlowLoading();
  return (
    <div role="status">
      {slow && (
        <Group gap="sm">
          <Text>{t("shell.slowLoading")}</Text>
          <UnstyledButton className="kh-text-action" onClick={retry}>
            {t("common.retry")}
          </UnstyledButton>
        </Group>
      )}
    </div>
  );
}
