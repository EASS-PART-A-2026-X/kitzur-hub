/**
 * The Summary & Radar tab of a lecture: its tasks, its summary and its radar.
 */
import { Stack } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import type { LectureAnalysis } from "../../api/types";
import { SKELETON_ROWS } from "../../config/constants";
import { hasAnalysis } from "../../lib/lectureAnalysis";
import { QueryState } from "../QueryState";
import { AnalyzeCta } from "./AnalyzeCta";
import { LectureRadarList } from "./LectureRadarList";
import { LectureSummaryView } from "./LectureSummaryView";
import { LectureTasksList } from "./LectureTasksList";
import { SummaryFormatNote } from "./summary/SummaryFormatNote";

interface LectureAnalysisPanelProps {
  courseId: number;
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
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * The saved analysis, or the invitation to analyze when there is none and none is running.
 * An analysis whose summary was removed shows its other parts and a note to analyze again.
 *
 * @param props The lecture, its analysis query, the job state and the handlers.
 * @returns The panel content.
 */
export function LectureAnalysisPanel({
  courseId,
  analysis,
  running,
  starting,
  dismissingTaskId,
  onAnalyze,
  onDismissTask,
  onJump,
}: LectureAnalysisPanelProps) {
  return (
    <QueryState query={analysis} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(saved) => {
        const { summary, radar_hits, tasks } = saved;
        if (!hasAnalysis(saved)) {
          return running ? null : <AnalyzeCta onAnalyze={onAnalyze} starting={starting} />;
        }
        return (
          <Stack gap="xl">
            <LectureTasksList
              courseId={courseId}
              tasks={tasks ?? []}
              dismissingId={dismissingTaskId}
              onDismiss={onDismissTask}
              onJump={onJump}
            />
            {summary !== null ? (
              // A new summary remounts the view, so its scroll-spy targets start over instead of
              // pointing at the replaced cards.
              <LectureSummaryView key={summary.updated_at} summary={summary} onJump={onJump} />
            ) : (
              !running && <SummaryFormatNote onAnalyze={onAnalyze} starting={starting} />
            )}
            <LectureRadarList hits={radar_hits} onJump={onJump} />
          </Stack>
        );
      }}
    </QueryState>
  );
}
