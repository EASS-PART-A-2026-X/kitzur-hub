/**
 * Lecture viewer body: header with the settings gear, the analysis status, the lecture timeline
 * bar, mode tabs (summary, ask, practice), the active mode's panel, the transcript, quote popup and
 * page scroll buttons.
 */
import { useDisclosure } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { LectureDetail } from "../api/types";
import { LECTURE_TAB, ROUTES } from "../config/constants";
import { useLectureAnalysis } from "../hooks/useLectureAnalysis";
import { useLectureTab } from "../hooks/useLectureTab";
import { useLectureTaskRemoval } from "../hooks/useLectureTaskRemoval";
import { useSummaryPlace } from "../hooks/useSummaryPlace";
import { hasAnalysis } from "../lib/lectureAnalysis";
import { scrollToElement } from "../lib/motion";
import { AskWorkspace } from "./AskWorkspace";
import { ConfirmDialog } from "./ConfirmDialog";
import { LectureDeleteDialog } from "./LectureDeleteDialog";
import { LectureFormModal } from "./LectureFormModal";
import { LectureAnalysisPanel } from "./lecture/LectureAnalysisPanel";
import { LectureAnalysisStatus } from "./lecture/LectureAnalysisStatus";
import { LectureExercisePanel } from "./lecture/LectureExercisePanel";
import { LectureHeader } from "./lecture/LectureHeader";
import { LectureModeBoxes } from "./lecture/LectureModeBoxes";
import { LectureScrollButtons } from "./lecture/LectureScrollButtons";
import { LectureTimelineBar } from "./lecture/LectureTimelineBar";
import { LectureTranscriptPanel } from "./lecture/LectureTranscriptPanel";
import { type QuotePreviewTarget, TranscriptSnippetModal } from "./lecture/TranscriptSnippetModal";

/**
 * Header, analysis status, timeline bar, mode tabs, active panel, and edit/delete/re-run dialogs.
 *
 * Developer note: a new lecture opens on its summary, which first shows the summarize invitation.
 * Summary timestamps only preview a quote; the URL changes when the student opens the full
 * transcript from the popup.
 *
 * @param props The loaded lecture.
 * @returns The viewer.
 */
export function LectureView({ lecture }: { lecture: LectureDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { removingId, removeTask } = useLectureTaskRemoval(lecture);
  const lab = useLectureAnalysis(lecture);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);
  const [rerunning, rerun] = useDisclosure(false);
  const [preview, setPreview] = useState<QuotePreviewTarget | null>(null);
  const { tab, target, show, openAt } = useLectureTab(lecture.segments);
  const data = lab.analysis.data;
  const running = lab.progress !== null;
  const analyzed = data !== undefined && hasAnalysis(data);
  const starting = lab.start.isPending;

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

  const summary = useSummaryPlace({
    tab,
    show,
    sections: data?.summary?.sections,
    target,
    onMissing: (topic) => setPreview({ segmentIndex: topic.segmentIndex }),
  });

  /** Open the transcript, at a block when one is given. @param segmentIndex The block. */
  const openTranscript = (segmentIndex?: number) => {
    summary.leave();
    setPreview(null);
    if (segmentIndex === undefined) show(LECTURE_TAB.TRANSCRIPT);
    else openAt(segmentIndex);
  };

  const modes = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  // After the tab has switched: before that, the question field is not on the page yet.
  useEffect(() => {
    if (!asking || tab !== LECTURE_TAB.ASK) return;
    setAsking(false);
    modes.current?.querySelector("textarea")?.focus({ preventScroll: true });
    if (modes.current) scrollToElement(modes.current, "start");
  }, [asking, tab]);

  /** Open the ask tab from the summary, ready to type. */
  const openAsk = () => {
    setAsking(true);
    show(LECTURE_TAB.ASK);
  };

  return (
    <div className="kh-page">
      <LectureHeader
        lecture={lecture}
        analyze={data === undefined ? null : analyzeAction}
        onEdit={edit.open}
        onDelete={confirm.open}
        onOpenTranscript={() => openTranscript()}
      />
      <LectureAnalysisStatus progress={lab.progress} busy={lab.busy} failed={lab.failed} />
      <LectureTimelineBar
        durationSec={lecture.duration_sec}
        segments={lecture.segments}
        analysis={data}
        onSelectTopic={summary.goTo}
        onSelectHit={(hit) => openQuotePreview(hit.segment_index, hit.quote)}
      />
      <LectureModeBoxes ref={modes} activeTab={tab} onSelect={show}>
        {tab === LECTURE_TAB.ANALYSIS && (
          <LectureAnalysisPanel
            courseId={lecture.course_id}
            segments={lecture.segments}
            analysis={lab.analysis}
            running={running}
            starting={starting}
            dismissingTaskId={removingId}
            onAnalyze={analyze}
            onDismissTask={removeTask}
            onJump={openQuotePreview}
            onAsk={openAsk}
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
          <LectureTranscriptPanel
            segments={lecture.segments}
            target={target}
            onBack={summary.goBack}
          />
        )}
      </LectureModeBoxes>
      <LectureScrollButtons />
      <TranscriptSnippetModal
        opened={preview !== null}
        segments={lecture.segments}
        target={preview}
        onClose={() => setPreview(null)}
        onOpenTranscript={openTranscript}
      />
      <LectureFormModal lecture={lecture} opened={editing} onClose={edit.close} />
      {confirming && (
        <LectureDeleteDialog
          lecture={lecture}
          onClose={confirm.close}
          onDeleted={() => navigate(ROUTES.lectures(lecture.course_id), { replace: true })}
        />
      )}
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
