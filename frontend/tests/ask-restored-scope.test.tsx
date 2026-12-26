/**
 * The scope of a restored Ask draft: it outlives the send, and a lecture that is gone is no scope.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useAskComposer } from "../src/hooks/useAskComposer";
import { clearSentAskDraft } from "../src/hooks/useAskDraft";
import { LECTURE } from "./fixtures";

const COURSE_ID = 1;
const QUESTION = "שאלה";

/**
 * Open the course page's composer with a question already saved for a lecture.
 *
 * @param lectureId The saved scope.
 * @returns The rendered hook.
 */
function restore(lectureId: number) {
  const saved = JSON.stringify({ question: QUESTION, lectureId });
  window.sessionStorage.setItem(`kh.askDraft.${COURSE_ID}`, saved);
  return renderHook(() =>
    useAskComposer({ courseId: COURSE_ID, lectures: [LECTURE], initialLectureId: null }),
  );
}

afterEach(() => window.sessionStorage.clear());

describe("A restored Ask draft", () => {
  it("keeps its lecture picked after it was sent unchanged", () => {
    const { result } = restore(LECTURE.id);
    act(() => clearSentAskDraft(COURSE_ID, undefined, QUESTION));
    expect(result.current.question).toBe("");
    expect(result.current.scope).toBe(LECTURE.id);
  });

  it("falls back to all lectures when its lecture is not in the course any more", () => {
    const { result } = restore(LECTURE.id + 1);
    expect(result.current.question).toBe(QUESTION);
    expect(result.current.scope).toBeNull();
  });
});
