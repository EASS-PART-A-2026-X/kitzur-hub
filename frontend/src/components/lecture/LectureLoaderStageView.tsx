/**
 * Active stage workspace of the lecture analysis loader: one dedicated panel per pipeline phase
 * (radar scan, summary chunks, final summary merge, flashcards, tasks), each with its own vessel.
 */
import { Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, LOADER_STAGE, LOADER_STATUS } from "../../config/constants";
import { fillFromChars, type LectureLoaderState } from "../../lib/lectureLoader";
import { stageName } from "../../lib/lectureLoaderText";
import { LiquidVessel } from "./LiquidVessel";

/** i18n keys of the single-vessel stage panels outside the summary. */
const PANEL_COPY = {
  [LOADER_STAGE.RADAR]: {
    title: "lectureAnalysis.loader.panel.radar.title",
    body: "lectureAnalysis.loader.panel.radar.body",
  },
  [LOADER_STAGE.CARDS]: {
    title: "lectureAnalysis.loader.panel.cards.title",
    body: "lectureAnalysis.loader.panel.cards.body",
  },
  [LOADER_STAGE.TASKS]: {
    title: "lectureAnalysis.loader.panel.tasks.title",
    body: "lectureAnalysis.loader.panel.tasks.body",
  },
} as const;

interface StagePanelProps {
  /** Visual shown beside the copy (icon badge or flashcard deck). */
  art: ReactNode;
  title: string;
  subtitle: string;
  /** The live vessel and any extra content of this phase. */
  children: ReactNode;
}

/** Shared layout of one stage panel: art, title, subtitle and the live vessel. */
function StagePanel({ art, title, subtitle, children }: StagePanelProps) {
  return (
    <div className="kh-ll-panel">
      <div className="kh-ll-panel-copy">
        {art}
        <div className="kh-ll-panel-text">
          <Text fw={600} size="md">
            {title}
          </Text>
          <Text size="sm" className="kh-muted">
            {subtitle}
          </Text>
        </div>
      </div>
      <div className="kh-ll-vessel-stage">{children}</div>
    </div>
  );
}

/**
 * Pick the panel for the current phase. Routing is by `activeStage` first, so finished summary
 * chunks never hide the cards or tasks stages that follow them.
 *
 * @param state Derived loader state.
 * @param icon The active stage's icon element.
 * @param t Translation function.
 * @returns The phase panel.
 */
function phaseBody(state: LectureLoaderState, icon: ReactNode, t: TFunction): ReactNode {
  // A reconnect mid-summary may replay only chunk events, which never leave the default radar
  // stage, so known chunks mean the summary is the real phase.
  const stage =
    state.activeStage === LOADER_STAGE.RADAR && state.chunks.length > 0
      ? LOADER_STAGE.SUMMARY
      : state.activeStage;
  const chars = state.stages[stage].chars;
  const badge = (
    <span className="kh-ll-badge" aria-hidden>
      {icon}
    </span>
  );
  const stageVessel = (
    <LiquidVessel
      label={stageName(stage, t)}
      status={LOADER_STATUS.ACTIVE}
      chars={chars}
      fillRatio={fillFromChars(chars)}
    />
  );

  if (stage !== LOADER_STAGE.SUMMARY) {
    const deck = (
      <span className="kh-ll-deck" aria-hidden>
        <span className="kh-ll-deck-card" />
        <span className="kh-ll-deck-card" />
        <span className="kh-ll-deck-card kh-ll-deck-front">{icon}</span>
      </span>
    );
    const subtitle =
      stage === LOADER_STAGE.RADAR && state.segments !== null
        ? t("lectureAnalysis.loader.panel.radar.bodySegments", { segments: state.segments })
        : t(PANEL_COPY[stage].body);
    return (
      <StagePanel
        art={stage === LOADER_STAGE.CARDS ? deck : badge}
        title={t(PANEL_COPY[stage].title)}
        subtitle={subtitle}
      >
        {stageVessel}
      </StagePanel>
    );
  }
  if (state.merging) {
    return (
      <StagePanel
        art={badge}
        title={t("lectureAnalysis.loader.panel.merge.title")}
        subtitle={t("lectureAnalysis.loader.panel.merge.body", { total: state.chunks.length })}
      >
        <ul
          className="kh-ll-done-strip"
          aria-label={t("lectureAnalysis.loader.panel.merge.chunksDone")}
        >
          {state.chunks.map((chunk) => (
            <li key={chunk.index} className="kh-ll-done-pill">
              <IconCheck size={ICON_SIZE.MENU} className="kh-ll-pill-check" aria-hidden />
              {t("lectureAnalysis.loader.chunkLabel", { index: chunk.index })}
            </li>
          ))}
        </ul>
        <LiquidVessel
          label={t("lectureAnalysis.loader.panel.merge.vessel")}
          status={LOADER_STATUS.ACTIVE}
          chars={state.mergeChars}
          fillRatio={fillFromChars(state.mergeChars)}
        />
      </StagePanel>
    );
  }
  if (state.chunks.length > 0) {
    return (
      <div className="kh-ll-chunks">
        <Text size="xs" className="kh-muted kh-figures">
          {t("lectureAnalysis.loader.chunksHeading", {
            done: state.chunksDone,
            total: state.chunks.length,
          })}
        </Text>
        <div className="kh-ll-vessel-grid">
          {state.chunks.map((chunk) => (
            <LiquidVessel
              key={chunk.index}
              label={t("lectureAnalysis.loader.chunkLabel", { index: chunk.index })}
              status={chunk.status}
              chars={chunk.chars}
              fillRatio={chunk.fillRatio}
            />
          ))}
        </div>
      </div>
    );
  }
  return (
    <StagePanel
      art={badge}
      title={t("lectureAnalysis.loader.panel.summary.title")}
      subtitle={t("lectureAnalysis.loader.panel.summary.body")}
    >
      {stageVessel}
    </StagePanel>
  );
}

/**
 * Workspace for the active analysis stage. Keyed by stage and merge phase so React remounts the
 * wrapper on every step change and the CSS enter animation replays.
 *
 * @param props Derived loader state and the active stage's icon element.
 * @returns The animated stage workspace.
 */
export function LectureLoaderStageView({
  state,
  icon,
}: {
  state: LectureLoaderState;
  icon: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      key={`${state.activeStage}-${state.merging}`}
      className="kh-ll-stage"
      data-stage={state.activeStage}
    >
      {phaseBody(state, icon, t)}
    </div>
  );
}
