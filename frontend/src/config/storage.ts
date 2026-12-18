/**
 * localStorage keys of what the app remembers on this device (kept apart from constants.ts, which is
 * at its size limit).
 */

/** Browser-local storage keys. Convenience memory only; the server never reads them. */
export const STORAGE_KEYS = {
  lastCourse: "kh.lastCourse",
  openedLectures: "kh.openedLectures",
  /** Prefix of one mock exam attempt's unsent answers; the attempt id follows a dot. */
  examDraft: "kh.examDraft",
  colorScheme: "kh.colorScheme",
  sidebarCollapsed: "kh.sidebarCollapsed",
} as const;
