/**
 * Component tests for the lecture analysis loader: the icon rail and the per-phase stage panels.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ANSWER_MODE, JOB_EVENT_TYPE } from "../src/api/generated";
import { LectureAnalysisLoader } from "../src/components/lecture/LectureAnalysisLoader";
import { LOADER_STATUS } from "../src/config/constants";
import type { JobProgress, JobStep } from "../src/hooks/useJobEvents";
import { renderWithProviders } from "./render";

const MODEL = "test";

/** Events up to the second of three summary chunks streaming. */
const CHUNK_STEPS: JobStep[] = [
  { type: JOB_EVENT_TYPE.ATTEMPT_STARTED, attempt: 1 },
  { type: JOB_EVENT_TYPE.RADAR_SCANNED, segments: 90, candidates: 4 },
  { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 4, hits: 2 },
  { type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT, total_chunks: 3, segments: 90 },
  { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: MODEL, mode: ANSWER_MODE.LECTURE_SUMMARY },
  { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 900 },
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 1, total: 3 },
  { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: MODEL, mode: ANSWER_MODE.LECTURE_SUMMARY },
  { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 600 },
];

/** Events up to the final merge of all three chunks streaming. */
const MERGE_STEPS: JobStep[] = [
  ...CHUNK_STEPS,
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 2, total: 3 },
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 3, total: 3 },
  { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: MODEL, mode: ANSWER_MODE.LECTURE_SUMMARY },
  { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 350 },
];

/** Events up to the flashcards stream. */
const CARDS_STEPS: JobStep[] = [
  ...MERGE_STEPS,
  { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: MODEL, mode: ANSWER_MODE.LECTURE_CARDS },
  { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 480 },
];

/** Events up to the tasks stream. */
const TASKS_STEPS: JobStep[] = [
  ...CARDS_STEPS,
  { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: MODEL, mode: ANSWER_MODE.LECTURE_TASKS },
  { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 120 },
];

/**
 * Render the loader for a list of measured job events.
 *
 * @param steps Events of the running job.
 * @returns The loader section element.
 */
function renderLoader(steps: JobStep[]): HTMLElement {
  const progress: JobProgress = { attempt: 1, steps };
  renderWithProviders(<LectureAnalysisLoader progress={progress} />);
  return screen.getByTestId("job-progress");
}

/**
 * Return the rail steps in display order.
 *
 * @param loader The loader section.
 * @returns The step list items.
 */
function railSteps(loader: HTMLElement): HTMLElement[] {
  return within(loader)
    .getAllByRole("listitem")
    .filter((li) => li.classList.contains("kh-ll-step"));
}

describe("LectureAnalysisLoader", () => {
  it("marks the active step and shows stage icons, with checks on finished steps", () => {
    const loader = renderLoader(CHUNK_STEPS);
    const [radar, summary, cards, tasks] = railSteps(loader);
    expect(radar).toHaveAttribute("data-status", LOADER_STATUS.DONE);
    expect(radar.querySelector(".tabler-icon-check")).not.toBeNull();
    expect(summary).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
    expect(summary.querySelector(".tabler-icon-file-text")).not.toBeNull();
    expect(cards.querySelector(".tabler-icon-cards")).not.toBeNull();
    expect(tasks.querySelector(".tabler-icon-list-check")).not.toBeNull();
  });

  it("shows the radar panel with the segment count first", () => {
    const loader = renderLoader(CHUNK_STEPS.slice(0, 2));
    expect(within(loader).getByText("סורקים את ההרצאה לרמזים למבחן")).toBeInTheDocument();
    expect(within(loader).getByText(/עוברים על 90 מקטעים/)).toBeInTheDocument();
  });

  it("shows the chunk grid, then the final summary writing panel while merging", () => {
    const chunks = renderLoader(CHUNK_STEPS);
    expect(within(chunks).getByText("התקדמות חלקי ההרצאה (1 מתוך 3)")).toBeInTheDocument();
    expect(within(chunks).getByRole("img", { name: "חלק 1 - הושלם" })).toBeInTheDocument();
    expect(within(chunks).queryByText("כותבים את הסיכום הסופי")).toBeNull();
    cleanup();

    const merge = renderLoader(MERGE_STEPS);
    expect(within(merge).getByText("כותבים את הסיכום הסופי")).toBeInTheDocument();
    const strip = within(merge).getByRole("list", { name: "חלקים שסוכמו" });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(3);
    expect(within(merge).getByRole("img", { name: "סיכום סופי - 350 תווים" })).toBeInTheDocument();
    expect(within(merge).queryByText(/התקדמות חלקי ההרצאה/)).toBeNull();
  });

  it("switches to the flashcards panel even though summary chunks exist", () => {
    const loader = renderLoader(CARDS_STEPS);
    expect(within(loader).getByText("יוצרים כרטיסיות תרגול")).toBeInTheDocument();
    expect(within(loader).queryByText(/התקדמות חלקי ההרצאה/)).toBeNull();
    expect(within(loader).queryByRole("img", { name: "חלק 1 - הושלם" })).toBeNull();
    expect(railSteps(loader)[2]).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
  });

  it("switches to the tasks panel in the last stage", () => {
    const loader = renderLoader(TASKS_STEPS);
    expect(within(loader).getByText("מחלצים משימות מההרצאה")).toBeInTheDocument();
    expect(within(loader).queryByText("יוצרים כרטיסיות תרגול")).toBeNull();
    const steps = railSteps(loader);
    expect(steps[3]).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
    expect(steps[2].querySelector(".tabler-icon-check")).not.toBeNull();
  });
});
