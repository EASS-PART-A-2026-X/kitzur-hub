/**
 * The Desk's next-step row and how each kind of step is described.
 */
import { Button } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { TFunction } from "i18next";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type {
  Course,
  CourseRadar,
  ExamTemplateState,
  Lecture,
  MockExamSummary,
  Task,
} from "../api/types";
import { NEXT_STEP_KIND, ROUTES } from "../config/constants";
import { useOpenedLectures } from "../hooks/useLocalMemory";
import { daysUntil, formatNumericDate } from "../lib/dates";
import { formatClock, relativeDays } from "../lib/format";
import { type NextStep, pickNextStep } from "../lib/nextStep";
import { dirOf } from "../lib/text";
import { AddLectureModal } from "./AddLectureModal";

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
}

/**
 * The one next step: a title, a line of facts and the page's only primary button.
 *
 * @param props The course with its tasks, lectures and exam prep context.
 * @returns The next-step section.
 */
export function NextStepRow({
  course,
  tasks,
  lectures,
  examState,
  radar,
  mockExams,
}: NextStepRowProps) {
  const { t } = useTranslation();
  const { opened } = useOpenedLectures();
  const headingId = useId();
  const [adding, add] = useDisclosure(false);
  const step = pickNextStep(tasks, lectures, opened, new Date(), {
    examDate: course.exam_date,
    examState,
    radar,
    mockExams,
  });
  const { title, facts, action, href } = describeStep(step, course.id, t);

  return (
    <section className="kh-next" aria-labelledby={headingId}>
      <div className="kh-next-body">
        <h2 id={headingId} className="kh-eyebrow">
          {t("desk.nextStep")}
        </h2>
        <p className="kh-next-title" dir={dirOf(title)}>
          {title}
        </p>
        <p className="kh-facts kh-muted">{facts}</p>
      </div>
      {href === null ? (
        <Button variant="filled" size="lg" onClick={add.open}>
          {action}
        </Button>
      ) : (
        <Button component={Link} to={href} variant="filled" size="lg">
          {action}
        </Button>
      )}
      {/* Stays mounted when the step changes, so an upload's result is still shown. */}
      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
    </section>
  );
}

/** What the next-step row shows for one step. */
interface StepView {
  title: string;
  facts: ReactNode;
  action: string;
  /** Where the button leads; null opens the "add lecture" dialog. */
  href: string | null;
}

/**
 * Turn a next step into its title, facts, button label and link.
 *
 * @param step The chosen step.
 * @param courseId The open course.
 * @param t Translation function.
 * @returns What to render.
 */
function describeStep(
  step: NextStep,
  courseId: number,
  t: TFunction<"translation", undefined>,
): StepView {
  if (step.kind === NEXT_STEP_KIND.TASK) {
    const { task } = step;
    const due = task.due_at;
    const days = daysUntil(due);
    return {
      title: task.title,
      facts: (
        <>
          <span>{t(`tasks.kinds.${task.kind}`)}</span>
          <span>
            <span className="kh-num">{formatNumericDate(due)}</span> {relativeDays(t, days)}
          </span>
          {task.weight_pct != null && (
            <span>
              <span className="kh-num">{task.weight_pct}%</span>
            </span>
          )}
        </>
      ),
      action: t("desk.openTask"),
      href: ROUTES.section(courseId, "tasks"),
    };
  }
  if (step.kind === NEXT_STEP_KIND.LECTURE) {
    const { lecture, examHintCount } = step;
    return {
      title: lecture.title,
      facts: (
        <>
          {examHintCount != null && examHintCount > 0 && (
            <span className="kh-on-exam">{t("desk.examHints", { count: examHintCount })}</span>
          )}
          {lecture.held_on ? (
            <span>
              <span className="kh-num">{formatNumericDate(lecture.held_on, true)}</span>
            </span>
          ) : (
            <span>{t("lectures.noDate")}</span>
          )}
          <span>
            <span className="kh-num">{formatClock(lecture.duration_sec)}</span>
          </span>
          <span className="kh-text">{t("desk.notOpened")}</span>
        </>
      ),
      action: t("desk.openLecture"),
      href: ROUTES.lecture(courseId, lecture.id),
    };
  }
  if (step.kind === NEXT_STEP_KIND.MOCK_EXAM) {
    return {
      title: t("desk.examsTitle"),
      facts: <span>{t("desk.examsFacts")}</span>,
      action: t("desk.exams"),
      href: ROUTES.section(courseId, "exams"),
    };
  }
  if (step.kind === NEXT_STEP_KIND.CONFIRM_TEMPLATE) {
    return {
      title: t("desk.templateTitle"),
      facts: <span>{t("desk.templateFacts")}</span>,
      action: t("desk.template"),
      href: ROUTES.section(courseId, "exams"),
    };
  }
  if (step.kind === NEXT_STEP_KIND.ADD_LECTURE) {
    return {
      title: t("desk.firstLectureTitle"),
      facts: <span>{t("desk.firstLectureFacts")}</span>,
      action: t("nav.addLecture"),
      href: null,
    };
  }
  return {
    title: t("desk.practiceTitle"),
    facts: <span>{t(step.examWeek ? "desk.practiceExamWeekFacts" : "desk.practiceFacts")}</span>,
    action: t("desk.practice"),
    href: ROUTES.section(courseId, "practice"),
  };
}
