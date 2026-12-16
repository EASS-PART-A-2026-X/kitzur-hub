/**
 * Pure state derivation for the lecture analysis liquid-wave loader.
 * Turns stored measured job events into the 4 pipeline steps and per-chunk liquid vessels.
 */
import { ANSWER_MODE, JOB_EVENT_TYPE } from "../api/generated";
import {
  LIQUID_LOADER,
  LOADER_STAGE,
  LOADER_STATUS,
  type LoaderStage,
  type LoaderStatus,
} from "../config/constants";
import type { JobProgress, JobStep } from "../hooks/useJobEvents";

/** State of one chunk vessel in the summary grid. */
interface ChunkVesselState {
  /** 1-based chunk index. */
  index: number;
  status: LoaderStatus;
  /** Real streamed characters for this chunk (while active or after finishing). */
  chars: number;
  /** Visual fill ratio in [0, 1], driven monotonically by real chars_received or completion. */
  fillRatio: number;
}

/** State of one of the four user-facing pipeline stages. */
interface StageProgressState {
  stage: LoaderStage;
  status: LoaderStatus;
  /** Latest real streamed character count during this stage. */
  chars: number;
}

/** Complete view model derived from a running `analyze_lecture` job's events. */
export interface LectureLoaderState {
  attempt: number;
  queuePosition: number | null;
  activeStage: LoaderStage;
  stages: Record<LoaderStage, StageProgressState>;
  /** Total transcript segments scanned (from radar_scanned or summary_plan_built). */
  segments: number | null;
  radarCandidates: number | null;
  radarHits: number | null;
  /** Summary chunk vessels (one per chunk once summary_plan_built or chunk_summarized arrives). */
  chunks: ChunkVesselState[];
  chunksDone: number;
  /** True while merging multiple chunk summaries into one final summary. */
  merging: boolean;
  mergeChars: number;
  tasksFound: number | null;
  /** True when the latest event indicates a retry or lease recovery wait. */
  retrying: boolean;
}

/**
 * Map a real streamed character count to a visual liquid level in [MIN_ACTIVE_FILL, MAX_STREAMING_FILL].
 * Strictly monotonic with real `chars_received`, never time-based.
 *
 * @param chars Measured streamed characters so far.
 * @returns Visual fill ratio between MIN_ACTIVE_FILL and MAX_STREAMING_FILL.
 */
export function fillFromChars(chars: number): number {
  const safe = Math.max(0, chars);
  const span = LIQUID_LOADER.MAX_STREAMING_FILL - LIQUID_LOADER.MIN_ACTIVE_FILL;
  return LIQUID_LOADER.MIN_ACTIVE_FILL + span * (safe / (safe + LIQUID_LOADER.CHARS_HALF_FILL));
}

/** Build the initial blank stage map before any event arrives. */
function emptyStages(): Record<LoaderStage, StageProgressState> {
  return {
    [LOADER_STAGE.RADAR]: { stage: LOADER_STAGE.RADAR, status: LOADER_STATUS.PENDING, chars: 0 },
    [LOADER_STAGE.SUMMARY]: {
      stage: LOADER_STAGE.SUMMARY,
      status: LOADER_STATUS.PENDING,
      chars: 0,
    },
    [LOADER_STAGE.CARDS]: { stage: LOADER_STAGE.CARDS, status: LOADER_STATUS.PENDING, chars: 0 },
    [LOADER_STAGE.TASKS]: { stage: LOADER_STAGE.TASKS, status: LOADER_STATUS.PENDING, chars: 0 },
  };
}

/** Mutable accumulator reduced over the job's measured event list. */
interface LoaderAcc {
  queuePosition: number | null;
  activeStage: LoaderStage;
  stages: Record<LoaderStage, StageProgressState>;
  segments: number | null;
  radarCandidates: number | null;
  radarHits: number | null;
  chunksTotal: number;
  chunksDone: number;
  chunkChars: Map<number, number>;
  merging: boolean;
  mergeChars: number;
  tasksFound: number | null;
  retrying: boolean;
}

/** Advance into a stage, marking earlier ones done when needed. */
function enterStage(acc: LoaderAcc, stage: LoaderStage): void {
  acc.activeStage = stage;
  acc.stages[stage].status = LOADER_STATUS.ACTIVE;
  if (stage === LOADER_STAGE.CARDS) {
    acc.stages[LOADER_STAGE.RADAR].status = LOADER_STATUS.DONE;
    acc.stages[LOADER_STAGE.SUMMARY].status = LOADER_STATUS.DONE;
    acc.merging = false;
  } else if (stage === LOADER_STAGE.TASKS) {
    acc.stages[LOADER_STAGE.RADAR].status = LOADER_STATUS.DONE;
    acc.stages[LOADER_STAGE.SUMMARY].status = LOADER_STATUS.DONE;
    acc.stages[LOADER_STAGE.CARDS].status = LOADER_STATUS.DONE;
    acc.merging = false;
  }
}

/** Fold one measured job event into the loader accumulator. */
function applyLoaderStep(acc: LoaderAcc, step: JobStep): void {
  acc.retrying = false;
  switch (step.type) {
    case JOB_EVENT_TYPE.QUEUED:
      acc.queuePosition = step.position;
      return;
    case JOB_EVENT_TYPE.ATTEMPT_STARTED:
      acc.queuePosition = null;
      enterStage(acc, LOADER_STAGE.RADAR);
      return;
    case JOB_EVENT_TYPE.RADAR_SCANNED:
      acc.segments = step.segments;
      acc.radarCandidates = step.candidates;
      enterStage(acc, LOADER_STAGE.RADAR);
      return;
    case JOB_EVENT_TYPE.RADAR_CLASSIFIED:
      acc.radarCandidates = step.candidates;
      acc.radarHits = step.hits;
      acc.stages[LOADER_STAGE.RADAR].status = LOADER_STATUS.DONE;
      enterStage(acc, LOADER_STAGE.SUMMARY);
      return;
    case JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT:
      acc.segments = step.segments;
      acc.chunksTotal = step.total_chunks;
      acc.stages[LOADER_STAGE.RADAR].status = LOADER_STATUS.DONE;
      enterStage(acc, LOADER_STAGE.SUMMARY);
      return;
    case JOB_EVENT_TYPE.CHUNK_SUMMARIZED:
      acc.chunksTotal = Math.max(acc.chunksTotal, step.total);
      acc.chunksDone = Math.max(acc.chunksDone, step.index);
      acc.stages[LOADER_STAGE.RADAR].status = LOADER_STATUS.DONE;
      enterStage(acc, LOADER_STAGE.SUMMARY);
      if (acc.chunksTotal === 1) {
        acc.stages[LOADER_STAGE.SUMMARY].status = LOADER_STATUS.DONE;
      }
      return;
    case JOB_EVENT_TYPE.TASKS_EXTRACTED:
      acc.tasksFound = step.tasks;
      acc.stages[LOADER_STAGE.CARDS].status = LOADER_STATUS.DONE;
      acc.stages[LOADER_STAGE.TASKS].status = LOADER_STATUS.DONE;
      return;
    case JOB_EVENT_TYPE.AI_REQUEST_SENT:
      applyAiMode(acc, step.mode);
      return;
    case JOB_EVENT_TYPE.CHARS_RECEIVED:
      applyChars(acc, step.chars);
      return;
    case JOB_EVENT_TYPE.RETRY_SCHEDULED:
    case JOB_EVENT_TYPE.LEASE_EXPIRED:
      acc.retrying = true;
      return;
    default:
      return;
  }
}

/** Update active stage when an AI stream begins for a lecture pipeline mode. */
function applyAiMode(acc: LoaderAcc, mode: string): void {
  if (mode === ANSWER_MODE.LECTURE_RADAR) {
    enterStage(acc, LOADER_STAGE.RADAR);
  } else if (mode === ANSWER_MODE.LECTURE_SUMMARY) {
    enterStage(acc, LOADER_STAGE.SUMMARY);
    if (acc.chunksTotal > 1 && acc.chunksDone >= acc.chunksTotal) {
      acc.merging = true;
    }
  } else if (mode === ANSWER_MODE.LECTURE_CARDS) {
    enterStage(acc, LOADER_STAGE.CARDS);
  } else if (mode === ANSWER_MODE.LECTURE_TASKS) {
    enterStage(acc, LOADER_STAGE.TASKS);
  }
}

/** Record real streamed characters against the currently active stage or summary chunk. */
function applyChars(acc: LoaderAcc, chars: number): void {
  acc.stages[acc.activeStage].chars = chars;
  if (acc.activeStage !== LOADER_STAGE.SUMMARY) return;
  if (acc.merging) {
    acc.mergeChars = chars;
  } else if (acc.chunksTotal > 0) {
    const activeChunk = Math.min(acc.chunksDone + 1, acc.chunksTotal);
    acc.chunkChars.set(activeChunk, chars);
  }
}

/** Build the ordered chunk vessel list from the accumulated state. */
function buildChunks(acc: LoaderAcc): ChunkVesselState[] {
  const summaryDone = acc.stages[LOADER_STAGE.SUMMARY].status === LOADER_STATUS.DONE;
  const summaryActive = acc.stages[LOADER_STAGE.SUMMARY].status === LOADER_STATUS.ACTIVE;
  const list: ChunkVesselState[] = [];
  for (let index = 1; index <= acc.chunksTotal; index += 1) {
    const chars = acc.chunkChars.get(index) ?? 0;
    if (summaryDone || index <= acc.chunksDone) {
      list.push({ index, status: LOADER_STATUS.DONE, chars, fillRatio: 1 });
    } else if (summaryActive && index === acc.chunksDone + 1 && !acc.merging) {
      list.push({
        index,
        status: LOADER_STATUS.ACTIVE,
        chars,
        fillRatio: fillFromChars(chars),
      });
    } else {
      list.push({ index, status: LOADER_STATUS.PENDING, chars: 0, fillRatio: 0 });
    }
  }
  return list;
}

/**
 * Derive the complete visual state of the lecture analysis liquid loader from stored job steps.
 *
 * @param progress Live progress of an `analyze_lecture` job.
 * @returns The derived 4-stage progress and per-chunk liquid vessels.
 */
export function deriveLectureLoader(progress: JobProgress): LectureLoaderState {
  const acc: LoaderAcc = {
    queuePosition: null,
    activeStage: LOADER_STAGE.RADAR,
    stages: emptyStages(),
    segments: null,
    radarCandidates: null,
    radarHits: null,
    chunksTotal: 0,
    chunksDone: 0,
    chunkChars: new Map<number, number>(),
    merging: false,
    mergeChars: 0,
    tasksFound: null,
    retrying: false,
  };
  for (const step of progress.steps) applyLoaderStep(acc, step);
  return {
    attempt: progress.attempt,
    queuePosition: acc.queuePosition,
    activeStage: acc.activeStage,
    stages: acc.stages,
    segments: acc.segments,
    radarCandidates: acc.radarCandidates,
    radarHits: acc.radarHits,
    chunks: buildChunks(acc),
    chunksDone: acc.chunksDone,
    merging: acc.merging,
    mergeChars: acc.mergeChars,
    tasksFound: acc.tasksFound,
    retrying: acc.retrying,
  };
}
