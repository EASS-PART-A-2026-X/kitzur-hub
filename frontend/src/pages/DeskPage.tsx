/**
 * The course Desk: exam countdown, the one suggested next step, and the schedule.
 */
import { Button, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import type { Course, Lecture, Task } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CourseFormModal } from "../components/CourseFormModal";
import { ExamCountdown } from "../components/ExamCountdown";
import { QueryState } from "../components/QueryState";
import { Schedule } from "../components/Schedule";
import { ROUTES } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteCourse } from "../hooks/useCourses";
import { useLectures } from "../hooks/useLectures";
import { useLastCourse, useOpenedLectures } from "../hooks/useLocalMemory";
import { useNotify } from "../hooks/useNotify";
import { useTasks } from "../hooks/useTasks";
import { daysUntil, formatNumericDate } from "../lib/dates";
import { formatClock, relativeDays } from "../lib/format";
import { type NextStep, pickNextStep } from "../lib/nextStep";
import { dirOf } from "../lib/text";

/**
 * Show the open course's Desk with its edit and delete actions.
 *
 * @returns The page content.
 */
export function DeskPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const navigate = useNavigate();
  const notify = useNotify();
  const { forget } = useLastCourse();
  const remove = useDeleteCourse(course.id);
  const tasks = useTasks(course.id, null);
  const lectures = useLectures(course.id);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);

  /** Delete the course and let home pick the next one. */
  const deleteCourse = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        notify.success(t("courses.deleted"));
        forget();
        navigate(ROUTES.home);
      },
      onError: (error) => {
        confirm.close();
        notify.error(error);
      },
    });

  return (
    <div className="kh-desk">
      <header className="kh-desk-head">
        <div>
          {/* User values sit in their own direction runs, so "CS-101" never reorders the line. */}
          <p className="kh-muted kh-small kh-facts">
            <span>
              {t("desk.semester")} <bdi dir={dirOf(course.semester)}>{course.semester}</bdi>
            </span>
            <bdi dir={dirOf(course.code)}>{course.code}</bdi>
          </p>
          <h1 className="kh-desk-title" dir={dirOf(course.name)}>
            {course.name}
          </h1>
          <div className="kh-desk-actions">
            <UnstyledButton className="kh-text-link" onClick={edit.open}>
              {t("common.edit")}
            </UnstyledButton>
            <UnstyledButton className="kh-text-link" onClick={confirm.open}>
              {t("common.delete")}
            </UnstyledButton>
          </div>
        </div>
        <ExamCountdown examDate={course.exam_date} onSetDate={edit.open} />
      </header>

      <QueryState query={tasks} skeletonRows={2}>
        {(taskList) => (
          <>
            <QueryState query={lectures} skeletonRows={1}>
              {(lectureList) => (
                <NextStepRow course={course} tasks={taskList} lectures={lectureList} />
              )}
            </QueryState>
            <Schedule
              tasks={openByDueDate(taskList)}
              tasksHref={ROUTES.section(course.id, "tasks")}
            />
          </>
        )}
      </QueryState>

      <CourseFormModal opened={editing} onClose={edit.close} course={course} />
      <ConfirmDialog
        opened={confirming}
        title={t("courses.deleteTitle")}
        message={t("courses.deleteConfirm", { name: course.name })}
        loading={remove.isPending}
        onConfirm={deleteCourse}
        onClose={confirm.close}
      />
    </div>
  );
}

/**
 * Open tasks, earliest deadline first, undated last.
 *
 * @param tasks All of a course's tasks.
 * @returns The open ones, sorted.
 */
function openByDueDate(tasks: Task[]): Task[] {
  // Deadlines are zone-less wall-clock strings, so string order is time order.
  return tasks
    .filter((task) => task.status !== "done")
    .sort((a, b) => {
      if (a.due_at == null && b.due_at == null) return 0;
      if (a.due_at == null || b.due_at == null) return a.due_at == null ? 1 : -1;
      return a.due_at.localeCompare(b.due_at);
    });
}

interface NextStepRowProps {
  /** The open course. */
  course: Course;
  /** The course's tasks. */
  tasks: Task[];
  /** The course's lectures. */
  lectures: Lecture[];
}

/**
 * The one next step: a title, a line of facts and the page's only primary button.
 *
 * @param props The course with its tasks and lectures.
 * @returns The next-step section.
 */
function NextStepRow({ course, tasks, lectures }: NextStepRowProps) {
  const { t } = useTranslation();
  const { opened } = useOpenedLectures();
  const headingId = useId();
  const step = pickNextStep(tasks, lectures, opened, new Date());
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
      <Button component={Link} to={href} variant="filled" size="lg">
        {action}
      </Button>
    </section>
  );
}

/** What the next-step row shows for one step. */
interface StepView {
  title: string;
  facts: ReactNode;
  action: string;
  href: string;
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
  t: ReturnType<typeof useTranslation>["t"],
): StepView {
  if (step.kind === "task") {
    const { task } = step;
    const due = task.due_at;
    const days = daysUntil(due);
    return {
      title: task.title,
      facts: (
        <>
          <span>{t(`tasks.kinds.${task.kind}`)}</span>
          <span className={days < 0 ? "kh-overdue" : undefined}>
            <span className="kh-num">{formatNumericDate(due)}</span> {relativeDays(t, days)}
          </span>
          {task.weight_pct != null && <span className="kh-num">{task.weight_pct}%</span>}
        </>
      ),
      action: t("desk.openTask"),
      href: ROUTES.section(courseId, "tasks"),
    };
  }
  if (step.kind === "lecture") {
    const { lecture } = step;
    return {
      title: lecture.title,
      facts: (
        <>
          {lecture.held_on ? (
            <span className="kh-num">{formatNumericDate(lecture.held_on, true)}</span>
          ) : (
            <span>{t("lectures.noDate")}</span>
          )}
          <span className="kh-num">{formatClock(lecture.duration_sec)}</span>
          <span className="kh-text">{t("desk.notOpened")}</span>
        </>
      ),
      action: t("desk.openLecture"),
      href: ROUTES.lecture(courseId, lecture.id),
    };
  }
  // The mock exam route ships in stage 3.8; until then practice is the closest real page.
  return {
    title: t("desk.practiceTitle"),
    facts: <span>{t("desk.practiceFacts")}</span>,
    action: t("desk.practice"),
    href: ROUTES.section(courseId, "practice"),
  };
}
