/**
 * Home: the Control Center with every course as a card and one calendar for all of them.
 */
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Course } from "../api/types";
import { CalendarPanel } from "../components/CalendarPanel";
import { ContentPanel } from "../components/ContentPanel";
import { CourseFormModal } from "../components/CourseFormModal";
import { CourseGrid } from "../components/CourseGrid";
import { HomeNextStep } from "../components/HomeNextStep";
import { HomeSidebar } from "../components/HomeSidebar";
import { HomeStart } from "../components/HomeStart";
import { HomeWeeklyMissions } from "../components/HomeWeeklyMissions";
import { PassingThread } from "../components/PassingThread";
import { QueryState } from "../components/QueryState";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCalendar } from "../hooks/useCalendar";
import { useCourses } from "../hooks/useCourses";
import { useLastCourse } from "../hooks/useLocalMemory";
import { usePageTitle } from "../hooks/usePageTitle";
import { isFirstTry } from "../lib/query";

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
        <PassingThread />
        <div className="kh-home-shell">
          <header className="kh-home-head">
            <h1 className="kh-home-title">{t("home.title")}</h1>
            <p className="kh-muted">{t("home.lead")}</p>
          </header>
          <QueryState query={courses} skeletonRows={SKELETON_ROWS.LIST}>
            {(items) =>
              items.length > 0 ? (
                <ControlCenter courses={items} onNew={create.open} />
              ) : (
                <HomeStart onNew={create.open} />
              )
            }
          </QueryState>
        </div>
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
  const { lastCourseId } = useLastCourse();
  return (
    <div className="kh-home">
      <CourseGrid courses={courses} onNew={onNew} />
      <div className="kh-home-board">
        <div className="kh-home-focus">
          <HomeNextStep
            courses={courses}
            calendarItems={calendar.data ?? []}
            pending={isFirstTry(calendar)}
            lastCourseId={lastCourseId}
          />
          <HomeWeeklyMissions calendar={calendar} />
        </div>
        <CalendarPanel calendar={calendar} />
      </div>
    </div>
  );
}
