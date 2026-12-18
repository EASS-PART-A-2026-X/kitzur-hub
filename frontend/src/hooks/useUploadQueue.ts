/**
 * Uploads dropped files (or other items, such as links) one at a time and keeps a result row per item.
 */
import { useCallback, useState } from "react";
import { UPLOAD_STATUS, type UploadStatus } from "../config/constants";

/** State of one file in the queue. */
export interface UploadRow<T> {
  key: string;
  name: string;
  status: UploadStatus;
  result?: T;
  error?: unknown;
}

let nextKey = 0;

/**
 * Hook managing a sequential upload queue.
 *
 * Developer note: files are sent one by one instead of in parallel. Each
 * upload is parsed synchronously by the backend, so parallel requests would
 * only queue up on the server, and sequential order keeps the result rows in
 * the order the user dropped the files.
 *
 * @param upload Sends one item and resolves with the server's result.
 * @param nameOf The name shown on an item's row.
 * @returns The rows, a function to enqueue items, a function to record local
 *   rejections, and a function to clear finished rows.
 */
export function useUploadQueue<I, T>(upload: (item: I) => Promise<T>, nameOf: (item: I) => string) {
  const [rows, setRows] = useState<UploadRow<T>[]>([]);

  /** Replace one row by key. */
  const patch = useCallback((key: string, changes: Partial<UploadRow<T>>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  }, []);

  /** Queue items and upload them in order. */
  const add = useCallback(
    async (items: I[]) => {
      const queued = items.map((item) => ({ item, key: `upload-${nextKey++}` }));
      setRows((current) => [
        ...queued.map(({ item, key }) => ({
          key,
          name: nameOf(item),
          status: UPLOAD_STATUS.WAITING,
        })),
        ...current,
      ]);
      for (const { item, key } of queued) {
        patch(key, { status: UPLOAD_STATUS.UPLOADING });
        try {
          patch(key, { status: UPLOAD_STATUS.DONE, result: await upload(item) });
        } catch (error) {
          patch(key, { status: UPLOAD_STATUS.ERROR, error });
        }
      }
    },
    [upload, nameOf, patch],
  );

  /** Show files the drop zone refused (for example too large) as failed rows. */
  const reject = useCallback((names: string[], error: unknown) => {
    setRows((current) => [
      ...names.map((name) => ({
        key: `upload-${nextKey++}`,
        name,
        status: UPLOAD_STATUS.ERROR,
        error,
      })),
      ...current,
    ]);
  }, []);

  /** Remove rows that are no longer in progress. */
  const clearFinished = useCallback(() => {
    setRows((current) =>
      current.filter(
        (row) => row.status === UPLOAD_STATUS.WAITING || row.status === UPLOAD_STATUS.UPLOADING,
      ),
    );
  }, []);

  return { rows, add, reject, clearFinished };
}

/**
 * Row name for a dropped file.
 *
 * @param file The file.
 * @returns Its name.
 */
export function fileName(file: File): string {
  return file.name;
}
