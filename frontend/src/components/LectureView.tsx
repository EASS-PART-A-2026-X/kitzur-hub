/**
 * Lecture viewer body: header with actions, the analysis status, and the Summary & Radar and
 * Transcript tabs.
 */
import { Tabs } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import type { LectureDetail } from "../api/types";
import { LECTURE_TAB, type LectureTab, ROUTES, SEARCH_PARAMS } from "../config/constants";
import { useLectureAnalysis } from "../hooks/useLectureAnalysis";
import { useDeleteLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { useDeleteTask } from "../hooks/useTasks";
import { linkedSegment } from "../lib/deepLink";
import { isLectureTab } from "../lib/guards";
import { hasAnalysis } from "../lib/lectureAnalysis";
import { ConfirmDialog } from "./ConfirmDialog";
import { LectureFormModal } from "./LectureFormModal";
import { AnalyzeCta } from "./lecture/AnalyzeCta";
import { LectureAnalysisPanel } from "./lecture/LectureAnalysisPanel";
import { LectureAnalysisStatus } from "./lecture/LectureAnalysisStatus";
import { LectureHeader } from "./lecture/LectureHeader";
import { LectureTranscript } from "./lecture/LectureTranscript";

/**
 * Header, analysis status, tabs, and the edit, delete and re-run dialogs.
 *
 * Developer note: which tab opens is derived, not stored, until the user picks one. A deep link
 * (`?seg=` or `?t=`) always opens the transcript; otherwise an analyzed lecture, or one being
 * analyzed, opens on its summary and radar, and an idle unanalyzed one on its transcript with an
 * invitation to analyze. A new deep link (a timestamp clicked in the summary or radar, or another
 * citation of this lecture) drops the user's pick, so the transcript shows the linked block.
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
  const lab = useLectureAnalysis(lecture.course_id, lecture.id);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);
  const [rerunning, rerun] = useDisclosure(false);
  const [params, setParams] = useSearchParams();
  const target = useMemo(() => linkedSegment(lecture.segments, params), [lecture.segments, params]);
  // The user's pick holds only for the deep link it was made under.
  const [pick, setPick] = useState<{ tab: LectureTab; target: number | null } | null>(null);
  const chosen = pick !== null && pick.target === target ? pick.tab : null;

  const data = lab.analysis.data;
  const running = lab.progress !== null;
  const analyzed = data !== undefined && hasAnalysis(data);
  let opening: LectureTab | null = LECTURE_TAB.TRANSCRIPT;
  if (target === null && lab.analysis.isPending) opening = null;
  else if (target === null && (analyzed || running)) opening = LECTURE_TAB.ANALYSIS;
  const tab = chosen ?? opening;
  const starting = lab.start.isPending;

  /** Start an analysis and watch it on the Summary & Radar tab. */
  const analyze = () => {
    setPick({ tab: LECTURE_TAB.ANALYSIS, target });
    lab.run();
  };

  /** Open the transcript at a block, as a deep link would. */
  const jump = (segmentIndex: number) => {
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
        analyze={
          data === undefined
            ? null
            : {
                analyzed,
                working: running || starting,
                onClick: analyzed ? rerun.open : analyze,
              }
        }
        onEdit={edit.open}
        onDelete={confirm.open}
      />
      <LectureAnalysisStatus progress={lab.progress} busy={lab.busy} failed={lab.failed} />

      <Tabs
        value={tab}
        onChange={(value) => isLectureTab(value) && setPick({ tab: value, target })}
        keepMounted={false}
      >
        <Tabs.List aria-label={t("lectureAnalysis.tabsLabel")} mb="lg">
          <Tabs.Tab value={LECTURE_TAB.ANALYSIS}>{t("lectureAnalysis.tabs.analysis")}</Tabs.Tab>
          <Tabs.Tab value={LECTURE_TAB.TRANSCRIPT}>{t("lectureAnalysis.tabs.transcript")}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value={LECTURE_TAB.ANALYSIS}>
          <LectureAnalysisPanel
            courseId={lecture.course_id}
            lectureId={lecture.id}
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
            onJump={jump}
          />
        </Tabs.Panel>
        <Tabs.Panel value={LECTURE_TAB.TRANSCRIPT} className="kh-la-transcript">
          {data?.summary === null && !running && (
            <AnalyzeCta onAnalyze={analyze} starting={starting} />
          )}
          <LectureTranscript segments={lecture.segments} target={target} />
        </Tabs.Panel>
      </Tabs>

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
