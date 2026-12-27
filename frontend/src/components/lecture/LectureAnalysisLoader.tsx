/**
 * Live progress of "analyze this lecture" as three lanes that run at once: the exam radar, the
 * summary chunks and the task search.
 */
import { Text } from "@mantine/core";
import { IconFileText } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { LOADER_STATUS } from "../../config/constants";
import type { JobProgress } from "../../hooks/useJobEvents";
import { deriveLectureLoader } from "../../lib/lectureLoader";
import {
  chunkAriaLabel,
  chunkLabel,
  headerLine,
  radarLine,
  summaryLine,
  tasksLine,
} from "../../lib/lectureLoaderText";
import { BRAND_LOADER_SIZE, BrandLoader } from "../BrandLoader";
import { LiquidVessel } from "./LiquidVessel";
import { LoaderLane } from "./loader/LoaderLane";
import { RadarScope } from "./loader/RadarScope";
import { RadarStrip } from "./loader/RadarStrip";
import { SummarySynthesisTile } from "./loader/SummarySynthesisTile";
import { TasksReadIcon } from "./loader/TasksReadIcon";

/** Size of the summary lane's page icon, in CSS pixels of the SVG. */
const SUMMARY_ICON_SIZE = 40;
/** A thin line, so the large page icon matches the other lanes' hairline drawings. */
const SUMMARY_ICON_STROKE = 1.4;

/**
 * Lecture analysis progress card with one lane per step.
 *
 * @param props The live job progress.
 * @returns The loader section.
 */
export function LectureAnalysisLoader({ progress }: { progress: JobProgress }) {
  const { t } = useTranslation();
  const state = deriveLectureLoader(progress);
  const { radar, summary, tasks } = state;
  const radarActive = radar.status === LOADER_STATUS.ACTIVE;
  const candidateMarks = radarActive ? radar.candidateMarks : [];

  return (
    <section className="kh-ll-card" aria-live="polite" data-testid="job-progress">
      <header className="kh-ll-head">
        <BrandLoader size={BRAND_LOADER_SIZE.MD} />
        <div>
          <Text fw={600} size="md">
            {t("lectureAnalysis.progressTitle")}
          </Text>
          <Text size="sm" className={state.finishing ? "kh-ll-finishing" : "kh-muted"}>
            {headerLine(state, t)}
          </Text>
        </div>
        {state.attempt > 1 && (
          <span className="kh-tag kh-ll-attempt">
            {t("jobs.progress.attempt", { attempt: state.attempt })}
          </span>
        )}
      </header>
      {state.finishing && <span className="kh-ll-bar" aria-hidden />}

      {state.attempt > 1 && (
        <Text size="sm" className="kh-error">
          {t("jobs.progress.retryNote")}
        </Text>
      )}

      <ol className="kh-lanes" aria-label={t("lectureAnalysis.loader.lanesLabel")}>
        <LoaderLane
          status={radar.status}
          icon={
            <RadarScope
              status={radar.status}
              candidateMarks={candidateMarks}
              hitMarks={radar.hitMarks}
            />
          }
          name={t("lectureAnalysis.loader.lanes.radar")}
          state={radarLine(state, t)}
        >
          <RadarStrip
            active={radarActive}
            candidateMarks={candidateMarks}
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
              aria-hidden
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
            {summary.chunks.length > 0 && <SummarySynthesisTile status={summary.synthesis} />}
          </div>
        </LoaderLane>

        <LoaderLane
          status={tasks.status}
          icon={<TasksReadIcon status={tasks.status} found={(tasks.found ?? 0) > 0} />}
          name={t("lectureAnalysis.loader.lanes.tasks")}
          state={tasksLine(state, t)}
        />
      </ol>
    </section>
  );
}
