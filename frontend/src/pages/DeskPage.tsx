/**
 * The course Desk: a dashboard with the exam countdown, the one suggested next step, course stats,
 * every course tool and the lectures. The course calendar rail beside every course page holds
 * the schedule.
 */
import { ActionIcon, Button, Menu } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconBook, IconPencil, IconSettings, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CourseFormModal } from "../components/CourseFormModal";
import { DeskLectures } from "../components/DeskLectures";
import { DeskStats } from "../components/DeskStats";
import { DeskToolsHub } from "../components/DeskToolsHub";
import { ExamCountdown } from "../components/ExamCountdown";
import { NextStepRow } from "../components/NextStepRow";
import { QueryState } from "../components/QueryState";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteCourse } from "../hooks/useCourses";
import { useExamTemplate } from "../hooks/useExamTemplate";
import { useLectures } from "../hooks/useLectures";
import { useLastCourse } from "../hooks/useLocalMemory";
import { useMaterials } from "../hooks/useMaterials";
import { useMockExams } from "../hooks/useMockExams";
import { useNotify } from "../hooks/useNotify";
import { useTasks } from "../hooks/useTasks";
import { dirOf } from "../lib/text";

/** A short pop keeps the menu feeling attached to the gear without slowing the user down. */
const MENU_TRANSITION_MS = 150;

const MENU_TRANSITION = { transition: "pop", duration: MENU_TRANSITION_MS } as const;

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
  const materials = useMaterials(course.id);
  const mockExams = useMockExams(course.id);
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
      <div className="kh-desk-main">
        <header className="kh-desk-head">
          <div>
            {/* User values sit in their own direction runs, so "CS-101" never reorders the line. */}
            <p className="kh-muted kh-small kh-facts">
              <span>
                {t("desk.semester")} <bdi dir={dirOf(course.semester)}>{course.semester}</bdi>
              </span>
              <span>
                <bdi dir={dirOf(course.code)}>{course.code}</bdi>
              </span>
            </p>
            <div className="kh-desk-title-row">
              <h1 className="kh-desk-title" dir={dirOf(course.name)}>
                {course.name}
              </h1>
              <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={t("courses.settingsLabel", { name: course.name })}
                  >
                    <IconSettings size={ICON_SIZE.NAV} aria-hidden />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconPencil size={ICON_SIZE.MENU} />} onClick={edit.open}>
                    {t("common.edit")}
                  </Menu.Item>
                  <Menu.Item
                    color="red"
                    leftSection={<IconTrash size={ICON_SIZE.MENU} />}
                    onClick={confirm.open}
                  >
                    {t("common.delete")}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
            <Button
              component={Link}
              to={ROUTES.section(course.id, "materials")}
              variant="default"
              className="kh-syllabus-button"
              leftSection={<IconBook size={ICON_SIZE.TEXT} aria-hidden />}
            >
              {t("desk.syllabusButton")}
            </Button>
          </div>
          <ExamCountdown examDate={course.exam_date} onSetDate={edit.open} />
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
                />
              )}
            </QueryState>
          )}
        </QueryState>
        <DeskStats
          courseId={course.id}
          lectures={lectures}
          tasks={tasks}
          materials={materials}
          mockExams={mockExams}
        />
        <DeskToolsHub courseId={course.id} />
        <DeskLectures courseId={course.id} lectures={lectures} />
      </div>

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
