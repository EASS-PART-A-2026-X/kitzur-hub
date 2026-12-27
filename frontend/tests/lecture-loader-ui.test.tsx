/**
 * Component tests for the lecture analysis loader: three lanes that run at once.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JOB_EVENT_TYPE } from "../src/api/generated";
import { LectureAnalysisLoader } from "../src/components/lecture/LectureAnalysisLoader";
import { LiquidVessel } from "../src/components/lecture/LiquidVessel";
import { LIQUID_LOADER, LOADER_STATUS } from "../src/config/constants";
import { LANE_STATE } from "../src/config/loader";
import type { JobProgress, JobStep } from "../src/hooks/useJobEvents";
import { renderWithProviders } from "./render";

/** The radar has scanned, two of three chunks are being written and the first is done. */
const RUNNING_STEPS: JobStep[] = [
  { type: JOB_EVENT_TYPE.ATTEMPT_STARTED, attempt: 1 },
  {
    type: JOB_EVENT_TYPE.RADAR_SCANNED,
    segments: 90,
    candidates: 4,
    candidate_marks: [0.1, 0.4, 0.6, 0.9],
  },
  {
    type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT,
    total_chunks: 3,
    segments: 90,
    chunk_starts: [0, 920, 3725],
  },
  { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 1, total: 3 },
  { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 2, total: 3 },
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 1, total: 3 },
];

/** Every lane has finished. */
const DONE_STEPS: JobStep[] = [
  ...RUNNING_STEPS,
  { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 4, hits: 2, hit_marks: [0.4, 0.9] },
  { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 3, total: 3 },
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 2, total: 3 },
  { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 3, total: 3 },
  { type: JOB_EVENT_TYPE.TASKS_EXTRACTED, candidates: 2, tasks: 1 },
  { type: JOB_EVENT_TYPE.SUMMARY_WRITTEN, sections: 7, terms: 4 },
];

/**
 * Render the loader for a list of measured job events.
 *
 * @param steps Events of the running job.
 * @returns The loader's lanes, in display order.
 */
function renderLanes(steps: JobStep[]): HTMLElement[] {
  const progress: JobProgress = { attempt: 1, steps };
  renderWithProviders(<LectureAnalysisLoader progress={progress} />);
  const lanes = screen.getByRole("list", { name: "שלבי סיכום ההרצאה" });
  return within(lanes)
    .getAllByRole("listitem")
    .filter((item) => item.classList.contains("kh-lane"));
}

describe("LectureAnalysisLoader", () => {
  it("runs the radar, summary and tasks lanes at once, with no cards lane", () => {
    const lanes = renderLanes(RUNNING_STEPS);
    expect(lanes).toHaveLength(3);
    const [radar, summary, tasks] = lanes;
    expect(radar).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
    expect(within(radar).getByText("בודקים 4 רמזים אפשריים")).toBeInTheDocument();
    expect(summary).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
    expect(tasks).toHaveAttribute("data-status", LOADER_STATUS.ACTIVE);
    expect(screen.queryByText("כרטיסיות")).toBeNull();
    expect(screen.getByText("3 שלבים רצים במקביל")).toBeInTheDocument();
  });

  it("labels each summary vessel by where its part of the lecture starts", () => {
    const [, summary] = renderLanes(RUNNING_STEPS);
    expect(within(summary).getByText("חלקים: 1 / 3")).toBeInTheDocument();
    expect(within(summary).getByRole("img", { name: "0:00: הושלם" })).toBeInTheDocument();
    expect(within(summary).getByRole("img", { name: "15:20: נכתב" })).toBeInTheDocument();
    expect(within(summary).getByRole("img", { name: "1:02:05: ממתין" })).toBeInTheDocument();
  });

  it("draws one strip tick per suspicious moment, then the hits once the radar is done", () => {
    const [running] = renderLanes(RUNNING_STEPS);
    const strip = within(running).getByRole("img", { name: "מיקום הרמזים בהרצאה" });
    expect(strip.querySelectorAll(".kh-strip-candidate")).toHaveLength(4);
    expect(strip.querySelectorAll(".kh-strip-hit")).toHaveLength(0);
  });

  it("keeps a waiting radar on standby, with no sweep and no scanner", () => {
    const [radar] = renderLanes([{ type: JOB_EVENT_TYPE.QUEUED, position: 1 }]);
    expect(radar).toHaveAttribute("data-status", LOADER_STATUS.PENDING);
    expect(radar.querySelector(".kh-scope-hub")).not.toBeNull();
    expect(radar.querySelector(".kh-scope-sweep")).toBeNull();
    expect(radar.querySelector(".kh-strip-scan")).toBeNull();
  });

  it("sweeps the scope and scans the strip while the radar runs, before any mark arrives", () => {
    const [radar] = renderLanes([{ type: JOB_EVENT_TYPE.ATTEMPT_STARTED, attempt: 1 }]);
    expect(radar.querySelector(".kh-scope-sweep .kh-scope-arm")).not.toBeNull();
    expect(radar.querySelector(".kh-strip-scan")).toHaveAttribute("aria-hidden", "true");
    expect(radar.querySelectorAll(".kh-scope-candidate")).toHaveLength(0);
  });

  it("shows each moment being checked as a dim blip with an echo, and no ping yet", () => {
    const [radar] = renderLanes(RUNNING_STEPS);
    expect(radar.querySelectorAll(".kh-scope-candidate")).toHaveLength(4);
    expect(radar.querySelectorAll(".kh-scope-echo-dot")).toHaveLength(4);
    expect(radar.querySelectorAll(".kh-scope-blip, .kh-scope-ping")).toHaveLength(0);
  });

  it("swaps the checked moments for pinging hits and stops the sweep once classified", () => {
    const [radar] = renderLanes(DONE_STEPS);
    expect(radar.querySelectorAll(".kh-scope-blip")).toHaveLength(2);
    expect(radar.querySelectorAll(".kh-scope-ping")).toHaveLength(2);
    expect(radar.querySelectorAll(".kh-scope-candidate, .kh-strip-candidate")).toHaveLength(0);
    expect(radar.querySelector(".kh-scope-sweep")).toBeNull();
    expect(radar.querySelector(".kh-scope-echo")).toBeNull();
    expect(radar.querySelector(".kh-strip-scan")).toBeNull();
  });

  it("shows every lane's result when the analysis is done", () => {
    const [radar, summary, tasks] = renderLanes(DONE_STEPS);
    expect(within(radar).getByText("שני רמזים למבחן · נבדקו: 4")).toBeInTheDocument();
    expect(radar.querySelectorAll(".kh-scope-blip")).toHaveLength(2);
    expect(radar.querySelectorAll(".kh-strip-hit")).toHaveLength(2);
    expect(within(summary).getByText("נושאים: 7 · מונחים: 4")).toBeInTheDocument();
    expect(within(tasks).getByText("משימה אחת נוספה לרשימה")).toBeInTheDocument();
    expect(screen.getByText("שומרים ופותחים את הסיכום...")).toBeInTheDocument();
    expect(document.querySelectorAll(".kh-ll-card > .kh-ll-bar")).toHaveLength(1);
  });

  it("names the one lane still running and a lone hint in the singular", () => {
    const steps: JobStep[] = [
      ...DONE_STEPS.filter((step) => step.type !== JOB_EVENT_TYPE.SUMMARY_WRITTEN),
      { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 1, hits: 1, hit_marks: [0.4] },
    ];
    const [radar] = renderLanes(steps);
    expect(within(radar).getByText("רמז אחד למבחן · נבדקו: 1")).toBeInTheDocument();
    expect(screen.getByText("שלב אחד רץ")).toBeInTheDocument();
  });

  it("keeps every running lane moving, with the summary lane in the middle", () => {
    const lanes = renderLanes(RUNNING_STEPS);
    expect(lanes.map((lane) => within(lane).getAllByText(/./)[0].textContent)).toEqual([
      "רמזים למבחן",
      "סיכום",
      "משימות",
    ]);
    for (const lane of lanes) {
      expect(lane).toHaveAttribute("data-state", LANE_STATE.RUNNING);
      expect(lane).toHaveClass("kh-lane-running");
      expect(lane.querySelector(".kh-lane-trace")).not.toBeNull();
    }
    expect(lanes[0].querySelector(".kh-scope-arm")).not.toBeNull();
  });

  it("settles a finished lane that found nothing to a still row with its label", () => {
    const steps: JobStep[] = [
      ...RUNNING_STEPS,
      { type: JOB_EVENT_TYPE.TASKS_EXTRACTED, candidates: 0, tasks: 0 },
    ];
    const [radar, , tasks] = renderLanes(steps);
    expect(tasks).toHaveAttribute("data-state", LANE_STATE.SETTLED);
    expect(tasks).not.toHaveClass("kh-lane-running");
    expect(tasks.querySelector(".kh-lane-trace")).toBeNull();
    expect(within(tasks).getByText("לא נמצאו משימות")).toBeInTheDocument();
    expect(radar).toHaveClass("kh-lane-running");
  });

  it("never shows a streamed character count", () => {
    renderLanes([...RUNNING_STEPS, { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 900 }]);
    expect(screen.queryByText(/900/)).toBeNull();
    expect(screen.queryByText(/תווים/)).toBeNull();
  });

  it("leads the chunks into a synthesis tile that waits, works and completes", () => {
    const chunksDone = DONE_STEPS.filter((step) => step.type !== JOB_EVENT_TYPE.SUMMARY_WRITTEN);
    const cases = [
      { steps: RUNNING_STEPS, name: "סקירה ומילון: ממתינים", status: LOADER_STATUS.PENDING },
      { steps: chunksDone, name: "סקירה ומילון: נכתבים", status: LOADER_STATUS.ACTIVE },
      { steps: DONE_STEPS, name: "סקירה ומילון: הושלמו", status: LOADER_STATUS.DONE },
    ];
    for (const { steps, name, status } of cases) {
      const [, summary] = renderLanes(steps);
      const tile = within(summary).getByRole("img", { name });
      expect(tile).toHaveAttribute("data-status", status);
      expect(tile.querySelector(".kh-ll-bar") !== null).toBe(status === LOADER_STATUS.ACTIVE);
      expect(tile.querySelector(".kh-vessel-check") !== null).toBe(status === LOADER_STATUS.DONE);
      cleanup();
    }
  });

  it("says the chunks are ready while the overview is written, with no finishing bar yet", () => {
    const steps = DONE_STEPS.filter((step) => step.type !== JOB_EVENT_TYPE.SUMMARY_WRITTEN);
    const [, summary] = renderLanes(steps);
    expect(within(summary).getByText(/^כל החלקים מוכנים/)).toBeInTheDocument();
    expect(document.querySelector(".kh-ll-card > .kh-ll-bar")).toBeNull();
  });

  it("says it is starting, not saving, before the first event arrives", () => {
    renderLanes([]);
    expect(screen.getByText("מתחילים...")).toBeInTheDocument();
    expect(document.querySelector(".kh-ll-bar")).toBeNull();
  });
});

describe("LiquidVessel", () => {
  /** Deepest point of the front wave's surface: its 8-unit baseline plus half its 7-unit swing. */
  const FRONT_TROUGH = 11.5;

  it("covers the whole box when done, with no second clip cutting its corners", () => {
    renderWithProviders(<LiquidVessel label="0:00" ariaLabel="v" status={LOADER_STATUS.DONE} />);
    const vessel = screen.getByRole("img", { name: "v" });
    expect(vessel.querySelector("clipPath, [clip-path]")).toBeNull();
    expect(vessel.querySelector("svg")).toHaveAttribute("preserveAspectRatio", "none");
    const level = vessel.querySelector(".kh-liquid-level")?.getAttribute("transform");
    expect(level).toBe(`translate(0 ${-LIQUID_LOADER.WAVE_Y_EXTRA})`);
    expect(LIQUID_LOADER.WAVE_Y_EXTRA - FRONT_TROUGH).toBeGreaterThan(
      LIQUID_LOADER.WAVE_BACK_OFFSET,
    );
  });
});
