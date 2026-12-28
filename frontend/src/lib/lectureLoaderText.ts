/**
 * Localized one-line states of the lecture analysis loader's lanes and its header.
 */
import type { TFunction } from "i18next";
import { LOADER_STATUS, type LoaderStatus } from "../config/constants";
import { formatClock } from "./format";
import type { ChunkVessel, LectureLoaderState } from "./lectureLoader";

/**
 * Return the header line under the loader title.
 *
 * @param state Derived loader state.
 * @param t Translation function.
 * @returns Queue, retry, saving, starting or how many lanes are still running.
 */
export function headerLine(state: LectureLoaderState, t: TFunction): string {
  if (state.queuePosition !== null) {
    return t("lectureAnalysis.loader.queued", { position: state.queuePosition });
  }
  if (state.retrying) return t("lectureAnalysis.loader.retrying");
  if (state.finishing) return t("lectureAnalysis.loader.finishing");
  const lanes = [state.radar, state.summary, state.tasks];
  const running = lanes.filter((lane) => lane.status === LOADER_STATUS.ACTIVE).length;
  if (running === 0) return t("lectureAnalysis.loader.starting");
  return t("lectureAnalysis.loader.running", { count: running });
}

/**
 * Return the radar lane's state line.
 *
 * @param state Derived loader state.
 * @param t Translation function.
 * @returns The line.
 */
export function radarLine(state: LectureLoaderState, t: TFunction): string {
  const { radar } = state;
  if (radar.status === LOADER_STATUS.DONE) {
    return t("lectureAnalysis.loader.radar.hits", {
      count: radar.hits ?? 0,
      candidates: radar.candidates ?? 0,
    });
  }
  if (radar.status === LOADER_STATUS.PENDING) return t("lectureAnalysis.loader.radar.waiting");
  return radar.candidates === null
    ? t("lectureAnalysis.loader.radar.scanning")
    : t("lectureAnalysis.loader.radar.checking", { count: radar.candidates });
}

/**
 * Return the summary lane's state line.
 *
 * @param state Derived loader state.
 * @param t Translation function.
 * @returns The line.
 */
export function summaryLine(state: LectureLoaderState, t: TFunction): string {
  const { summary } = state;
  if (summary.status === LOADER_STATUS.DONE) {
    return t("lectureAnalysis.loader.summary.done", {
      sections: summary.sections ?? 0,
      terms: summary.terms ?? 0,
    });
  }
  if (summary.status === LOADER_STATUS.PENDING) return t("lectureAnalysis.loader.summary.waiting");
  if (summary.writingOverview) return t("lectureAnalysis.loader.summary.overview");
  if (summary.chunks.length === 0) return t("lectureAnalysis.loader.summary.planning");
  return t("lectureAnalysis.loader.summary.chunks", {
    done: summary.done,
    total: summary.chunks.length,
  });
}

/**
 * Return the tasks lane's state line.
 *
 * @param state Derived loader state.
 * @param t Translation function.
 * @returns The line.
 */
export function tasksLine(state: LectureLoaderState, t: TFunction): string {
  const { tasks } = state;
  if (tasks.status === LOADER_STATUS.DONE) {
    return t("lectureAnalysis.loader.tasks.found", { count: tasks.found ?? 0 });
  }
  return tasks.status === LOADER_STATUS.PENDING
    ? t("lectureAnalysis.loader.tasks.waiting")
    : t("lectureAnalysis.loader.tasks.reading");
}

/**
 * Return a chunk vessel's short label: where its part of the lecture starts.
 *
 * @param chunk The chunk vessel.
 * @returns A clock time such as "15:20", or the chunk number when the start is unknown.
 */
export function chunkLabel(chunk: ChunkVessel): string {
  return chunk.startSec === null ? String(chunk.index) : formatClock(chunk.startSec);
}

/**
 * Return a chunk vessel's spoken label for screen readers.
 *
 * @param chunk The chunk vessel.
 * @param t Translation function.
 * @returns The label with the chunk's state.
 */
export function chunkAriaLabel(chunk: ChunkVessel, t: TFunction): string {
  const time = chunkLabel(chunk);
  if (chunk.status === LOADER_STATUS.DONE) {
    return t("lectureAnalysis.loader.summary.chunkDone", { time });
  }
  return chunk.status === LOADER_STATUS.ACTIVE
    ? t("lectureAnalysis.loader.summary.chunkActive", { time })
    : t("lectureAnalysis.loader.summary.chunkWaiting", { time });
}

/**
 * Return the synthesis tile's spoken label for screen readers.
 *
 * @param status The synthesis step's status.
 * @param t Translation function.
 * @returns The label with the step's state.
 */
export function synthesisAriaLabel(status: LoaderStatus, t: TFunction): string {
  if (status === LOADER_STATUS.DONE) return t("lectureAnalysis.loader.summary.synthesisDone");
  return status === LOADER_STATUS.ACTIVE
    ? t("lectureAnalysis.loader.summary.synthesisActive")
    : t("lectureAnalysis.loader.summary.synthesisWaiting");
}
