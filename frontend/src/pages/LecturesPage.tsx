/**
 * Lectures page: every lecture of the course as a card, plus the ways to add, edit and delete one.
 */
import { Button, Group } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconBrandZoom, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture } from "../api/types";
import { AddLectureModal } from "../components/AddLectureModal";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { LectureCard } from "../components/LectureCard";
import { LectureFormModal } from "../components/LectureFormModal";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteLecture, useLectures } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";

/**
 * Confirm and delete one lecture. Its own component because the delete hook is bound to one id.
 *
 * @param props The lecture to delete and how to close the dialog.
 * @returns The confirmation dialog.
 */
function DeleteLectureDialog({ lecture, onClose }: { lecture: Lecture; onClose: () => void }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const remove = useDeleteLecture(lecture.id);

  /** Delete the lecture and close the dialog either way. */
  const confirm = () =>
    remove.mutate(undefined, {
      onSuccess: () => notify.success(t("lectures.deleted")),
      onError: (error) => notify.error(error),
      onSettled: onClose,
    });

  return (
    <ConfirmDialog
      opened
      title={t("lectures.deleteTitle")}
      message={t("lectures.deleteConfirm", { title: lecture.title })}
      loading={remove.isPending}
      onConfirm={confirm}
      onClose={onClose}
    />
  );
}

/**
 * List the course's lectures through the shared four states.
 *
 * @returns The page content.
 */
export function LecturesPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.lectures"), course.name);
  const lectures = useLectures(course.id);
  const [adding, add] = useDisclosure(false);
  const [editing, setEditing] = useState<Lecture | null>(null);
  const [deleting, setDeleting] = useState<Lecture | null>(null);

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.lectures")}</PageTitle>
      <Group gap="sm">
        <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />} onClick={add.open}>
          {t("nav.addLecture")}
        </Button>
        <Button
          component={Link}
          to={ROUTES.zoomImport}
          variant="default"
          leftSection={<IconBrandZoom size={ICON_SIZE.TEXT} aria-hidden />}
        >
          {t("nav.importZoom")}
        </Button>
      </Group>

      <QueryState
        query={lectures}
        skeletonRows={SKELETON_ROWS.LIST}
        empty={t("lectures.empty")}
        emptyAction={{ label: t("nav.addLecture"), onClick: add.open }}
      >
        {(items) => (
          <ol className="kh-lecture-grid" aria-label={t("lectures.listLabel")}>
            {items.map((lecture, index) => (
              <li key={lecture.id}>
                <LectureCard
                  lecture={lecture}
                  number={index + 1}
                  onEdit={setEditing}
                  onDelete={setDeleting}
                />
              </li>
            ))}
          </ol>
        )}
      </QueryState>

      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
      {editing !== null && (
        <LectureFormModal lecture={editing} opened onClose={() => setEditing(null)} />
      )}
      {deleting !== null && (
        <DeleteLectureDialog lecture={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  );
}
