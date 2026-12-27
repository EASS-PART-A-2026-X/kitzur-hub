/**
 * Constants and helpers for forms, upload dropzones and date fields.
 */
import type { Accept } from "react-dropzone";

/** Error codes returned by react-dropzone when rejecting a file locally. */
export const DROPZONE_ERROR_CODE = {
  TOO_LARGE: "file-too-large",
  INVALID_TYPE: "file-invalid-type",
} as const;

/** Native HTML date input types supported by DateField. */
export const DATE_INPUT_TYPE = {
  DATE: "date",
  DATETIME_LOCAL: "datetime-local",
} as const;

/** One native date input type. */
export type DateInputType = (typeof DATE_INPUT_TYPE)[keyof typeof DATE_INPUT_TYPE];

/** Show "retry all failed" only when more than one upload row can be retried. */
export const MIN_RETRY_ALL_COUNT = 2;

/** How long a toast with an undo button stays: long enough to read it and reach the button. */
export const UNDO_TOAST_MS = 10_000;

/** A task's share of the course grade, in percent. tests/exam-limits.test.ts fails on drift. */
export const WEIGHT_PCT_MIN = 0;
export const WEIGHT_PCT_MAX = 100;

/** Matches complete YYYY-MM-DD or YYYY-MM-DDTHH:mm[:ss] input values before formatting. */
export const ISO_DATE_VALUE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/;

/** MIME type for each extension the backend upload endpoints accept. */
const EXTENSION_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
  ".vtt": "text/vtt",
};

/** Fallback MIME type when an extension has no explicit entry in EXTENSION_MIME. */
const FALLBACK_MIME = "application/octet-stream";

/**
 * Build a react-dropzone `accept` map from a backend extension list.
 *
 * @param extensions Lowercase dot-prefixed extensions (e.g. `[".pdf", ".txt"]`).
 * @returns Map of MIME type to extension list for Dropzone.
 */
export function acceptForExtensions(extensions: readonly string[]): Accept {
  const accept: Record<string, string[]> = {};
  for (const ext of extensions) {
    const mime = EXTENSION_MIME[ext] ?? FALLBACK_MIME;
    const list = accept[mime] ?? [];
    list.push(ext);
    accept[mime] = list;
  }
  return accept;
}

/**
 * Check whether a filename ends with one of the accepted extensions (case-insensitive).
 *
 * @param filename Uploaded file name.
 * @param extensions Allowed lowercase dot-prefixed extensions.
 * @returns True when the filename's extension is allowed.
 */
export function hasAcceptedExtension(filename: string, extensions: readonly string[]): boolean {
  const lower = filename.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext));
}
