/**
 * Heading of a background job's progress card, shared by every such card.
 */
import { Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { BRAND_LOADER_SIZE, BrandLoader } from "./BrandLoader";

interface JobProgressHeaderProps {
  /** The card's heading, naming what the job produces. */
  title: string;
  /** The job's attempt; from the second one, the number and a retry note are shown. */
  attempt: number;
}

/**
 * Loader, title and, once the job was retried, its attempt number and why it started over.
 *
 * @param props The heading and the attempt.
 * @returns The heading row and the retry note.
 */
export function JobProgressHeader({ title, attempt }: JobProgressHeaderProps) {
  const { t } = useTranslation();
  return (
    <>
      <Group gap="xs">
        <BrandLoader size={BRAND_LOADER_SIZE.SM} />
        <Text fw={500}>{title}</Text>
        {attempt > 1 && (
          <Text size="sm" className="kh-muted">
            {t("jobs.progress.attempt", { attempt })}
          </Text>
        )}
      </Group>
      {attempt > 1 && (
        <Text size="sm" className="kh-error">
          {t("jobs.progress.retryNote")}
        </Text>
      )}
    </>
  );
}
