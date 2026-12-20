/**
 * Which topics of a lecture summary are open, and which the user has read on this device.
 */
import { useCallback, useState } from "react";
import { STORAGE_KEYS } from "../config/storage";
import { readJson, writeJson } from "../lib/storage";

/** What is stored per lecture: the summary version the marks belong to and the read topic positions. */
interface StoredRead {
  version: string;
  read: number[];
}

/**
 * Storage key of one lecture's read topics.
 *
 * @param lectureId The lecture.
 * @returns The key, such as `kh.summaryRead.12`.
 */
function readKey(lectureId: number): string {
  return `${STORAGE_KEYS.summaryRead}.${lectureId}`;
}

/**
 * Whether a stored value has the shape this hook writes.
 *
 * @param value The parsed storage value.
 * @returns True for `{ version: string, read: number[] }`.
 */
function isStoredRead(value: unknown): value is StoredRead {
  if (typeof value !== "object" || value === null) return false;
  if (!("version" in value) || !("read" in value)) return false;
  return (
    typeof value.version === "string" &&
    Array.isArray(value.read) &&
    value.read.every((index) => Number.isInteger(index))
  );
}

/**
 * Read the stored topic positions for this summary version.
 *
 * Developer note: marks are kept by topic position and tied to the summary's version, so a
 * re-analysis (a new version) starts from nothing instead of matching topics by their titles.
 *
 * @param lectureId The lecture.
 * @param version The summary version, its `updated_at`.
 * @returns The read topic positions.
 */
function readStored(lectureId: number, version: string): ReadonlySet<number> {
  const value = readJson(readKey(lectureId), null);
  return isStoredRead(value) && value.version === version ? new Set(value.read) : new Set();
}

/**
 * Open and read state of a summary's topic cards, by topic position. The first topic starts open.
 *
 * @param lectureId The lecture whose read marks are kept.
 * @param version The summary version the marks belong to.
 * @returns The sets plus actions to toggle, open and mark topics.
 */
export function useSummaryProgress(lectureId: number, version: string) {
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [read, setRead] = useState(() => readStored(lectureId, version));

  /** Mark a topic read and save the marks on this device. */
  const markRead = useCallback(
    (index: number) => {
      if (read.has(index)) return;
      const next = new Set(read).add(index);
      writeJson(readKey(lectureId), { version, read: [...next] } satisfies StoredRead);
      setRead(next);
    },
    [lectureId, version, read],
  );

  /** Open a topic; opening it counts as reading it. */
  const openTopic = useCallback(
    (index: number) => {
      setOpen((current) => (current.has(index) ? current : new Set(current).add(index)));
      markRead(index);
    },
    [markRead],
  );

  /** Close an open topic or open a closed one. */
  const toggle = useCallback(
    (index: number) => {
      if (!open.has(index)) return openTopic(index);
      setOpen((current) => {
        const next = new Set(current);
        next.delete(index);
        return next;
      });
    },
    [open, openTopic],
  );

  return { open, read, markRead, openTopic, toggle };
}
