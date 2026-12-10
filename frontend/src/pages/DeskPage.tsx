/**
 * The course desk (placeholder): course name and the course edit and delete actions.
 */
import { Button, Group, Stack, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CourseFormModal } from "../components/CourseFormModal";
import { ROUTES } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteCourse } from "../hooks/useCourses";
import { useLastCourse } from "../hooks/useLocalMemory";
import { useNotify } from "../hooks/useNotify";
import { dirOf } from "../lib/text";

/**
 * Show the open course with its edit and delete actions.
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
    <Stack>
      <Title order={1} dir={dirOf(course.name)}>
        {course.name}
      </Title>
      <Group gap="xs">
        <Button variant="subtle" onClick={edit.open}>
          {t("common.edit")}
        </Button>
        <Button variant="subtle" onClick={confirm.open}>
          {t("common.delete")}
        </Button>
      </Group>

      <CourseFormModal opened={editing} onClose={edit.close} course={course} />
      <ConfirmDialog
        opened={confirming}
        title={t("courses.deleteTitle")}
        message={t("courses.deleteConfirm", { name: course.name })}
        loading={remove.isPending}
        onConfirm={deleteCourse}
        onClose={confirm.close}
      />
    </Stack>
  );
}
