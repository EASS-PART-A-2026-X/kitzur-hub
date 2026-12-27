/**
 * Scrolls the lecture summary to where the student should be: a topic they chose, or the place
 * they left for the transcript.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { SummarySection } from "../api/types";
import { LECTURE_TAB, type LectureTab } from "../config/constants";
import { type TopicPlace, topicOfSegment } from "../lib/lectureAnalysis";
import { scrollToTimelineTopic } from "../lib/lectureTimeline";

interface SummaryPlaceOptions {
  /** The open tab. */
  tab: LectureTab;
  /** Open a tab. */
  show: (tab: LectureTab) => void;
  /** The summary's topics, once loaded. */
  sections: readonly SummarySection[] | undefined;
  /** The transcript block the student is looking at, or null. */
  target: number | null;
  /** Called with a chosen topic that has no card on the page. */
  onMissing: (topic: TopicPlace) => void;
}

/**
 * Move to a summary topic from any tab, and return from the transcript to where it was opened.
 *
 * Developer note: the exact scroll position is kept only while the page is open. After a reload
 * or on a shared link there is none, so the return goes to the topic that covers the linked block.
 *
 * @param options The open tab, the summary's topics and the linked block.
 * @returns `goTo` a topic, `leave` before opening the transcript, and `goBack` from it.
 */
export function useSummaryPlace({ tab, show, sections, target, onMissing }: SummaryPlaceOptions) {
  const [pending, setPending] = useState<TopicPlace | null>(null);
  const leftAt = useRef<number | null>(null);
  const missing = useRef(onMissing);
  missing.current = onMissing;

  // Before paint, so the summary never shows at the transcript's scroll position first.
  useLayoutEffect(() => {
    if (tab !== LECTURE_TAB.ANALYSIS) return;
    const top = leftAt.current;
    leftAt.current = null;
    if (pending !== null) {
      if (!scrollToTimelineTopic(pending)) missing.current(pending);
      setPending(null);
    } else if (top !== null) {
      window.scrollTo({ top, behavior: "instant" });
    }
  }, [tab, pending]);

  /** Show a topic, opening the summary first if needed. @param topic The topic. */
  const goTo = (topic: TopicPlace) => {
    setPending(topic);
    if (tab !== LECTURE_TAB.ANALYSIS) show(LECTURE_TAB.ANALYSIS);
  };

  /** Remember the place in the summary, just before the transcript opens. */
  const leave = () => {
    if (tab === LECTURE_TAB.ANALYSIS) leftAt.current = window.scrollY;
  };

  /** Return from the transcript to the summary. */
  const goBack = () => {
    const topic =
      leftAt.current === null && target !== null ? topicOfSegment(sections ?? [], target) : null;
    if (topic !== null) goTo(topic);
    else show(LECTURE_TAB.ANALYSIS);
  };

  return { goTo, leave, goBack };
}
