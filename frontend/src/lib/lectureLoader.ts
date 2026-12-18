/**
 * Pure state derivation for the lecture analysis loader: one lane per step that runs at once.
 * Radar, summary and tasks start together; cards start once the radar and the sections are in.
 */
import { ANSWER_MODE, JOB_EVENT_TYPE } from "../api/generated";
import { LOADER_STATUS, type LoaderStatus } from "../config/constants";
import type { JobProgress, JobStep } from "../hooks/useJobEvents";

/** One summary chunk vessel, labelled by where its part of the lecture starts. */
export interface ChunkVessel {
  /** 1-based chunk index. */
  index: number;
  /** Start of the chunk in seconds, or null when the plan event did not carry it. */
  startSec: number | null;
  status: LoaderStatus;
}

/** The radar lane: the regex candidates as ticks, then the confirmed hints. */
interface RadarLane {
  status: LoaderStatus;
  /** Where each candidate moment sits in the lecture, from 0 to 1. */
  candidateMarks: number[];
  /** Where each confirmed exam hint sits in the lecture, from 0 to 1. */
  hitMarks: number[];
  candidates: number | null;
  hits: number | null;
}

/** The summary lane: one vessel per chunk, then the overview and glossary call. */
interface SummaryLane {
  status: LoaderStatus;
  chunks: ChunkVessel[];
  done: number;
  /** True once every chunk is written and the overview call is the one left. */
  writingOverview: boolean;
  sections: number | null;
  terms: number | null;
}

/** The tasks lane. */
interface TasksLane {
  status: LoaderStatus;
  found: number | null;
}

/** The cards lane. */
interface CardsLane {
  status: LoaderStatus;
  made: number | null;
}

/** Complete view model derived from a running `analyze_lecture` job's events. */
export interface LectureLoaderState {
  attempt: number;
  queuePosition: number | null;
  /** True when the latest event indicates a retry or lease recovery wait. */
  retrying: boolean;
  radar: RadarLane;
  summary: SummaryLane;
  tasks: TasksLane;
  cards: CardsLane;
}

/** Mutable accumulator reduced over the job's measured event list. */
interface LoaderAcc {
  queuePosition: number | null;
  retrying: boolean;
  started: boolean;
  radar: RadarLane;
  chunkStarts: number[];
  chunksTotal: number;
  chunkStatus: Map<number, LoaderStatus>;
  summaryWritten: { sections: number; terms: number } | null;
  tasks: TasksLane;
  cards: CardsLane;
}

/**
 * Fold one measured job event into the loader accumulator.
 *
 * Developer note: the steps run at once, so their events interleave in any order; each event
 * only moves its own lane, and a lane never goes back from done.
 *
 * @param acc Accumulator to update.
 * @param step One measured event.
 */
function applyLoaderStep(acc: LoaderAcc, step: JobStep): void {
  acc.retrying = false;
  switch (step.type) {
    case JOB_EVENT_TYPE.QUEUED:
      acc.queuePosition = step.position;
      return;
    case JOB_EVENT_TYPE.ATTEMPT_STARTED:
      acc.queuePosition = null;
      acc.started = true;
      return;
    case JOB_EVENT_TYPE.RADAR_SCANNED:
      acc.started = true;
      acc.radar.candidateMarks = step.candidate_marks ?? [];
      acc.radar.candidates = step.candidates;
      return;
    case JOB_EVENT_TYPE.RADAR_CLASSIFIED:
      acc.radar.status = LOADER_STATUS.DONE;
      acc.radar.candidates = step.candidates;
      acc.radar.hits = step.hits;
      acc.radar.hitMarks = step.hit_marks ?? [];
      return;
    case JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT:
      acc.started = true;
      acc.chunksTotal = step.total_chunks;
      acc.chunkStarts = step.chunk_starts ?? [];
      return;
    case JOB_EVENT_TYPE.CHUNK_STARTED:
      acc.chunksTotal = Math.max(acc.chunksTotal, step.total);
      if (acc.chunkStatus.get(step.index) !== LOADER_STATUS.DONE) {
        acc.chunkStatus.set(step.index, LOADER_STATUS.ACTIVE);
      }
      return;
    case JOB_EVENT_TYPE.CHUNK_SUMMARIZED:
      acc.chunksTotal = Math.max(acc.chunksTotal, step.total);
      acc.chunkStatus.set(step.index, LOADER_STATUS.DONE);
      return;
    case JOB_EVENT_TYPE.SUMMARY_WRITTEN:
      acc.summaryWritten = { sections: step.sections, terms: step.terms };
      return;
    case JOB_EVENT_TYPE.TASKS_EXTRACTED:
      acc.tasks = { status: LOADER_STATUS.DONE, found: step.tasks };
      return;
    case JOB_EVENT_TYPE.AI_REQUEST_SENT:
      if (step.mode === ANSWER_MODE.LECTURE_CARDS && acc.cards.status === LOADER_STATUS.PENDING) {
        acc.cards.status = LOADER_STATUS.ACTIVE;
      }
      return;
    case JOB_EVENT_TYPE.CARDS_WRITTEN:
      acc.cards = { status: LOADER_STATUS.DONE, made: step.cards };
      return;
    case JOB_EVENT_TYPE.RETRY_SCHEDULED:
    case JOB_EVENT_TYPE.LEASE_EXPIRED:
      acc.retrying = true;
      return;
    default:
      return;
  }
}

/**
 * Build the summary lane from the accumulated chunk states.
 *
 * @param acc The accumulator after every event.
 * @returns The summary lane.
 */
function summaryLane(acc: LoaderAcc): SummaryLane {
  const chunks: ChunkVessel[] = [];
  for (let index = 1; index <= acc.chunksTotal; index += 1) {
    chunks.push({
      index,
      startSec: acc.chunkStarts[index - 1] ?? null,
      status: acc.summaryWritten
        ? LOADER_STATUS.DONE
        : (acc.chunkStatus.get(index) ?? LOADER_STATUS.PENDING),
    });
  }
  const done = chunks.filter((chunk) => chunk.status === LOADER_STATUS.DONE).length;
  const allChunksDone = chunks.length > 0 && done === chunks.length;
  return {
    status: acc.summaryWritten
      ? LOADER_STATUS.DONE
      : acc.started
        ? LOADER_STATUS.ACTIVE
        : LOADER_STATUS.PENDING,
    chunks,
    done,
    writingOverview: allChunksDone && acc.summaryWritten === null,
    sections: acc.summaryWritten?.sections ?? null,
    terms: acc.summaryWritten?.terms ?? null,
  };
}

/**
 * Derive the complete lane state of the lecture analysis loader from stored job steps.
 *
 * @param progress Live progress of an `analyze_lecture` job.
 * @returns The four lanes and the queue and retry state.
 */
export function deriveLectureLoader(progress: JobProgress): LectureLoaderState {
  const acc: LoaderAcc = {
    queuePosition: null,
    retrying: false,
    started: false,
    radar: {
      status: LOADER_STATUS.PENDING,
      candidateMarks: [],
      hitMarks: [],
      candidates: null,
      hits: null,
    },
    chunkStarts: [],
    chunksTotal: 0,
    chunkStatus: new Map<number, LoaderStatus>(),
    summaryWritten: null,
    tasks: { status: LOADER_STATUS.PENDING, found: null },
    cards: { status: LOADER_STATUS.PENDING, made: null },
  };
  for (const step of progress.steps) applyLoaderStep(acc, step);
  const running = acc.started ? LOADER_STATUS.ACTIVE : LOADER_STATUS.PENDING;
  return {
    attempt: progress.attempt,
    queuePosition: acc.queuePosition,
    retrying: acc.retrying,
    radar: {
      ...acc.radar,
      status: acc.radar.status === LOADER_STATUS.DONE ? LOADER_STATUS.DONE : running,
    },
    summary: summaryLane(acc),
    tasks: {
      ...acc.tasks,
      status: acc.tasks.status === LOADER_STATUS.DONE ? acc.tasks.status : running,
    },
    cards: acc.cards,
  };
}
