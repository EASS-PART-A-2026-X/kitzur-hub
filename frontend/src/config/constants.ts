/**
 * App-wide constants. One place for every magic value.
 * Values marked "mirrors backend" must change together with the backend.
 */

import { JOB_KIND, JOB_STATUS, SPEAKER_ROLE, TASK_KIND } from "../api/generated";
import type { JobKind, JobStatus, SpeakerRole, TaskKind } from "../api/types";

/** Same-origin prefix that the dev proxy and nginx forward to the backend. */
export const API_BASE_URL = "/api";

/** Ratios (0 to 1) are shown as percentages. */
export const PERCENT = 100;

/** Icon sizes: beside body text, and inside small menu controls. */
export const ICON_SIZE = { TEXT: 16, MENU: 14 } as const;

/** Ask question box: starts small and grows with the text, then scrolls. */
export const ASK_QUESTION_ROWS = { MIN: 2, MAX: 8 } as const;

/** Loading placeholder rows, by how much a view shows once it has loaded. */
export const SKELETON_ROWS = { SINGLE: 1, SHORT: 2, LIST: 3, DETAIL: 4, DOCUMENT: 6 } as const;

/** HTTP methods the API client sends. */
export const HTTP_METHOD = {
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  PATCH: "PATCH",
  DELETE: "DELETE",
} as const;

/** One HTTP method. */
export type HttpMethod = (typeof HTTP_METHOD)[keyof typeof HTTP_METHOD];

/** DOM `KeyboardEvent.key` names the app reacts to. */
export const KEY = { ENTER: "Enter" } as const;

/** How a failed request is classified for the user (each has a message in he.ts). */
export const API_ERROR_KIND = {
  VALIDATION: "validation",
  UNPROCESSABLE: "unprocessable",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  TOO_LARGE: "too_large",
  UNSUPPORTED: "unsupported",
  SERVER: "server",
  UNREACHABLE: "unreachable",
  UNKNOWN_OUTCOME: "unknown_outcome",
  RATE_LIMITED: "rate_limited",
  SERVICE_UNAVAILABLE: "service_unavailable",
} as const;

/** One error classification. */
export type ApiErrorKind = (typeof API_ERROR_KIND)[keyof typeof API_ERROR_KIND];

/** State of one file in an upload queue. */
export const UPLOAD_STATUS = {
  WAITING: "waiting",
  UPLOADING: "uploading",
  DONE: "done",
  ERROR: "error",
} as const;

/** One upload state. */
export type UploadStatus = (typeof UPLOAD_STATUS)[keyof typeof UPLOAD_STATUS];

/** What the course desk suggests doing next. */
export const NEXT_STEP_KIND = {
  TASK: "task",
  LECTURE: "lecture",
  MOCK_EXAM: "mockExam",
  CONFIRM_TEMPLATE: "confirmTemplate",
  PRACTICE: "practice",
} as const;

/** HTTP statuses the error model tells apart. */
export const HTTP_STATUS = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  CONTENT_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UNPROCESSABLE: 422,
  TOO_MANY_REQUESTS: 429,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
} as const;

/** URL search params the app reads and writes, one name each. */
export const SEARCH_PARAMS = { segment: "seg", time: "t", lecture: "lectureId" } as const;

/** Default page size for list requests. Mirrors backend: limit is 1..100. */
export const LIST_PAGE_SIZE = 50;

/** Largest accepted upload. Mirrors backend MAX_UPLOAD_BYTES. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Transcript file types the import endpoint accepts. Mirrors backend PARSERS. */
export const TRANSCRIPT_EXTENSIONS = [".md", ".json", ".vtt", ".txt"] as const;

/** Time zone all course deadlines are expressed in. */
export const TIME_ZONE = "Asia/Jerusalem";

/** Deadlines closer than this many days are highlighted. */
export const DEADLINE_SOON_DAYS = 3;

/** How many times a failed read is retried. Writes are never retried automatically. */
export const QUERY_RETRY_COUNT = 1;

/** How long fetched data counts as fresh before a background refetch. */
export const QUERY_STALE_MS = 30_000;

/** Languages the UI ships with. Add "en" here after adding its locale file. */
export const SUPPORTED_LANGUAGES = ["he"] as const;

/** A language code the UI supports. */
type Language = (typeof SUPPORTED_LANGUAGES)[number];

/** Language used on first load. */
export const DEFAULT_LANGUAGE: Language = "he";

/** Course sections linked from the side column, in display order. Each is a route under the course. */
export const COURSE_SECTIONS = ["ask", "tasks", "materials", "practice", "exams"] as const;

/** One section of a course. */
export type CourseSection = (typeof COURSE_SECTIONS)[number];

/** Accepted material files. Mirrors backend EXTRACTORS. */
export const MATERIAL_EXTENSIONS = [".pdf", ".txt", ".md"] as const;

/** Practice session sizes offered to the user. Backend allows 1..50. */
export const PRACTICE_COUNTS = [5, 10, 20] as const;
export const DEFAULT_PRACTICE_COUNT = 10;

/**
 * Graph stimulus drawing, in the units of a 100 x 100 viewBox (node coordinates from the API
 * are percentages of the same box). Nodes without coordinates sit on a circle, first on top.
 */
export const GRAPH_LAYOUT = {
  VIEW: 100,
  CENTER: 50,
  CIRCLE_RADIUS: 36,
  NODE_RADIUS: 6,
  /** Room between a node at a coordinate of 0 or 100 and the edge of the box. */
  NODE_MARGIN: 2,
  /** The contract's largest coordinate (COORDINATE_MAX): coordinates are percentages. */
  COORDINATE_MAX: 100,
  START_ANGLE: -Math.PI / 2,
  /** How far a weight label sits off its edge, so the line does not cross the text. */
  LABEL_OFFSET: 4,
} as const;

/**
 * KaTeX options: Hebrew inside `\\text{}` is allowed without console warnings, and a formula
 * it cannot parse shows its source in the theme's error colour (read from this CSS token).
 */
export const KATEX = { STRICT: "ignore", ERROR_COLOR_TOKEN: "--kh-error" } as const;

/** The arrowhead of a directed edge: a triangle in its own 10 x 10 box, tip at the line's end. */
export const GRAPH_ARROW = {
  VIEW_BOX: "0 0 10 10",
  PATH: "M 0 0 L 10 5 L 0 10 z",
  TIP_X: 10,
  TIP_Y: 5,
  SIZE: 5,
} as const;

/** Job states in which a job is still waiting or being worked on. */
export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = [JOB_STATUS.QUEUED, JOB_STATUS.RUNNING];
/** The state of a job that failed for good. */
export const FAILED_JOB_STATUS: JobStatus = JOB_STATUS.FAILED;
/** The job kind the ask page lists and creates. */
export const ASK_JOB_KIND: JobKind = JOB_KIND.ASK_LECTURE;
/** The job kind the exams page lists and creates. */
export const EXTRACT_TEMPLATE_JOB_KIND: JobKind = JOB_KIND.EXTRACT_TEMPLATE;
/** The default voice of a transcript; its rows carry no speaker label. */
export const DEFAULT_SPEAKER: SpeakerRole = SPEAKER_ROLE.LECTURER;

/** Task kinds in display order; tests/generated.test.ts fails if it drifts from the API enum. */
export const TASK_KINDS: readonly TaskKind[] = [
  TASK_KIND.HW,
  TASK_KIND.PROJECT,
  TASK_KIND.EXAM,
  TASK_KIND.QUIZ,
  TASK_KIND.OTHER,
];

/** The two views of a lecture page: its analysis (summary and exam radar) and its transcript. */
export const LECTURE_TAB = { ANALYSIS: "analysis", TRANSCRIPT: "transcript" } as const;

/** One lecture page view. */
export type LectureTab = (typeof LECTURE_TAB)[keyof typeof LECTURE_TAB];

/** Stages shown in the lecture analysis liquid-wave loader, in pipeline order. */
export const LOADER_STAGE = {
  RADAR: "radar",
  SUMMARY: "summary",
  CARDS: "cards",
  TASKS: "tasks",
} as const;

/** One stage of the lecture analysis loader. */
export type LoaderStage = (typeof LOADER_STAGE)[keyof typeof LOADER_STAGE];

/** Display order of stages in the lecture analysis step rail. */
export const LOADER_STAGES: readonly LoaderStage[] = [
  LOADER_STAGE.RADAR,
  LOADER_STAGE.SUMMARY,
  LOADER_STAGE.CARDS,
  LOADER_STAGE.TASKS,
];

/** Visual status of a loader stage or chunk box. */
export const LOADER_STATUS = {
  PENDING: "pending",
  ACTIVE: "active",
  DONE: "done",
} as const;

/** One visual status in the lecture loader. */
export type LoaderStatus = (typeof LOADER_STATUS)[keyof typeof LOADER_STATUS];

/**
 * Geometry and fill curve for the SVG liquid-wave chunk vessels.
 * The fill curve maps real streamed `chars_received` monotonically from MIN_ACTIVE_FILL toward
 * MAX_STREAMING_FILL (never time-based), snapping to 1.0 when the backend records completion.
 */
export const LIQUID_LOADER = {
  VIEW: 100,
  CORNER_RADIUS: 22,
  MIN_ACTIVE_FILL: 0.16,
  MAX_STREAMING_FILL: 0.88,
  CHARS_HALF_FILL: 1600,
  WAVE_Y_EXTRA: 12,
  WAVE_BACK_OFFSET: 4,
} as const;

/** Hebrew option badges inside flashcard multiple-choice options. */
export const FLASHCARD_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו"] as const;

/** Delay before a typed search filters the transcript. */
export const SEARCH_DEBOUNCE_MS = 200;

/** Transcript blocks rendered at once; "show more" adds another page. */
export const TRANSCRIPT_PAGE_SIZE = 200;

/** Recent "ask the lecture" questions shown in the ask tab. Backend allows 1..100. */
export const ASK_HISTORY_LIMIT = 10;

/** Extra transcript blocks rendered past a deep-linked one, so it is not the last on screen. */
export const DEEP_LINK_MARGIN = 20;

/** First wait before reopening a job's event stream that the browser gave up on (e.g. a 502 during a restart). */
export const SSE_RECONNECT_MS = 1500;

/** Longest wait between reopen attempts; the wait doubles from `SSE_RECONNECT_MS` up to this. */
export const SSE_RECONNECT_MAX_MS = 30_000;

/** How long a success toast stays on screen. */
export const TOAST_MS = 3000;

/** Browser-local storage keys. Convenience memory only; the server never reads them. */
export const STORAGE_KEYS = {
  lastCourse: "kh.lastCourse",
  openedLectures: "kh.openedLectures",
  /** Prefix of one mock exam attempt's unsent answers; the attempt id follows a dot. */
  examDraft: "kh.examDraft",
} as const;

/** Route patterns for the router. */
export const ROUTE_PATTERNS = {
  home: "/",
  status: "/status",
  course: "/courses/:courseId",
  /** Relative to the course route. */
  lecture: "lectures/:lectureId",
  /** Relative to the course route. */
  mockExamAttempt: "exams/:examId/attempts/:attemptId",
} as const;

/** Route builders for links, so links and the router cannot drift apart. */
export const ROUTES = {
  home: "/",
  status: "/status",
  course: (courseId: number) => `/courses/${courseId}`,
  section: (courseId: number, section: CourseSection) => `/courses/${courseId}/${section}`,
  lecture: (courseId: number, lectureId: number) => `/courses/${courseId}/lectures/${lectureId}`,
  practiceLecture: (courseId: number, lectureId: number) =>
    `/courses/${courseId}/practice?${SEARCH_PARAMS.lecture}=${lectureId}`,
  askLecture: (courseId: number, lectureId?: number) =>
    lectureId
      ? `/courses/${courseId}/ask?${SEARCH_PARAMS.lecture}=${lectureId}`
      : `/courses/${courseId}/ask`,
  lectureSegment: (courseId: number, lectureId: number, segIndex: number) =>
    `/courses/${courseId}/lectures/${lectureId}?${SEARCH_PARAMS.segment}=${segIndex}`,
  mockExamAttempt: (courseId: number, examId: number, attemptId: number) =>
    `/courses/${courseId}/exams/${examId}/attempts/${attemptId}`,
  zoomImport: "/import/zoom",
} as const;
