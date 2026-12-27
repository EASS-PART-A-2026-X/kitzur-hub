/**
 * What the Ask loader shows: the stage an answer has reached and its text, from measured events.
 */
import type { TFunction } from "i18next";
import { JOB_EVENT_TYPE } from "../api/generated";
import { ASK_STAGE, type AskStage } from "../config/ask";
import type { JobProgress } from "../hooks/useJobEvents";

/** What the loader says at one moment. */
interface AskLoaderView {
  /** The stage that is running now. */
  stage: AskStage;
  /** Short headline of what is happening. */
  title: string;
  /** One sentence under the headline. */
  detail: string;
}

/**
 * Word what the search found; no matching segment means a general answer is being prepared.
 *
 * @param progress The job's live progress.
 * @param t Translation function.
 * @returns The sentence.
 */
function foundText(progress: JobProgress, t: TFunction): string {
  const found = progress.steps.find((step) => step.type === JOB_EVENT_TYPE.SEGMENTS_RETRIEVED);
  if (found === undefined) return t("ask.progress.searchDetail");
  if (found.segments === 0) return t("ask.progress.foundNone");
  return t("ask.progress.found", { count: found.segments });
}

/**
 * Derive the loader's stage and text from the newest measured step.
 *
 * Developer note: only recorded events move the stage, never a timer, so the loader does not
 * claim progress that did not happen. Before the stream attaches, the search is what comes next.
 *
 * @param progress The job's live progress, or null before its stream attaches.
 * @param t Translation function.
 * @returns The running stage, its headline and its sentence.
 */
export function askLoaderView(progress: JobProgress | null, t: TFunction): AskLoaderView {
  const last = progress?.steps.at(-1);
  const searching = {
    stage: ASK_STAGE.SEARCH,
    title: t("ask.progress.search"),
    detail: t("ask.progress.searchDetail"),
  };
  if (!progress || !last) return searching;
  switch (last.type) {
    case JOB_EVENT_TYPE.QUEUED:
      return {
        stage: ASK_STAGE.SEARCH,
        title: t("ask.progress.queued"),
        detail:
          last.position > 1
            ? t("ask.progress.queuedDetail", { position: last.position })
            : t("ask.progress.queuedNext"),
      };
    case JOB_EVENT_TYPE.SEGMENTS_RETRIEVED:
    case JOB_EVENT_TYPE.AI_REQUEST_SENT:
      return {
        stage: ASK_STAGE.THINK,
        title: t("ask.progress.think"),
        detail: foundText(progress, t),
      };
    case JOB_EVENT_TYPE.CHARS_RECEIVED:
      return {
        stage: ASK_STAGE.WRITE,
        title: t("ask.progress.write"),
        detail: foundText(progress, t),
      };
    case JOB_EVENT_TYPE.VALIDATOR_RETRY:
      return {
        stage: ASK_STAGE.WRITE,
        title: t("ask.progress.refine"),
        detail: t("ask.progress.refineDetail"),
      };
    case JOB_EVENT_TYPE.RETRY_SCHEDULED:
    case JOB_EVENT_TYPE.LEASE_EXPIRED:
      return {
        stage: ASK_STAGE.SEARCH,
        title: t("ask.progress.retry"),
        detail: t("ask.progress.retryDetail"),
      };
    default:
      return searching;
  }
}
