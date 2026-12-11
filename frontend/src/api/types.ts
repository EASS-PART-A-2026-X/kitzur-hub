/**
 * Friendly names for the generated schema types. Components import from here,
 * never from schema.d.ts directly.
 */
import type { components } from "./schema";

type Schemas = components["schemas"];

export type Course = Schemas["CoursePublic"];
export type CourseCreate = Schemas["CourseCreate"];
export type CourseUpdate = Schemas["CourseUpdate"];

export type Task = Schemas["TaskPublic"];
export type TaskCreate = Schemas["TaskCreate"];
export type TaskUpdate = Schemas["TaskUpdate"];
export type TaskKind = Schemas["TaskKind"];
export type TaskStatus = Schemas["TaskStatus"];

export type Lecture = Schemas["LecturePublic"];
export type LectureDetail = Schemas["LectureDetail"];
export type LectureUpdate = Schemas["LectureUpdate"];
export type Segment = Schemas["Segment"];

export type Material = Schemas["MaterialPublic"];
export type MaterialDetail = Schemas["MaterialDetail"];
export type MaterialKind = Schemas["MaterialKind"];
export type MaterialUpdate = Schemas["MaterialUpdate"];

export type PracticeQuestion = Schemas["QuestionPublic"];
export type QuestionType = Schemas["QuestionType"];
export type AttemptCreate = Schemas["AttemptCreate"];
export type AttemptResult = Schemas["AttemptResult"];
export type PracticeSummary = Schemas["PracticeSummary"];

export type Job = Schemas["JobPublic"];
export type AskLectureCreate = Schemas["AskLectureCreate"];

/** A transcript block an answer cites. Mirrors the citation dicts built in backend pipelines.py `validate_lecture_result`. */
export interface LectureCitation {
  lecture_id: number;
  lecture_title: string;
  seg_index: number;
  start_sec: number;
  end_sec: number;
  speaker: string;
  quote: string;
}

/** Result of a finished ask_lecture job (`Job.result` is untyped JSON). Mirrors backend pipelines.py `validate_lecture_result`. */
export interface AskLectureResult {
  supported: boolean;
  answer: string | null;
  citations: LectureCitation[];
  general_answer: string | null;
}

/**
 * Check that a value is a plain object.
 *
 * @param value Anything.
 * @returns True for a non-null, non-array object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Check one citation's shape.
 *
 * @param value One element of `citations`.
 * @returns True when every field has the expected type.
 */
function isCitation(value: unknown): value is LectureCitation {
  if (!isRecord(value)) return false;
  const numbers = ["lecture_id", "seg_index", "start_sec", "end_sec"];
  const strings = ["lecture_title", "speaker", "quote"];
  return (
    numbers.every((key) => typeof value[key] === "number") &&
    strings.every((key) => typeof value[key] === "string")
  );
}

/**
 * Read a job's free-form `result` as an ask_lecture result.
 *
 * Developer note: the OpenAPI schema types `result` as a generic object because
 * jobs of every kind share it, so the shape is checked here instead of cast.
 *
 * @param result `Job.result`.
 * @returns The typed result, or null when it is missing or malformed.
 */
export function parseAskResult(result: Job["result"]): AskLectureResult | null {
  if (!isRecord(result) || typeof result.supported !== "boolean") return null;
  const { answer, general_answer, citations } = result;
  const optionalText = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    supported: result.supported,
    answer: optionalText(answer),
    general_answer: optionalText(general_answer),
    citations: Array.isArray(citations) ? citations.filter(isCitation) : [],
  };
}
