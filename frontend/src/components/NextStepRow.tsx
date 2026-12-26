/**
 * The Desk's next-step row: picks the step, or holds its place while it is not known yet.
 */
import { Skeleton, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import type {
  Course,
  CourseRadar,
  ExamTemplateState,
  Lecture,
  MockExamSummary,
  Task,
} from "../api/types";
import { useOpenedLectures } from "../hooks/useLocalMemory";
import { type PendingContext, pickNextStep } from "../lib/nextStep";
import { AddLectureModal } from "./AddLectureModal";
import { NextStepSection } from "./NextStepSection";

interface NextStepRowProps {
  /** The open course. */
  course: Course;
  /** The course's tasks. */
  tasks: Task[];
  /** The course's lectures. */
  lectures: Lecture[];
  /** The course's exam template state; undefined while loading or after an error. */
  examState?: ExamTemplateState;
  /** The course's exam radar; undefined while loading or after an error. */
  radar?: CourseRadar;
  /** The course's mock exams; undefined while loading or after an error. */
  mockExams?: MockExamSummary[];
  /** Which of the three above are still loading. */
  pending: PendingContext;
}

/**
 * The one next step: a title, a line of facts and the page's only primary button.
 *
 * @param props The course with its tasks, lectures and exam prep context.
 * @returns The next-step section, or a skeleton while the step is not known yet.
 */
export function NextStepRow({
  course,
  tasks,
  lectures,
  examState,
  radar,
  mockExams,
  pending,
}: NextStepRowProps) {
  const { t } = useTranslation();
  const { opened } = useOpenedLectures();
  const [adding, add] = useDisclosure(false);
  const step = pickNextStep(tasks, lectures, opened, new Date(), {
    examDate: course.exam_date,
    examState,
    radar,
    mockExams,
    pending,
  });

  return (
    <>
      {step ? (
        <NextStepSection step={step} courseId={course.id} onAddLecture={add.open} />
      ) : (
        <Stack role="status" aria-busy="true" aria-label={t("common.loading")}>
          <Skeleton height="var(--kh-space-48)" animate={false} className="kh-skeleton" />
        </Stack>
      )}
      {/* Stays mounted when the step changes, so an upload's result is still shown. */}
      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
    </>
  );
}
