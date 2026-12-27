/**
 * Uploads dropped files (or other items, such as links) one at a time and keeps a result row per item.
 * Failed items stay in memory so the user can explicitly retry one or all failed items without
 * resending items that already succeeded.
 */
import { useCallback, useRef, useState } from "react";
import { ApiError } from "../api/errors";
import {
  API_ERROR_KIND,
  type ApiErrorKind,
  UPLOAD_STATUS,
  type UploadStatus,
} from "../config/constants";

/** State of one file in the queue. */
export interface UploadRow<T, I = unknown> {
  key: string;
  name: string;
  /** The queued item; missing on files refused before they were queued. */
  item?: I;
  status: UploadStatus;
  result?: T;
  error?: unknown;
  /** True when the row failed during upload and sending it again could succeed. */
  retryable?: boolean;
}

let nextKey = 0;

/** Errors that sending the same file again can never fix. */
const FINAL_ERROR_KINDS = new Set<ApiErrorKind>([
  API_ERROR_KIND.CONFLICT,
  API_ERROR_KIND.TOO_LARGE,
  API_ERROR_KIND.UNSUPPORTED,
  API_ERROR_KIND.UNPROCESSABLE,
  API_ERROR_KIND.VALIDATION,
]);

/**
 * Whether sending the same item again could succeed.
 *
 * @param error What the upload threw.
 * @returns False for a refusal of the file itself.
 */
function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError && FINAL_ERROR_KINDS.has(error.kind));
}

/**
 * Hook managing a sequential upload queue with explicit per-file and batch retries.
 *
 * Developer note: files are sent one by one instead of in parallel. Each
 * upload is parsed synchronously by the backend, so parallel requests would
 * only queue up on the server, and sequential order keeps the result rows in
 * the order the user dropped the files. Every add and retry joins the same line, so two of them
 * never send at the same time. Failed items remain in `itemsRef` until
 * they succeed or the user clears the list; nothing ever retries on its own.
 *
 * @param upload Sends one item and resolves with the server's result.
 * @param nameOf The name shown on an item's row.
 * @returns The rows, enqueue, local reject, retry, retry-all-failed, replace-result and clear handlers.
 */
export function useUploadQueue<I, T>(upload: (item: I) => Promise<T>, nameOf: (item: I) => string) {
  const [rows, setRows] = useState<UploadRow<T, I>[]>([]);
  const rowsRef = useRef<UploadRow<T, I>[]>([]);
  const itemsRef = useRef<Map<string, I>>(new Map());
  /** Rows waiting for their turn or being sent, so none joins the line twice. */
  const queuedRef = useRef<Set<string>>(new Set());
  /** Ends when everything in the line so far was sent. */
  const lineRef = useRef<Promise<void>>(Promise.resolve());

  /** Update rows state and keep rowsRef synced for sequential retry callbacks. */
  const updateRows = useCallback((updater: (current: UploadRow<T, I>[]) => UploadRow<T, I>[]) => {
    setRows((current) => {
      const next = updater(current);
      rowsRef.current = next;
      return next;
    });
  }, []);

  /** Replace one row by key. */
  const patch = useCallback(
    (key: string, changes: Partial<UploadRow<T, I>>) => {
      updateRows((current) =>
        current.map((row) => (row.key === key ? { ...row, ...changes } : row)),
      );
    },
    [updateRows],
  );

  /** Send one queued item once; keeps it in itemsRef on error so the user can retry. */
  const sendOne = useCallback(
    async (key: string, item: I) => {
      patch(key, { status: UPLOAD_STATUS.UPLOADING, error: undefined });
      try {
        const result = await upload(item);
        itemsRef.current.delete(key);
        patch(key, { status: UPLOAD_STATUS.DONE, result, error: undefined, retryable: false });
      } catch (error) {
        patch(key, { status: UPLOAD_STATUS.ERROR, error, retryable: canRetry(error) });
      } finally {
        queuedRef.current.delete(key);
      }
    },
    [upload, patch],
  );

  /** Send items in order, after everything already in the line. */
  const enqueue = useCallback(
    (entries: { key: string; item: I }[]) => {
      for (const { key } of entries) queuedRef.current.add(key);
      lineRef.current = lineRef.current.then(async () => {
        for (const { key, item } of entries) await sendOne(key, item);
      });
      return lineRef.current;
    },
    [sendOne],
  );

  /** Queue items and upload them in order. */
  const add = useCallback(
    async (items: I[]) => {
      const queued = items.map((item) => ({ item, key: `upload-${nextKey++}` }));
      for (const { item, key } of queued) itemsRef.current.set(key, item);
      updateRows((current) => [
        ...queued.map(({ item, key }) => ({
          key,
          name: nameOf(item),
          item,
          status: UPLOAD_STATUS.WAITING,
        })),
        ...current,
      ]);
      await enqueue(queued);
    },
    [nameOf, updateRows, enqueue],
  );

  /** Retry one failed upload row explicitly requested by the user. */
  const retry = useCallback(
    async (key: string) => {
      const item = itemsRef.current.get(key);
      if (item === undefined || queuedRef.current.has(key)) return;
      patch(key, { status: UPLOAD_STATUS.WAITING, error: undefined });
      await enqueue([{ key, item }]);
    },
    [patch, enqueue],
  );

  /** Retry every currently failed upload row sequentially without resending succeeded rows. */
  const retryFailed = useCallback(async () => {
    const failed = rowsRef.current
      .filter(
        (row) =>
          row.status === UPLOAD_STATUS.ERROR &&
          row.retryable &&
          itemsRef.current.has(row.key) &&
          !queuedRef.current.has(row.key),
      )
      .map((row) => ({ key: row.key, item: itemsRef.current.get(row.key) }))
      .filter((entry): entry is { key: string; item: I } => entry.item !== undefined);
    if (failed.length === 0) return;
    const keys = new Set(failed.map((entry) => entry.key));
    updateRows((current) =>
      current.map((row) =>
        keys.has(row.key) ? { ...row, status: UPLOAD_STATUS.WAITING, error: undefined } : row,
      ),
    );
    await enqueue(failed);
  }, [updateRows, enqueue]);

  /** Show files the drop zone refused locally (too large or unsupported) as failed rows. */
  const reject = useCallback(
    (names: string[], error: unknown) => {
      updateRows((current) => [
        ...names.map((name) => ({
          key: `upload-${nextKey++}`,
          name,
          status: UPLOAD_STATUS.ERROR,
          error,
          retryable: false,
        })),
        ...current,
      ]);
    },
    [updateRows],
  );

  /** Show a finished item as it is now, after the user edited it in place. */
  const replaceResult = useCallback((key: string, result: T) => patch(key, { result }), [patch]);

  /** Remove rows that are no longer in progress and release their held items. */
  const clearFinished = useCallback(() => {
    updateRows((current) => {
      const active: UploadRow<T, I>[] = [];
      for (const row of current) {
        if (row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING) {
          active.push(row);
        } else {
          itemsRef.current.delete(row.key);
        }
      }
      return active;
    });
  }, [updateRows]);

  return { rows, add, reject, retry, retryFailed, replaceResult, clearFinished };
}
