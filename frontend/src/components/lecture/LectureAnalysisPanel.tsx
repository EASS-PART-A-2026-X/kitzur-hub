/**
 * The Summary & Radar tab of a lecture: compact exam hints and tasks panels, then the summary.
 */
import { Stack } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import type { LectureAnalysis, Segment, Task } from "../../api/types";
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
  /** The lecture's transcript blocks, used to name the speaker of each exam hint quote. */
  segments: readonly Segment[];
  /** The lecture's saved analysis. */
  analysis: UseQueryResult<LectureAnalysis>;
  /** An analysis is running; its progress shows above the tabs. */
  running: boolean;
  /** The start request is on its way. */
  starting: boolean;
  /** Task id currently being dismissed, or null. */
  dismissingTaskId: number | null;
  onAnalyze: () => void;
  onDismissTask: (task: Task) => void;
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
  /** Open the ask tab. */
  onAsk: () => void;
}

/**
 * The saved analysis (exam hints above the summary), or the invitation to analyze when there is
 * none and none is running. An analysis whose summary was removed shows its radar and tasks
 * alongside a note to analyze again.
 *
 * @param props The lecture segments, its analysis query, the job state and the handlers.
 * @returns The panel content.
 */
export function LectureAnalysisPanel({
  courseId,
  segments,
  analysis,
  running,
  starting,
  dismissingTaskId,
  onAnalyze,
  onDismissTask,
  onJump,
  onAsk,
}: LectureAnalysisPanelProps) {
  return (
    <QueryState query={analysis} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(saved) => {
        const { summary, radar_hits, tasks } = saved;
        if (!hasAnalysis(saved)) {
          return running ? null : <AnalyzeCta onAnalyze={onAnalyze} starting={starting} />;
        }
        return (
          <Stack gap="md">
            <div className="kh-la-pre">
              <LectureRadarList hits={radar_hits} segments={segments} onJump={onJump} />
              <LectureTasksList
                courseId={courseId}
                tasks={tasks ?? []}
                dismissingId={dismissingTaskId}
                onDismiss={onDismissTask}
                onJump={onJump}
              />
            </div>
            {summary !== null ? (
              // A new summary remounts the view, so its scroll-spy targets start over instead of
              // pointing at the replaced topic sections.
              <LectureSummaryView
                key={summary.updated_at}
                summary={summary}
                onJump={onJump}
                onAsk={onAsk}
              />
            ) : (
              !running && <SummaryFormatNote onAnalyze={onAnalyze} starting={starting} />
            )}
          </Stack>
        );
      }}
    </QueryState>
  );
}
