/**
 * Redesigned multi-step liquid-wave loading experience for "analyze this lecture".
 * Separates the four user-relevant stages (Radar, Summary, Cards, Tasks) in an icon rail and
 * hands the active stage's workspace to `LectureLoaderStageView`.
 */
import { Text } from "@mantine/core";
import {
  type Icon,
  IconCards,
  IconCheck,
  IconFileText,
  IconListCheck,
  IconSearch,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import {
  ICON_SIZE,
  LOADER_STAGE,
  LOADER_STAGES,
  LOADER_STATUS,
  type LoaderStage,
} from "../../config/constants";
import type { JobProgress } from "../../hooks/useJobEvents";
import { deriveLectureLoader } from "../../lib/lectureLoader";
import { stageActiveLine, stageFact, stageName } from "../../lib/lectureLoaderText";
import { LectureLoaderStageView } from "./LectureLoaderStageView";

/** Tabler icon that stands for each pipeline stage in the rail and the stage panel badge. */
const STAGE_ICON: Record<LoaderStage, Icon> = {
  [LOADER_STAGE.RADAR]: IconSearch,
  [LOADER_STAGE.SUMMARY]: IconFileText,
  [LOADER_STAGE.CARDS]: IconCards,
  [LOADER_STAGE.TASKS]: IconListCheck,
};

/**
 * Multi-step lecture analysis progress card: a 4-step icon rail and the active stage workspace.
 *
 * @param props The live job progress.
 * @returns The loader section.
 */
export function LectureAnalysisLoader({ progress }: { progress: JobProgress }) {
  const { t } = useTranslation();
  const state = deriveLectureLoader(progress);
  const activeChars = state.stages[state.activeStage].chars;
  const ActiveIcon = STAGE_ICON[state.activeStage];
  const stageHeadline =
    state.queuePosition !== null
      ? t("lectureAnalysis.loader.queued", { position: state.queuePosition })
      : state.retrying
        ? t("lectureAnalysis.loader.retrying")
        : state.merging
          ? t("lectureAnalysis.loader.merging", { total: state.chunks.length })
          : stageActiveLine(state.activeStage, t);

  return (
    <section className="kh-ll-card" aria-live="polite" data-testid="job-progress">
      <header className="kh-ll-head">
        <div className="kh-ll-title-group">
          <span className="kh-ll-pulse" aria-hidden />
          <div>
            <Text fw={600} size="md">
              {t("lectureAnalysis.progressTitle")}
            </Text>
            <Text size="sm" className="kh-muted">
              {stageHeadline}
            </Text>
          </div>
        </div>
        <div className="kh-ll-badges">
          {state.attempt > 1 && (
            <span className="kh-tag">{t("jobs.progress.attempt", { attempt: state.attempt })}</span>
          )}
          {activeChars > 0 && (
            <span className="kh-ll-live-chars kh-figures">
              {t("lectureAnalysis.loader.charsCount", { count: activeChars })}
            </span>
          )}
        </div>
      </header>

      {state.attempt > 1 && (
        <Text size="sm" className="kh-error">
          {t("jobs.progress.retryNote")}
        </Text>
      )}

      <ol className="kh-ll-steps" aria-label={t("lectureAnalysis.loader.stepsLabel")}>
        {LOADER_STAGES.map((stage) => {
          const info = state.stages[stage];
          const fact = stageFact(stage, state, t);
          const StageIcon = STAGE_ICON[stage];
          return (
            <li key={stage} className="kh-ll-step" data-status={info.status}>
              <span className="kh-ll-step-mark" aria-hidden>
                {info.status === LOADER_STATUS.DONE ? (
                  <IconCheck size={ICON_SIZE.MENU} />
                ) : (
                  <StageIcon size={ICON_SIZE.MENU} />
                )}
              </span>
              <div className="kh-ll-step-body">
                <span className="kh-ll-step-name">{stageName(stage, t)}</span>
                {fact && <span className="kh-ll-step-fact kh-figures">{fact}</span>}
              </div>
            </li>
          );
        })}
      </ol>

      <LectureLoaderStageView
        state={state}
        icon={<ActiveIcon size={ICON_SIZE.TEXT} className="kh-ll-stage-icon" />}
      />
    </section>
  );
}
