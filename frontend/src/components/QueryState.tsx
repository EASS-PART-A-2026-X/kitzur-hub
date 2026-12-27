/**
 * The one way data views render loading, error, empty and loaded states.
 */
import { Skeleton, Stack, Text, UnstyledButton } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ApiError } from "../api/errors";
import { API_ERROR_KIND, SKELETON_ROWS } from "../config/constants";
import { useErrorMessage } from "../hooks/useErrorMessage";
import { SlowLoadingNote } from "./SlowLoadingNote";

/** Stable keys for placeholder rows (the rows have no identity of their own). */
const SKELETON_KEYS = ["a", "b", "c", "d", "e", "f"];

interface QueryStateProps<T> {
  /** The query to render. */
  query: UseQueryResult<T>;
  /** Content for loaded data. */
  children: (data: T) => ReactNode;
  /** Returns true when loaded data counts as empty. Defaults to empty arrays. */
  isEmpty?: (data: T) => boolean;
  /** What to show for empty data: a sentence that tells the user what to do first. */
  empty?: ReactNode;
  /** The one text action shown under the empty sentence. */
  emptyAction?: { label: string; onClick: () => void };
  /** The list a deleted item belonged to, offered instead of a retry that can never succeed. */
  missingLink?: { label: string; to: string };
  /** Number of skeleton rows while loading. */
  skeletonRows?: number;
}

/**
 * Render a query in exactly one of its four states.
 *
 * @param props Query, renderers and empty-state content.
 * @returns Skeleton, error with retry, empty sentence with its action, or the content (with
 *   the error and retry above it when a background refetch failed).
 */
export function QueryState<T>({
  query,
  children,
  isEmpty = (data) => Array.isArray(data) && data.length === 0,
  empty,
  emptyAction,
  missingLink,
  skeletonRows = SKELETON_ROWS.LIST,
}: QueryStateProps<T>) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();

  if (query.isPending) {
    return (
      <Stack aria-busy="true" aria-label={t("common.loading")}>
        {SKELETON_KEYS.slice(0, skeletonRows).map((key) => (
          <Skeleton key={key} height={48} animate={false} className="kh-skeleton" />
        ))}
        <SlowLoadingNote />
      </Stack>
    );
  }
  const missing = query.error instanceof ApiError && query.error.kind === API_ERROR_KIND.NOT_FOUND;
  const errorRow = query.isError && (
    <Stack gap="xs" align="flex-start" role="alert">
      <Text className="kh-error">{describeError(query.error).summary}</Text>
      {missing && missingLink ? (
        <Link className="kh-text-action" to={missingLink.to}>
          {missingLink.label}
        </Link>
      ) : (
        <UnstyledButton className="kh-text-action" onClick={() => void query.refetch()}>
          {t("common.retry")}
        </UnstyledButton>
      )}
    </Stack>
  );
  // Only a first load that failed has nothing to show. A failed background refetch keeps its
  // data, so the reader keeps the transcript, scroll position and search and sees the error
  // above it instead of losing the page.
  if (query.isLoadingError) return errorRow;
  if (empty !== undefined && isEmpty(query.data)) {
    return (
      <Stack gap="xs" align="flex-start">
        {errorRow}
        <Text c="dimmed">{empty}</Text>
        {emptyAction && (
          <UnstyledButton className="kh-text-action" onClick={emptyAction.onClick}>
            {emptyAction.label}
          </UnstyledButton>
        )}
      </Stack>
    );
  }
  return (
    <>
      {errorRow}
      {children(query.data)}
    </>
  );
}
