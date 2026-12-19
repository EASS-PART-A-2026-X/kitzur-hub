/**
 * Per-file outcome of an upload queue.
 */
import { Anchor, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { UPLOAD_STATUS } from "../config/constants";
import { useErrorMessage } from "../hooks/useErrorMessage";
import type { UploadRow } from "../hooks/useUploadQueue";
import { dirOf } from "../lib/text";
import { BRAND_LOADER_SIZE, BrandLoader } from "./BrandLoader";

interface UploadResultsProps<T> {
  rows: UploadRow<T>[];
  /** Link for a finished upload (or for the existing item on a 409). */
  linkFor: (row: UploadRow<T>) => string | null;
  /** Text for a finished upload. */
  describeSuccess: (result: T) => ReactNode;
  onClear: () => void;
}

/**
 * Show each file with a spinner, a success line or the translated error in red.
 *
 * @param props Rows and how to describe them.
 * @returns The list, or nothing when the queue is empty.
 */
export function UploadResults<T>({
  rows,
  linkFor,
  describeSuccess,
  onClear,
}: UploadResultsProps<T>) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  if (rows.length === 0) return null;
  const busy = rows.some(
    (row) => row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING,
  );
  return (
    <Stack gap="xs" aria-live="polite">
      {rows.map((row) => {
        const link = linkFor(row);
        return (
          <Group key={row.key} gap="sm" wrap="nowrap" align="baseline">
            {(row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING) && (
              <BrandLoader size={BRAND_LOADER_SIZE.SM} />
            )}
            <Text size="sm" fw={500} dir={dirOf(row.name)} className="kh-break-anywhere">
              {row.name}
            </Text>
            <Text
              size="sm"
              className={row.status === UPLOAD_STATUS.ERROR ? "kh-error" : "kh-muted"}
            >
              {row.status === UPLOAD_STATUS.DONE &&
                row.result !== undefined &&
                describeSuccess(row.result)}
              {row.status === UPLOAD_STATUS.ERROR && describeError(row.error).summary}
              {row.status === UPLOAD_STATUS.WAITING && t("upload.waiting")}
            </Text>
            {link && (
              <Anchor component={Link} to={link} size="sm" c="var(--kh-text)" underline="always">
                {t("upload.open")}
              </Anchor>
            )}
          </Group>
        );
      })}
      {!busy && (
        <UnstyledButton className="kh-text-action kh-self-start" onClick={onClear}>
          {t("upload.clear")}
        </UnstyledButton>
      )}
    </Stack>
  );
}
