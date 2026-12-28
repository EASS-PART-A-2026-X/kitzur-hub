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
  /** Prefix of an unfinished practice round; the place it runs in follows a dot. */
  practiceRound: "kh.practiceRound",
  /** Prefix of one attempt's open question; the attempt id follows a dot. */
  examPlace: "kh.examPlace",
  /** Prefix of the parts a submitted attempt marked as solved on paper; the attempt id follows. */
  examPaper: "kh.examPaper",
  /** Prefix of one course's unsent Ask question in sessionStorage; the course id follows a dot. */
  askDraft: "kh.askDraft",
  colorScheme: "kh.colorScheme",
  sidebarCollapsed: "kh.sidebarCollapsed",
  backgroundThread: "kh.backgroundThread",
} as const;
