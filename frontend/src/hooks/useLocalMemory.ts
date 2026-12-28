/**
 * Browser-local memory: the last opened course, which lectures were opened, the sidebar state and
 * the background thread.
 */
import { useLocalStorage } from "@mantine/hooks";
import { useCallback, useState } from "react";
import { STORAGE_KEYS } from "../config/storage";
import { readJson, writeJson } from "../lib/storage";

/**
 * Read the stored last course id, ignoring anything that is not an id.
 *
 * @returns The id, or null.
 */
function readLastCourse(): number | null {
  const value = readJson(STORAGE_KEYS.lastCourse, null);
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/**
 * Read the stored opened lecture ids, ignoring anything that is not a list of ids.
 *
 * @returns The ids as a set.
 */
function readOpened(): ReadonlySet<number> {
  const value = readJson(STORAGE_KEYS.openedLectures, []);
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((id): id is number => Number.isInteger(id)));
}

/**
 * Forget that deleted lectures were opened, since a new lecture may get one of their ids.
 *
 * @param lectureIds The deleted lectures.
 */
export function forgetOpenedLectures(lectureIds: readonly number[]): void {
  const kept = [...readOpened()].filter((id) => !lectureIds.includes(id));
  writeJson(STORAGE_KEYS.openedLectures, kept);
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

/**
 * Whether the desktop sidebar is collapsed to an icon rail on this device.
 *
 * @returns The stored state (anything but `true` reads as expanded) and a function that flips it.
 */
export function useSidebarCollapsed(): { collapsed: boolean; toggle: () => void } {
  const [collapsed, setCollapsed] = useState(
    () => readJson(STORAGE_KEYS.sidebarCollapsed, false) === true,
  );
  const toggle = useCallback(() => {
    setCollapsed((current) => {
      writeJson(STORAGE_KEYS.sidebarCollapsed, !current);
      return !current;
    });
  }, []);
  return { collapsed, toggle };
}

/**
 * Whether the thread passes behind Home and the Desk on this device; on until turned off.
 *
 * Developer note: Mantine's hook, because the sidebar switch and the page both read this value and
 * must change together.
 *
 * @returns The stored state (anything but `false` reads as on) and a function that flips it.
 */
export function useBackgroundThread(): { shown: boolean; toggle: () => void } {
  const [stored, setStored] = useLocalStorage<unknown>({
    key: STORAGE_KEYS.backgroundThread,
    defaultValue: true,
    getInitialValueInEffect: false,
  });
  const shown = stored !== false;
  return { shown, toggle: () => setStored(!shown) };
}
