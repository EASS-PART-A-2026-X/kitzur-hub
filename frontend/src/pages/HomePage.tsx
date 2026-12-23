/**
 * Home: the Control Center with every course as a card and one calendar for all of them.
 */
import { Button, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Course } from "../api/types";
import { CalendarPanel } from "../components/CalendarPanel";
import { ContentPanel } from "../components/ContentPanel";
import { CourseFormModal } from "../components/CourseFormModal";
import { CourseGrid } from "../components/CourseGrid";
import { HomeSidebar } from "../components/HomeSidebar";
import { QueryState } from "../components/QueryState";
import { CALENDAR_VARIANT } from "../config/calendar";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCalendar } from "../hooks/useCalendar";
import { useCourses } from "../hooks/useCourses";
import { usePageTitle } from "../hooks/usePageTitle";

/**
 * Render the side column and the Control Center.
 *
 * @returns The page.
 */
export function HomePage() {
  const { t } = useTranslation();
  usePageTitle(t("home.title"));
  const navigate = useNavigate();
  const courses = useCourses();
  const [creating, create] = useDisclosure(false);
  return (
    <>
      <HomeSidebar courses={courses.data ?? []} />
      <ContentPanel>
        <header className="kh-home-head">
          <h1 className="kh-home-title">{t("home.title")}</h1>
          <p className="kh-muted">{t("home.lead")}</p>
        </header>
        <QueryState query={courses} skeletonRows={SKELETON_ROWS.LIST}>
          {(items) =>
            items.length > 0 ? (
              <ControlCenter courses={items} onNew={create.open} />
            ) : (
              <FirstCourse onNew={create.open} />
            )
          }
        </QueryState>
        <CourseFormModal
          opened={creating}
          onClose={create.close}
          onSaved={(course) => navigate(ROUTES.course(course.id))}
        />
      </ContentPanel>
    </>
  );
}

/**
 * The course grid over the calendar of every course.
 *
 * Developer note: the calendar loads only once the courses did, so a backend outage shows one
 * error with its retry instead of two.
 *
 * @param props The non-empty course list and the "new course" action.
 * @returns The Control Center content.
 */
function ControlCenter({ courses, onNew }: { courses: Course[]; onNew: () => void }) {
  const calendar = useCalendar(null);
  return (
    <div className="kh-home">
      <CourseGrid courses={courses} onNew={onNew} />
      <CalendarPanel calendar={calendar} variant={CALENDAR_VARIANT.WIDE} />
    </div>
  );
}

/**
 * The fresh-database start: explain and offer to create a course.
 *
 * @param props The "new course" action.
 * @returns The start screen.
 */
function FirstCourse({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation();
  return (
    <Stack align="flex-start">
      <Text c="dimmed">{t("courses.empty")}</Text>
      <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} />} onClick={onNew}>
        {t("courses.new")}
      </Button>
    </Stack>
  );
}
