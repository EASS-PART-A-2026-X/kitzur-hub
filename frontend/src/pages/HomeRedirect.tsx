/**
 * Home: open the last visited course, or start the first one.
 */
import { Button, Stack, Text, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router";
import type { Course } from "../api/types";
import { ContentPanel } from "../components/ContentPanel";
import { CourseFormModal } from "../components/CourseFormModal";
import { QueryState } from "../components/QueryState";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCourses } from "../hooks/useCourses";
import { useLastCourse } from "../hooks/useLocalMemory";

/**
 * Load the courses and decide where home goes.
 *
 * @returns A redirect, or the first-course start.
 */
export function HomeRedirect() {
  const courses = useCourses();
  return (
    <ContentPanel>
      <QueryState query={courses} skeletonRows={SKELETON_ROWS.LIST}>
        {(items) => (items.length > 0 ? <OpenCourse courses={items} /> : <FirstCourse />)}
      </QueryState>
    </ContentPanel>
  );
}

/**
 * Redirect to the stored last course, or to the first course when it is gone.
 *
 * @param props The non-empty course list.
 * @returns The redirect.
 */
function OpenCourse({ courses }: { courses: Course[] }) {
  const { lastCourseId, forget } = useLastCourse();
  const stored = courses.find((course) => course.id === lastCourseId);
  const stale = lastCourseId !== null && !stored;

  useEffect(() => {
    if (stale) forget();
  }, [stale, forget]);

  return <Navigate to={ROUTES.course((stored ?? courses[0]).id)} replace />;
}

/**
 * The fresh-database start: explain and offer to create a course.
 *
 * @returns The start screen.
 */
function FirstCourse() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [creating, { open, close }] = useDisclosure(false);
  return (
    <Stack align="flex-start">
      <Title order={1}>{t("app.name")}</Title>
      <Text c="dimmed">{t("courses.empty")}</Text>
      <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} />} onClick={open}>
        {t("courses.new")}
      </Button>
      <CourseFormModal
        opened={creating}
        onClose={close}
        onSaved={(course) => navigate(ROUTES.course(course.id))}
      />
    </Stack>
  );
}
