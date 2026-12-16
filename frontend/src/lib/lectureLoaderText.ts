/**
 * Localized stage labels and concise facts for the lecture analysis liquid-wave loader.
 */
import type { TFunction } from "i18next";
import { LOADER_STAGE, LOADER_STATUS, type LoaderStage } from "../config/constants";
import type { LectureLoaderState } from "./lectureLoader";

/**
 * Return the localized short label of a pipeline stage.
 *
 * @param stage Which pipeline stage.
 * @param t Translation function.
 * @returns Short stage label.
 */
export function stageName(stage: LoaderStage, t: TFunction): string {
  switch (stage) {
    case LOADER_STAGE.RADAR:
      return t("lectureAnalysis.loader.stages.radar");
    case LOADER_STAGE.SUMMARY:
      return t("lectureAnalysis.loader.stages.summary");
    case LOADER_STAGE.CARDS:
      return t("lectureAnalysis.loader.stages.cards");
    case LOADER_STAGE.TASKS:
      return t("lectureAnalysis.loader.stages.tasks");
  }
}

/**
 * Return the localized active headline of a pipeline stage.
 *
 * @param stage Which pipeline stage.
 * @param t Translation function.
 * @returns Active headline text.
 */
export function stageActiveLine(stage: LoaderStage, t: TFunction): string {
  switch (stage) {
    case LOADER_STAGE.RADAR:
      return t("lectureAnalysis.loader.stageActive.radar");
    case LOADER_STAGE.SUMMARY:
      return t("lectureAnalysis.loader.stageActive.summary");
    case LOADER_STAGE.CARDS:
      return t("lectureAnalysis.loader.stageActive.cards");
    case LOADER_STAGE.TASKS:
      return t("lectureAnalysis.loader.stageActive.tasks");
  }
}

/**
 * Concise user-facing fact shown underneath a stage in the step rail.
 *
 * @param stage Which pipeline stage.
 * @param state Derived loader state.
 * @param t Translation function.
 * @returns Short status fact, or null when the stage has not started yet.
 */
export function stageFact(
  stage: LoaderStage,
  state: LectureLoaderState,
  t: TFunction,
): string | null {
  const info = state.stages[stage];
  if (info.status === LOADER_STATUS.PENDING) return null;
  if (stage === LOADER_STAGE.RADAR) {
    if (info.status === LOADER_STATUS.DONE && state.radarHits !== null) {
      return t("lectureAnalysis.loader.stageFacts.radarHits", { count: state.radarHits });
    }
    if (info.chars > 0) return t("lectureAnalysis.loader.charsCount", { count: info.chars });
    return state.segments !== null
      ? t("lectureAnalysis.loader.stageFacts.segmentsCount", { count: state.segments })
      : null;
  }
  if (stage === LOADER_STAGE.SUMMARY) {
    if (info.status === LOADER_STATUS.DONE) {
      return t("lectureAnalysis.loader.stageFacts.summaryDone");
    }
    if (state.merging) return t("lectureAnalysis.loader.charsCount", { count: state.mergeChars });
    if (state.chunks.length > 0) {
      return t("lectureAnalysis.loader.chunkRatio", {
        done: state.chunksDone,
        total: state.chunks.length,
      });
    }
    return info.chars > 0 ? t("lectureAnalysis.loader.charsCount", { count: info.chars }) : null;
  }
  if (stage === LOADER_STAGE.CARDS) {
    if (info.status === LOADER_STATUS.DONE) return t("lectureAnalysis.loader.stageFacts.cardsDone");
    return info.chars > 0 ? t("lectureAnalysis.loader.charsCount", { count: info.chars }) : null;
  }
  if (info.status === LOADER_STATUS.DONE && state.tasksFound !== null) {
    return t("lectureAnalysis.loader.stageFacts.tasksFound", { count: state.tasksFound });
  }
  return info.chars > 0 ? t("lectureAnalysis.loader.charsCount", { count: info.chars }) : null;
}
