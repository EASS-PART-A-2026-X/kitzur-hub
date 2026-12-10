/**
 * Browser-local memory: the last opened course and which lectures were opened.
 */
import { useCallback, useState } from "react";
import { STORAGE_KEYS } from "../config/constants";
import { readJson, writeJson } from "../lib/storage";

/**
 * Read the stored last course id, ignoring anything that is not an id.
 *
 * @returns The id, or null.
 */
function readLastCourse(): number | null {
  const value = readJson<unknown>(STORAGE_KEYS.lastCourse, null);
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/**
 * Read the stored opened lecture ids, ignoring anything that is not a list of ids.
 *
 * @returns The ids as a set.
 */
function readOpened(): ReadonlySet<number> {
  const value = readJson<unknown>(STORAGE_KEYS.openedLectures, []);
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((id): id is number => Number.isInteger(id)));
}

/**
 * The course the user last opened on this device.
 *
 * @returns The stored id, plus functions to remember or forget it.
 */
export function useLastCourse(): {
  lastCourseId: number | null;
  remember: (id: number) => void;
  forget: () => void;
} {
  const [lastCourseId, setLastCourseId] = useState(readLastCourse);
  const remember = useCallback((id: number) => {
    writeJson(STORAGE_KEYS.lastCourse, id);
    setLastCourseId(id);
  }, []);
  const forget = useCallback(() => {
    writeJson(STORAGE_KEYS.lastCourse, null);
    setLastCourseId(null);
  }, []);
  return { lastCourseId, remember, forget };
}

/**
 * Lectures the user opened on this device.
 *
 * @returns The opened ids and a function that marks one as opened.
 */
export function useOpenedLectures(): {
  opened: ReadonlySet<number>;
  markOpened: (lectureId: number) => void;
} {
  const [opened, setOpened] = useState(readOpened);
  const markOpened = useCallback((lectureId: number) => {
    // Re-read storage so another tab's opened lectures are kept, not overwritten.
    const next = new Set(readOpened()).add(lectureId);
    writeJson(STORAGE_KEYS.openedLectures, [...next]);
    setOpened((current) => (current.has(lectureId) ? current : new Set(current).add(lectureId)));
  }, []);
  return { opened, markOpened };
}
