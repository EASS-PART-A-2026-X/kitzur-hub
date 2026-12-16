/**
 * The Summary & Radar tab of a lecture: practice cards made from it, its summary and its radar.
 */
import { Stack, Text } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { LectureAnalysis } from "../../api/types";
import { ROUTES, SKELETON_ROWS } from "../../config/constants";
import { QueryState } from "../QueryState";
import { AnalyzeCta } from "./AnalyzeCta";
import { LectureRadarList } from "./LectureRadarList";
import { LectureSummaryView } from "./LectureSummaryView";
import { LectureTasksList } from "./LectureTasksList";

interface LectureAnalysisPanelProps {
  courseId: number;
  lectureId: number;
  /** The lecture's saved analysis. */
  analysis: UseQueryResult<LectureAnalysis>;
  /** An analysis is running; its progress shows above the tabs. */
  running: boolean;
  /** The start request is on its way. */
  starting: boolean;
  /** Task id currently being dismissed, or null. */
  dismissingTaskId: number | null;
  onAnalyze: () => void;
  onDismissTask: (taskId: number) => void;
  /** Open the transcript at a block. */
  onJump: (segmentIndex: number) => void;
}

/**
 * The saved analysis, or the invitation to analyze when there is none and none is running.
 *
 * @param props The lecture, its analysis query, the job state and the handlers.
 * @returns The panel content.
 */
export function LectureAnalysisPanel({
  courseId,
  lectureId,
  analysis,
  running,
  starting,
  dismissingTaskId,
  onAnalyze,
  onDismissTask,
  onJump,
}: LectureAnalysisPanelProps) {
  const { t } = useTranslation();
  return (
    <QueryState query={analysis} skeletonRows={SKELETON_ROWS.DETAIL}>
      {({ summary, radar_hits, card_count, tasks }) => {
        if (summary === null) {
          return running ? null : <AnalyzeCta onAnalyze={onAnalyze} starting={starting} />;
        }
        return (
          <Stack gap="xl">
            {card_count > 0 && (
              <section className="kh-la-cards" aria-label={t("lectures.practiceThis")}>
                <Text>{t("lectureAnalysis.cards", { count: card_count })}</Text>
                <Link className="kh-text-action" to={ROUTES.practiceLecture(courseId, lectureId)}>
                  {t("lectures.practiceThis")}
                </Link>
              </section>
            )}
            <LectureTasksList
              courseId={courseId}
              tasks={tasks ?? []}
              dismissingId={dismissingTaskId}
              onDismiss={onDismissTask}
              onJump={onJump}
            />
            <LectureSummaryView summary={summary} onJump={onJump} />
            <LectureRadarList hits={radar_hits} onJump={onJump} />
          </Stack>
        );
      }}
    </QueryState>
  );
}
