/**
 * The course Desk: exam countdown, the one suggested next step, upcoming deadlines and lectures.
 */
import { useDisclosure } from "@mantine/hooks";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { TASK_STATUS } from "../api/generated";
import { CourseDeleteDialog } from "../components/CourseDeleteDialog";
import { CourseFormModal } from "../components/CourseFormModal";
import { DeskDeadlines } from "../components/DeskDeadlines";
import { DeskLectures } from "../components/DeskLectures";
import { DeskSyllabusButton } from "../components/DeskSyllabusButton";
import { DeskToolsHub } from "../components/DeskToolsHub";
import { ExamCountdown } from "../components/ExamCountdown";
import { NextStepRow } from "../components/NextStepRow";
import { PassingThread } from "../components/PassingThread";
import { QueryState } from "../components/QueryState";
import { RowActionsMenu } from "../components/RowActionsMenu";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCourseRadar } from "../hooks/useCourseRadar";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteCourse } from "../hooks/useCourses";
import { useExamTemplate } from "../hooks/useExamTemplate";
import { useLectures } from "../hooks/useLectures";
import { useLastCourse } from "../hooks/useLocalMemory";
import { useMockExams } from "../hooks/useMockExams";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";
import { useTasks } from "../hooks/useTasks";
import { courseTone } from "../lib/courseColor";
import { isFirstTry } from "../lib/query";
import { dirOf } from "../lib/text";

/**
 * Show the open course's Desk with its edit and delete actions.
 *
 * @returns The page content.
 */
export function DeskPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.desk"), course.name);
  const navigate = useNavigate();
  const notify = useNotify();
  const { forget } = useLastCourse();
  const remove = useDeleteCourse(course.id);
  const tasks = useTasks(course.id);
  const lectures = useLectures(course.id);
  // Only refine the next step: at most its own row waits for them, never the Desk.
  const examState = useExamTemplate(course.id);
  const radar = useCourseRadar(course.id);
  const mockExams = useMockExams(course.id);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);

  // A ref, because a second submit can arrive before the pending state renders.
  const deleting = useRef(false);

  /** Delete the course once, and let home pick the next one. */
  const deleteCourse = () => {
    if (deleting.current) return;
    deleting.current = true;
    remove.mutate(undefined, {
      onSuccess: () => {
        notify.success(t("courses.deleted"));
        forget();
        navigate(ROUTES.home);
      },
      onError: (error) => {
        deleting.current = false;
        confirm.close();
        notify.error(error);
      },
    });
  };

  // Students often type the word themselves ("סמסטר א'"), so it is added only when missing.
  const semesterWord = t("desk.semester");
  const lectureCount = lectures.data?.length ?? course.lecture_count;
  const openTaskCount = tasks.data
    ? tasks.data.filter((task) => task.status !== TASK_STATUS.DONE).length
    : course.open_task_count;

  return (
    <div className="kh-desk">
      <PassingThread />
      <div className="kh-desk-main">
        <header className="kh-desk-head" data-course-tone={courseTone(course.id)}>
          <div className="kh-desk-head-primary">
            {/* User values sit in their own direction runs, so "CS-101" never reorders the line. */}
            <p className="kh-muted kh-small kh-facts">
              <span>
                {!course.semester.includes(semesterWord) && `${semesterWord} `}
                <bdi dir={dirOf(course.semester)}>{course.semester}</bdi>
              </span>
              <span>
                <bdi className="kh-course-pill" dir={dirOf(course.code)}>
                  {course.code}
                </bdi>
              </span>
            </p>
            <div className="kh-desk-title-row">
              <h1 className="kh-desk-title">
                <bdi dir={dirOf(course.name)}>{course.name}</bdi>
              </h1>
              <RowActionsMenu
                iconSize={ICON_SIZE.NAV}
                label={t("courses.settingsLabel", { name: course.name })}
                onEdit={edit.open}
                onDelete={confirm.open}
              />
            </div>
          </div>
          <div className="kh-desk-head-meta">
            <ExamCountdown examDate={course.exam_date} onSetDate={edit.open} />
            <DeskSyllabusButton courseId={course.id} />
          </div>
        </header>

        <QueryState query={tasks} skeletonRows={SKELETON_ROWS.SHORT}>
          {(taskList) => (
            <QueryState query={lectures} skeletonRows={SKELETON_ROWS.SINGLE}>
              {(lectureList) => (
                <NextStepRow
                  course={course}
                  tasks={taskList}
                  lectures={lectureList}
                  examState={examState.data}
                  radar={radar.data}
                  mockExams={mockExams.data}
                  pending={{
                    examState: isFirstTry(examState),
                    radar: isFirstTry(radar),
                    mockExams: isFirstTry(mockExams),
                  }}
                />
              )}
            </QueryState>
          )}
        </QueryState>
        <DeskToolsHub
          courseId={course.id}
          lectureCount={lectureCount}
          openTaskCount={openTaskCount}
        />
        {tasks.data && <DeskDeadlines course={course} tasks={tasks.data} />}
        <DeskLectures courseId={course.id} lectures={lectures} />
      </div>

      <CourseFormModal opened={editing} onClose={edit.close} course={course} />
      <CourseDeleteDialog
        course={course}
        opened={confirming}
        loading={remove.isPending}
        onConfirm={deleteCourse}
        onClose={confirm.close}
      />
    </div>
  );
}
