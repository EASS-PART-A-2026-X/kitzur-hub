/**
 * The loader shown while a question is being answered.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ASK_STAGE, ASK_STAGES } from "../config/ask";
import { LANE_STATE } from "../config/loader";
import type { JobProgress } from "../hooks/useJobEvents";
import { askLoaderView } from "../lib/askProgress";
import { dirOf } from "../lib/text";
import { BRAND_LOADER_SIZE, BrandLoader } from "./BrandLoader";

/** Locale key of each stage's label. */
const STAGE_LABEL = {
  [ASK_STAGE.SEARCH]: "ask.progress.stages.search",
  [ASK_STAGE.THINK]: "ask.progress.stages.think",
  [ASK_STAGE.WRITE]: "ask.progress.stages.write",
} as const;

interface AskProgressProps {
  /** The question currently being answered, kept visible above the live progress. */
  question: string;
  /** Live progress of the running question, or null before the job stream attaches. */
  progress: JobProgress | null;
}

/**
 * Show the active question, what is happening to it now, and the stages of its answer.
 *
 * @param props The active question and its live progress.
 * @returns The working question card.
 */
export function AskProgress({ question, progress }: AskProgressProps) {
  const { t } = useTranslation();
  const { stage, title, detail } = askLoaderView(progress, t);
  const current = ASK_STAGES.indexOf(stage);
  const attempt = progress?.attempt ?? 0;

  /**
   * Tell how a stage's bar looks next to the running one.
   *
   * @param index The stage's place in the order.
   * @returns Settled before the running stage, waiting after it.
   */
  const stateOf = (index: number) => {
    if (index === current) return LANE_STATE.RUNNING;
    return index < current ? LANE_STATE.SETTLED : LANE_STATE.WAITING;
  };

  return (
    <article className="kh-ask-card">
      <Text fw={600} dir={dirOf(question)}>
        {question}
      </Text>
      <section className="kh-ask-loader" data-testid="job-progress">
        <div className="kh-ask-loader-now">
          <span className="kh-ask-loader-halo">
            <BrandLoader size={BRAND_LOADER_SIZE.LG} />
          </span>
          <div aria-live="polite" aria-atomic="true">
            {/* A new key per headline replays the entrance when the stage changes. */}
            <div key={title} className="kh-ask-loader-text">
              <p className="kh-ask-loader-title">{title}</p>
              <p className="kh-ask-loader-detail">{detail}</p>
              {attempt > 1 && (
                <p className="kh-ask-loader-detail">{t("ask.progress.attempt", { attempt })}</p>
              )}
            </div>
          </div>
        </div>
        <ol className="kh-ask-stages" aria-label={t("ask.progress.stagesLabel")}>
          {ASK_STAGES.map((item, index) => (
            <li
              key={item}
              data-state={stateOf(index)}
              aria-current={index === current ? "step" : undefined}
            >
              <span className="kh-ask-stage-bar" />
              {t(STAGE_LABEL[item])}
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
