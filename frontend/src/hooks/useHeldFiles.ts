/**
 * Files chosen for upload but not sent yet, each with its own kind and past exam date.
 */
import { useState } from "react";
import { MATERIAL_KIND } from "../api/generated";
import type { MaterialKind } from "../api/types";
import type { ExamDate } from "../components/ExamDateFields";

/** No past exam date chosen. */
const NO_DATE: ExamDate = { examYear: null, examTerm: null };

/** One waiting file, keyed so two files with one name stay apart. */
export interface HeldFile {
  key: number;
  file: File;
  /** Null until the student says what the file is. */
  kind: MaterialKind | null;
  date: ExamDate;
}

/** One file with what it is, ready to send. */
export interface MaterialUpload {
  file: File;
  fields: { kind: MaterialKind } & ExamDate;
}

let nextKey = 0;

/**
 * Hook holding the waiting files.
 *
 * @returns The files, and handlers to add, describe, remove, clear and take them for upload.
 */
export function useHeldFiles() {
  const [held, setHeld] = useState<HeldFile[]>([]);

  /** Hold more files, without a kind. */
  const add = (files: File[]) =>
    setHeld((current) => [
      ...current,
      ...files.map((file) => ({ key: nextKey++, file, kind: null, date: NO_DATE })),
    ]);

  /** Set the kind of one file, or of all when no key is given; a new kind resets the date. */
  const setKind = (kind: MaterialKind, key?: number) =>
    setHeld((current) =>
      current.map((item) =>
        (key === undefined || item.key === key) && item.kind !== kind
          ? { ...item, kind, date: NO_DATE }
          : item,
      ),
    );

  /** Set one past exam's date. */
  const setDate = (date: ExamDate, key: number) =>
    setHeld((current) => current.map((item) => (item.key === key ? { ...item, date } : item)));

  /** Drop one file. */
  const remove = (key: number) => setHeld((current) => current.filter((item) => item.key !== key));

  /** Drop every file. */
  const clear = () => setHeld([]);

  /** Empty the list and return the files that have a kind. */
  const take = (): MaterialUpload[] => {
    clear();
    return held.flatMap(({ file, kind, date }) =>
      kind === null
        ? []
        : [{ file, fields: { kind, ...(kind === MATERIAL_KIND.PAST_EXAM ? date : NO_DATE) } }],
    );
  };

  return { held, add, setKind, setDate, remove, clear, take };
}
