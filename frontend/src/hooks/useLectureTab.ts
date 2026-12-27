/**
 * The open part of a lecture page, kept in the URL so a reload or a shared link opens it again.
 */
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import type { Segment } from "../api/types";
import { LECTURE_TAB, type LectureTab, SEARCH_PARAMS } from "../config/constants";
import { linkedSegment } from "../lib/deepLink";

/** The open tab, the linked transcript block and the ways to move between them. */
interface LectureTabState {
  tab: LectureTab;
  /** The transcript block a deep link points at, or null. */
  target: number | null;
  /** Open a tab. */
  show: (next: LectureTab) => void;
  /** Open the transcript at a block. */
  openAt: (segmentIndex: number) => void;
}

/**
 * Read and change the open tab.
 *
 * Developer note: a named tab wins. Without one, a deep link (`?seg=`, `?t=`) opens the
 * transcript and anything else the summary, so links saved before tabs were named still work.
 * Moving between tabs replaces the history entry, so Back leaves the lecture; opening the
 * transcript adds one, so Back returns from it.
 *
 * @param segments The lecture's transcript.
 * @returns The open tab, the linked block and the handlers.
 */
export function useLectureTab(segments: Segment[]): LectureTabState {
  const [params, setParams] = useSearchParams();
  const target = useMemo(() => linkedSegment(segments, params), [segments, params]);
  const named = Object.values(LECTURE_TAB).find((tab) => tab === params.get(SEARCH_PARAMS.tab));
  const tab = named ?? (target === null ? LECTURE_TAB.ANALYSIS : LECTURE_TAB.TRANSCRIPT);

  return {
    tab,
    target,
    show: (next) =>
      setParams(next === LECTURE_TAB.ANALYSIS ? {} : { [SEARCH_PARAMS.tab]: next }, {
        replace: next !== LECTURE_TAB.TRANSCRIPT,
      }),
    openAt: (segmentIndex) => setParams({ [SEARCH_PARAMS.segment]: String(segmentIndex) }),
  };
}
