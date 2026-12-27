/**
 * Lecture deletion dialog: lists everything that goes with the lecture, with real counts.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Lecture } from "../api/types";
import {
  type LectureDeleteCounts,
  useLectureDeleteSummary,
} from "../hooks/useLectureDeleteSummary";
import { useDeleteLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { ConfirmDialog } from "./ConfirmDialog";

/** What is deleted with a lecture, mapped to its counted and word-only translation keys. */
const LOSS_ITEMS = [
  {
    key: "transcript",
    countKey: "lectures.deleteLoss.transcript",
    unknownKey: "lectures.transcript",
  },
  {
    key: "summary",
    countKey: "lectures.deleteLoss.summary",
    unknownKey: "lectures.deleteLoss.summaryUnknown",
  },
  {
    key: "hints",
    countKey: "lectures.deleteLoss.hints",
    unknownKey: "lectures.deleteLoss.hintsUnknown",
  },
  {
    key: "questions",
    countKey: "lectures.deleteLoss.questions",
    unknownKey: "lectures.deleteLoss.questionsUnknown",
  },
] as const satisfies ReadonlyArray<{
  key: keyof LectureDeleteCounts;
  countKey: string;
  unknownKey: string;
}>;

interface LectureDeleteDialogProps {
  lecture: Pick<Lecture, "id" | "course_id" | "title" | "segment_count">;
  onClose: () => void;
  /** Runs once the lecture is gone: close the dialog, or leave the lecture's page. */
  onDeleted: () => void;
}

/**
 * Confirm permanent deletion of a lecture and delete it. Render it only while it is open.
 *
 * Developer note: on the lecture's own page the dialog must stay until the page is left, because
 * `useDeleteLecture` drops the lecture's cached data when its caller goes away.
 *
 * @param props The lecture and what to do when the dialog closes or the lecture is gone.
 * @returns The confirmation dialog.
 */
export function LectureDeleteDialog({ lecture, onClose, onDeleted }: LectureDeleteDialogProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const remove = useDeleteLecture(lecture);
  const { counts, keptTasks } = useLectureDeleteSummary(lecture);

  /** Delete the lecture. The dialog closes itself only when that failed. */
  const confirm = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        notify.success(t("lectures.deleted"));
        onDeleted();
      },
      onError: (error) => {
        notify.error(error);
        onClose();
      },
    });

  return (
    <ConfirmDialog
      opened
      title={t("lectures.deleteTitle")}
      message={t("lectures.deleteLoss.intro", { title: lecture.title })}
      loading={remove.isPending}
      onConfirm={confirm}
      onClose={onClose}
    >
      <ul className="kh-delete-loss-list" aria-label={t("lectures.deleteLoss.listLabel")}>
        {LOSS_ITEMS.filter(({ key }) => counts[key] !== 0).map(({ key, countKey, unknownKey }) => {
          const count = counts[key];
          return <li key={key}>{count === undefined ? t(unknownKey) : t(countKey, { count })}</li>;
        })}
      </ul>
      {keptTasks > 0 && (
        <Text size="sm" c="dimmed" mt="sm">
          {t("lectures.deleteLoss.tasksKept")}
        </Text>
      )}
    </ConfirmDialog>
  );
}
