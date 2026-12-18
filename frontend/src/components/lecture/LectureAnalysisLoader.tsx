/**
 * Live progress of "analyze this lecture" as four lanes that run at once: the exam radar, the
 * summary chunks, the task search and, once the radar and the summary are in, the cards.
 */
import { Text } from "@mantine/core";
import { IconFileText } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { LOADER_STATUS } from "../../config/constants";
import type { JobProgress } from "../../hooks/useJobEvents";
import { deriveLectureLoader } from "../../lib/lectureLoader";
import {
  cardsLine,
  chunkAriaLabel,
  chunkLabel,
  headerLine,
  radarLine,
  summaryLine,
  tasksLine,
} from "../../lib/lectureLoaderText";
import { LiquidVessel } from "./LiquidVessel";
import { CardDeck } from "./loader/CardDeck";
import { LoaderLane } from "./loader/LoaderLane";
import { RadarScope } from "./loader/RadarScope";
import { RadarStrip } from "./loader/RadarStrip";
import { TasksReadIcon } from "./loader/TasksReadIcon";

/** Size of the summary lane's page icon, in CSS pixels of the SVG. */
const SUMMARY_ICON_SIZE = 40;
/** A thin line, so the large page icon matches the other lanes' hairline drawings. */
const SUMMARY_ICON_STROKE = 1.4;

/**
 * Number the cards the lane shows, so each mini card has a stable key.
 *
 * @param made How many cards were written.
 * @returns 1..made.
 */
function cardSlots(made: number): number[] {
  return Array.from({ length: made }, (_, offset) => offset + 1);
}

/**
 * Lecture analysis progress card with one lane per step.
 *
 * @param props The live job progress.
 * @returns The loader section.
 */
export function LectureAnalysisLoader({ progress }: { progress: JobProgress }) {
  const { t } = useTranslation();
  const state = deriveLectureLoader(progress);
  const { radar, summary, tasks, cards } = state;
  const radarDone = radar.status === LOADER_STATUS.DONE;
  const sectionsDone = summary.writingOverview || summary.status === LOADER_STATUS.DONE;

  return (
    <section className="kh-ll-card" aria-live="polite" data-testid="job-progress">
      <header className="kh-ll-head">
        <span className="kh-ll-pulse" aria-hidden />
        <div>
          <Text fw={600} size="md">
            {t("lectureAnalysis.progressTitle")}
          </Text>
          <Text size="sm" className="kh-muted">
            {headerLine(state, t)}
          </Text>
        </div>
        {state.attempt > 1 && (
          <span className="kh-tag kh-ll-attempt">
            {t("jobs.progress.attempt", { attempt: state.attempt })}
          </span>
        )}
      </header>

      {state.attempt > 1 && (
        <Text size="sm" className="kh-error">
          {t("jobs.progress.retryNote")}
        </Text>
      )}

      <ol className="kh-lanes" aria-label={t("lectureAnalysis.loader.lanesLabel")}>
        <LoaderLane
          status={radar.status}
          icon={<RadarScope status={radar.status} hitMarks={radar.hitMarks} />}
          name={t("lectureAnalysis.loader.lanes.radar")}
          state={radarLine(state, t)}
        >
          <RadarStrip
            candidateMarks={radarDone ? [] : radar.candidateMarks}
            hitMarks={radar.hitMarks}
            label={t("lectureAnalysis.loader.radar.strip")}
          />
        </LoaderLane>

        <LoaderLane
          status={summary.status}
          icon={
            <IconFileText
              size={SUMMARY_ICON_SIZE}
              stroke={SUMMARY_ICON_STROKE}
              className="kh-lane-glyph"
            />
          }
          name={t("lectureAnalysis.loader.lanes.summary")}
          state={summaryLine(state, t)}
        >
          <div className="kh-vessels" dir="ltr">
            {summary.chunks.map((chunk) => (
              <LiquidVessel
                key={chunk.index}
                label={chunkLabel(chunk)}
                ariaLabel={chunkAriaLabel(chunk, t)}
                status={chunk.status}
              />
            ))}
          </div>
        </LoaderLane>

        <LoaderLane
          status={tasks.status}
          icon={<TasksReadIcon status={tasks.status} found={(tasks.found ?? 0) > 0} />}
          name={t("lectureAnalysis.loader.lanes.tasks")}
          state={tasksLine(state, t)}
        />

        <LoaderLane
          status={cards.status}
          icon={<CardDeck status={cards.status} />}
          name={t("lectureAnalysis.loader.lanes.cards")}
          state={cardsLine(state, t)}
        >
          {cards.status === LOADER_STATUS.PENDING && (
            <span className="kh-deps">
              {t("lectureAnalysis.loader.cards.waitsFor")}
              <span className="kh-dep" data-done={radarDone}>
                {t("lectureAnalysis.loader.lanes.radar")}
              </span>
              <span className="kh-dep" data-done={sectionsDone}>
                {t("lectureAnalysis.loader.lanes.summary")}
              </span>
            </span>
          )}
          {cards.made !== null && (
            <ul className="kh-minis" aria-label={t("lectureAnalysis.loader.cards.madeLabel")}>
              {cardSlots(cards.made).map((slot) => (
                <li key={slot} className="kh-mini" />
              ))}
            </ul>
          )}
        </LoaderLane>
      </ol>
    </section>
  );
}
