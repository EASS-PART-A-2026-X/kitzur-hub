/**
 * The course Desk: exam countdown, the one suggested next step, and the schedule.
 */
import { UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CourseFormModal } from "../components/CourseFormModal";
import { ExamCountdown } from "../components/ExamCountdown";
import { NextStepRow } from "../components/NextStepRow";
import { QueryState } from "../components/QueryState";
import { Schedule } from "../components/Schedule";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteCourse } from "../hooks/useCourses";
import { useExamTemplate } from "../hooks/useExamTemplate";
import { useLectures } from "../hooks/useLectures";
import { useLastCourse } from "../hooks/useLocalMemory";
import { useNotify } from "../hooks/useNotify";
import { useTasks } from "../hooks/useTasks";
import { openByDueDate } from "../lib/desk";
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
  // Only refines the next step, so it never holds back or replaces the Desk while it loads.
  const examState = useExamTemplate(course.id);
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

      <QueryState query={tasks} skeletonRows={SKELETON_ROWS.SHORT}>
        {(taskList) => (
          <>
            <QueryState query={lectures} skeletonRows={SKELETON_ROWS.SINGLE}>
              {(lectureList) => (
                <NextStepRow
                  course={course}
                  tasks={taskList}
                  lectures={lectureList}
                  examState={examState.data}
                />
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
