/**
 * Per-file outcome of an upload queue, with explicit per-file and batch retry for failed items.
 */
import { Anchor, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { UPLOAD_STATUS } from "../config/constants";
import { MIN_RETRY_ALL_COUNT } from "../config/forms";
import type { UploadRow } from "../hooks/useUploadQueue";
import { dirOf } from "../lib/text";
import { BRAND_LOADER_SIZE, BrandLoader } from "./BrandLoader";
import { SaveErrorMessage } from "./SaveErrorMessage";

interface UploadResultsProps<T, I> {
  rows: UploadRow<T, I>[];
  /** Link for a finished upload (or for the existing item on a 409). */
  linkFor: (row: UploadRow<T, I>) => string | null;
  /** Called when a row's link is clicked, before it is followed. */
  onLinkClick?: (event: MouseEvent, to: string) => void;
  /** Text for a finished upload. */
  describeSuccess: (result: T) => ReactNode;
  /** What a failed row says instead of its error's general text; null keeps that text. */
  renderError?: (row: UploadRow<T, I>) => ReactNode;
  /** More about a finished upload, under its line. */
  renderDetails?: (row: UploadRow<T, I>, result: T) => ReactNode;
  /** Retry one failed item by its row key. */
  onRetry?: (key: string) => void;
  /** Retry all failed items at once. */
  onRetryFailed?: () => void;
  onClear: () => void;
}

/**
 * Show each file with a spinner, a success line or the translated error with an explicit retry.
 *
 * @param props Rows and how to describe and retry them.
 * @returns The list, or nothing when the queue is empty.
 */
export function UploadResults<T, I>({
  rows,
  linkFor,
  onLinkClick,
  describeSuccess,
  renderError,
  renderDetails,
  onRetry,
  onRetryFailed,
  onClear,
}: UploadResultsProps<T, I>) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;
  const busy = rows.some(
    (row) => row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING,
  );
  const retryableCount = rows.filter(
    (row) => row.status === UPLOAD_STATUS.ERROR && row.retryable,
  ).length;
  return (
    <Stack gap="xs" aria-live="polite">
      {rows.map((row) => {
        const link = linkFor(row);
        const canRetry = row.status === UPLOAD_STATUS.ERROR && row.retryable && onRetry;
        return (
          <Stack key={row.key} gap="xs">
            <Group gap="sm" align="baseline">
              {(row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING) && (
                <BrandLoader size={BRAND_LOADER_SIZE.SM} />
              )}
              <Text size="sm" fw={500} dir={dirOf(row.name)} className="kh-break-anywhere">
                {row.name}
              </Text>
              <Text
                component="div"
                size="sm"
                className={`kh-break-anywhere ${row.status === UPLOAD_STATUS.ERROR ? "kh-error" : "kh-muted"}`}
              >
                {row.status === UPLOAD_STATUS.DONE &&
                  row.result !== undefined &&
                  describeSuccess(row.result)}
                {row.status === UPLOAD_STATUS.ERROR &&
                  (renderError?.(row) ?? <SaveErrorMessage error={row.error} />)}
                {row.status === UPLOAD_STATUS.WAITING && t("upload.waiting")}
              </Text>
              {canRetry && (
                <UnstyledButton
                  className="kh-text-action"
                  aria-label={t("forms.upload.retryFile", { name: row.name })}
                  onClick={() => onRetry(row.key)}
                >
                  {t("common.retry")}
                </UnstyledButton>
              )}
              {link && (
                <Anchor
                  component={Link}
                  to={link}
                  onClick={(event) => onLinkClick?.(event, link)}
                  size="sm"
                  c="var(--kh-text)"
                  underline="always"
                >
                  {t("upload.open")}
                </Anchor>
              )}
            </Group>
            {row.status === UPLOAD_STATUS.DONE &&
              row.result !== undefined &&
              renderDetails?.(row, row.result)}
          </Stack>
        );
      })}
      {!busy && (
        <div className="kh-upload-actions">
          {onRetryFailed && retryableCount >= MIN_RETRY_ALL_COUNT && (
            <UnstyledButton className="kh-text-action" onClick={onRetryFailed}>
              {t("forms.upload.retryAllFailed")}
            </UnstyledButton>
          )}
          <UnstyledButton className="kh-text-action" onClick={onClear}>
            {t("upload.clear")}
          </UnstyledButton>
        </div>
      )}
    </Stack>
  );
}
