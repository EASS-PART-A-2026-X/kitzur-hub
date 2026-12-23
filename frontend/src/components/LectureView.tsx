/**
 * Lecture viewer body: header with the settings gear, the analysis status, the lecture timeline
 * bar, text tabs (summary, ask, practice), the active mode's panel, the transcript and quote popup.
 */
import { Button } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import type { LectureDetail } from "../api/types";
import { LECTURE_TAB, type LectureTab, ROUTES, SEARCH_PARAMS } from "../config/constants";
import { useLectureAnalysis } from "../hooks/useLectureAnalysis";
import { useDeleteLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { useDeleteTask } from "../hooks/useTasks";
import { linkedSegment } from "../lib/deepLink";
import { hasAnalysis } from "../lib/lectureAnalysis";
import { scrollToTimelineTopic, type TimelineTopic } from "../lib/lectureTimeline";
import { AskWorkspace } from "./AskWorkspace";
import { ConfirmDialog } from "./ConfirmDialog";
import { LectureFormModal } from "./LectureFormModal";
import { LectureAnalysisPanel } from "./lecture/LectureAnalysisPanel";
import { LectureAnalysisStatus } from "./lecture/LectureAnalysisStatus";
import { LectureExercisePanel } from "./lecture/LectureExercisePanel";
import { LectureHeader } from "./lecture/LectureHeader";
import { LectureModeBoxes } from "./lecture/LectureModeBoxes";
import { LectureTimelineBar } from "./lecture/LectureTimelineBar";
import { LectureTranscript } from "./lecture/LectureTranscript";
import { type QuotePreviewTarget, TranscriptSnippetModal } from "./lecture/TranscriptSnippetModal";

/**
 * Header, analysis status, timeline bar, mode tabs, active panel, and edit/delete/re-run dialogs.
 *
 * Developer note: the mode is derived until the user picks one. A deep link (`?seg=`, `?t=`) opens
 * the transcript, anything else the summary, so a new lecture first shows the summarize invitation.
 * A new deep link drops the pick. Summary timestamps only preview a quote; the URL changes when the
 * student opens the full transcript from the popup.
 *
 * @param props The loaded lecture.
 * @returns The viewer.
 */
export function LectureView({ lecture }: { lecture: LectureDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const notify = useNotify();
  const remove = useDeleteLecture(lecture.id);
  const dismissTask = useDeleteTask(lecture.course_id);
  const lab = useLectureAnalysis(lecture);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);
  const [rerunning, rerun] = useDisclosure(false);
  const [preview, setPreview] = useState<QuotePreviewTarget | null>(null);
  const [pendingTopic, setPendingTopic] = useState<TimelineTopic | null>(null);
  const [params, setParams] = useSearchParams();
  const target = useMemo(() => linkedSegment(lecture.segments, params), [lecture.segments, params]);
  // The user's pick holds only for the deep link it was made under.
  const [pick, setPick] = useState<{ tab: LectureTab; target: number | null } | null>(null);
  const chosen = pick !== null && pick.target === target ? pick.tab : null;
  const tab = chosen ?? (target === null ? LECTURE_TAB.ANALYSIS : LECTURE_TAB.TRANSCRIPT);
  const data = lab.analysis.data;
  const running = lab.progress !== null;
  const analyzed = data !== undefined && hasAnalysis(data);
  const starting = lab.start.isPending;

  /** Switch the page body to a mode, under the current deep link. @param next The mode. */
  const show = (next: LectureTab) => setPick({ tab: next, target });
  /** Start an analysis and watch it in the summary mode. */
  const analyze = () => {
    show(LECTURE_TAB.ANALYSIS);
    lab.run();
  };
  const working = running || starting;
  const analyzeAction = { analyzed, working, onClick: analyzed ? rerun.open : analyze };
  /** Preview a cited block (and its quoted words, if any) in the quote popup. */
  const openQuotePreview = (segmentIndex: number, quote?: string | null) =>
    setPreview({ segmentIndex, quote });

  /** Jump to a summary topic from the timeline bar, switching back to summary if needed. */
  const selectTopic = (topic: TimelineTopic) => {
    setPendingTopic(topic);
    if (tab !== LECTURE_TAB.ANALYSIS) show(LECTURE_TAB.ANALYSIS);
  };

  useEffect(() => {
    if (tab !== LECTURE_TAB.ANALYSIS || pendingTopic === null) return;
    if (!scrollToTimelineTopic(pendingTopic))
      setPreview({ segmentIndex: pendingTopic.segmentIndex });
    setPendingTopic(null);
  }, [tab, pendingTopic]);

  /** Close the popup and open the transcript at a block. @param segmentIndex The block. */
  const jumpToTranscript = (segmentIndex: number) => {
    setPreview(null);
    setPick({ tab: LECTURE_TAB.TRANSCRIPT, target: segmentIndex });
    setParams({ [SEARCH_PARAMS.segment]: String(segmentIndex) });
  };

  /** Delete the lecture and return to the course. */
  const deleteLecture = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        notify.success(t("lectures.deleted"));
        navigate(ROUTES.course(lecture.course_id));
      },
      onError: (error) => {
        confirm.close();
        notify.error(error);
      },
    });

  return (
    <div className="kh-page">
      <LectureHeader
        lecture={lecture}
        analyze={data === undefined ? null : analyzeAction}
        onEdit={edit.open}
        onDelete={confirm.open}
        onOpenTranscript={() => show(LECTURE_TAB.TRANSCRIPT)}
      />
      <LectureAnalysisStatus progress={lab.progress} busy={lab.busy} failed={lab.failed} />
      <LectureTimelineBar
        durationSec={lecture.duration_sec}
        segments={lecture.segments}
        analysis={data}
        onSelectTopic={selectTopic}
        onSelectHit={(hit) => openQuotePreview(hit.segment_index, hit.quote)}
      />
      <LectureModeBoxes activeTab={tab} onSelect={show} />
      <div key={tab} className="kh-lecture-panel">
        {tab === LECTURE_TAB.ANALYSIS && (
          <LectureAnalysisPanel
            courseId={lecture.course_id}
            segments={lecture.segments}
            analysis={lab.analysis}
            running={running}
            starting={starting}
            dismissingTaskId={dismissTask.isPending ? (dismissTask.variables ?? null) : null}
            onAnalyze={analyze}
            onDismissTask={(taskId) =>
              dismissTask.mutate(taskId, {
                onSuccess: () => notify.success(t("lectureAnalysis.taskDismissed")),
                onError: notify.error,
              })
            }
            onJump={openQuotePreview}
          />
        )}
        {tab === LECTURE_TAB.ASK && (
          <AskWorkspace
            courseId={lecture.course_id}
            lectures={[lecture]}
            fixedLectureId={lecture.id}
          />
        )}
        {tab === LECTURE_TAB.EXERCISE && (
          <LectureExercisePanel courseId={lecture.course_id} lectureId={lecture.id} />
        )}
        {tab === LECTURE_TAB.TRANSCRIPT && (
          <div className="kh-la-transcript">
            <div className="kh-lecture-transcript-bar">
              <Button variant="subtle" size="xs" onClick={() => show(LECTURE_TAB.ANALYSIS)}>
                {t("lectureAnalysis.backToSummary")}
              </Button>
            </div>
            <LectureTranscript segments={lecture.segments} target={target} />
          </div>
        )}
      </div>
      <TranscriptSnippetModal
        opened={preview !== null}
        segments={lecture.segments}
        target={preview}
        onClose={() => setPreview(null)}
        onOpenTranscript={jumpToTranscript}
      />
      <LectureFormModal lecture={lecture} opened={editing} onClose={edit.close} />
      <ConfirmDialog
        opened={confirming}
        title={t("lectures.deleteTitle")}
        message={t("lectures.deleteConfirm", { title: lecture.title })}
        loading={remove.isPending}
        onConfirm={deleteLecture}
        onClose={confirm.close}
      />
      <ConfirmDialog
        opened={rerunning}
        title={t("lectureAnalysis.rerunTitle")}
        message={t("lectureAnalysis.rerunConfirm")}
        confirmLabel={t("lectureAnalysis.reanalyze")}
        onConfirm={() => {
          rerun.close();
          analyze();
        }}
        onClose={rerun.close}
      />
    </div>
  );
}
