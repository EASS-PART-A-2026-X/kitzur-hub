/**
 * The answers of a running exam: kept in localStorage and shared with other tabs on the same
 * attempt.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { queryKeys } from "../api/keys";
import {
  applyDraftChanges,
  type ExamDrafts,
  type ExamPartDraft,
  examDraftKey,
  parseExamDraft,
  readExamDraft,
  writeExamDraft,
} from "../lib/examDraft";
import { EMPTY_DRAFT } from "../lib/practice";
import { parseJson } from "../lib/storage";

/** The answers on screen, and whether the last change reached localStorage. */
interface DraftState {
  drafts: ExamDrafts;
  saved: boolean;
}

/**
 * Hold an attempt's answers.
 *
 * Developer note: every write starts from what is stored now, because another tab may have
 * answered since. After a failed write the stored copy is older than the screen, so the screen
 * wins until a write succeeds.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began, as the server sent it.
 * @returns The answers, whether they are saved, `latest()` for the newest answers of all tabs
 *   and `update()` to change one part.
 */
export function useExamDraft(attemptId: number, startedAt: string) {
  const client = useQueryClient();
  const [state, setState] = useState<DraftState>(() => ({
    drafts: readExamDraft(attemptId, startedAt),
    saved: true,
  }));
  const current = useRef(state);

  /** Show a new state and make it the base of the next change, even before the next render. */
  const keep = useCallback((next: DraftState) => {
    current.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    /** Take over what another tab changed; a removed draft means that tab cleared its last answer or submitted. */
    const onStorage = (event: StorageEvent) => {
      if (event.key !== examDraftKey(attemptId)) return;
      const after = parseExamDraft(parseJson(event.newValue, null), startedAt);
      if (Object.keys(after).length === 0) {
        void client.invalidateQueries({ queryKey: queryKeys.mockExams.attempt(attemptId) });
      }
      const before = parseExamDraft(parseJson(event.oldValue, null), startedAt);
      const { drafts, saved } = current.current;
      keep({ drafts: applyDraftChanges(drafts, before, after), saved });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [attemptId, startedAt, client, keep]);

  /** The answers on screen with anything another tab stored since. */
  const latest = (): ExamDrafts => {
    const { drafts, saved } = current.current;
    return saved ? applyDraftChanges(drafts, {}, readExamDraft(attemptId, startedAt)) : drafts;
  };

  /** Merge a change into one part's draft and save it. */
  const update = (questionId: number, partId: string, change: Partial<ExamPartDraft>) => {
    const all = latest();
    const own = all[questionId] ?? {};
    const part = { ...(own[partId] ?? EMPTY_DRAFT), ...change };
    const drafts = { ...all, [questionId]: { ...own, [partId]: part } };
    keep({ drafts, saved: writeExamDraft(attemptId, startedAt, drafts) });
  };

  return { ...state, latest, update };
}
