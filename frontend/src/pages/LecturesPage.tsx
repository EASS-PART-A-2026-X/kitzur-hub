/**
 * Lectures page: every lecture of the course as a card, plus the ways to add, edit and delete one.
 */
import { useDisclosure } from "@mantine/hooks";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Lecture } from "../api/types";
import { AddLectureModal } from "../components/AddLectureModal";
import { LectureActions } from "../components/LectureActions";
import { LectureCard } from "../components/LectureCard";
import { LectureDeleteDialog } from "../components/LectureDeleteDialog";
import { LectureFormModal } from "../components/LectureFormModal";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useLectures } from "../hooks/useLectures";
import { usePageTitle } from "../hooks/usePageTitle";
import { useSummarizingLectures } from "../hooks/useSummarizingLectures";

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
  const summarizing = useSummarizingLectures(course.id, lectures.data);
  const [adding, add] = useDisclosure(false);
  const [editing, setEditing] = useState<Lecture | null>(null);
  const [deleting, setDeleting] = useState<Lecture | null>(null);

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.lectures")}</PageTitle>
      <LectureActions courseId={course.id} onAdd={add.open} />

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
                  summarizing={summarizing.has(lecture.id)}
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
        <LectureDeleteDialog
          lecture={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
