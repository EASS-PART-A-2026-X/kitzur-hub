/**
 * The Control Center's "What should I do next?" card: one cross-course action based on overdue
 * tasks, this week's deadlines, upcoming exams or the last opened course.
 */
import { Button, Skeleton } from "@mantine/core";
import { IconBolt } from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CalendarItem, Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { HOME_NEXT_KIND } from "../config/home";
import { formatDate } from "../lib/dates";
import { relativeDays } from "../lib/format";
import { pickHomeNextStep } from "../lib/home";
import { dirOf } from "../lib/text";

/** Skeleton widths matching a calm two-line next-step card while calendar loads. */
const NEXT_SKELETON_HEIGHT = "1.25rem";
const NEXT_SKELETON_META_HEIGHT = "0.95rem";
const NEXT_SKELETON_TITLE_WIDTH = "60%";
const NEXT_SKELETON_META_WIDTH = "42%";

interface HomeNextStepProps {
  /** All courses in the workspace. */
  courses: Course[];
  /** Loaded calendar items across all courses. */
  calendarItems: CalendarItem[];
  /** True while the calendar is still on its first fetch, preventing a premature course fallback. */
  pending?: boolean;
  /** Last opened course id from local storage, if any. */
  lastCourseId: number | null;
}

/**
 * Render the single suggested cross-course next action on the Home dashboard.
 *
 * @param props Courses, calendar items, pending flag and last visited course id.
 * @returns The next-step section, or null if there are no courses.
 */
export function HomeNextStep({
  courses,
  calendarItems,
  pending = false,
  lastCourseId,
}: HomeNextStepProps) {
  const { t } = useTranslation();
  const headingId = useId();
  if (courses.length === 0) return null;

  if (pending) {
    return (
      <section className="kh-next kh-home-next" aria-labelledby={headingId}>
        <div className="kh-next-body">
          <NextStepHeading id={headingId} />
          <div
            className="kh-next-body"
            role="status"
            aria-busy="true"
            aria-label={t("common.loading")}
          >
            <Skeleton
              className="kh-skeleton"
              animate={false}
              height={NEXT_SKELETON_HEIGHT}
              width={NEXT_SKELETON_TITLE_WIDTH}
            />
            <Skeleton
              className="kh-skeleton"
              animate={false}
              height={NEXT_SKELETON_META_HEIGHT}
              width={NEXT_SKELETON_META_WIDTH}
            />
          </div>
        </div>
      </section>
    );
  }

  const step = pickHomeNextStep(courses, calendarItems, lastCourseId);
  if (!step) return null;

  if (step.kind === HOME_NEXT_KIND.COURSE) {
    const { course, remembered } = step;
    return (
      <section className="kh-next kh-home-next" aria-labelledby={headingId}>
        <div className="kh-next-body">
          <NextStepHeading id={headingId} />
          <p className="kh-home-next-title" dir={dirOf(course.name)}>
            {course.name}
          </p>
          <p className="kh-muted kh-small kh-facts">
            <span>
              <bdi dir={dirOf(course.code)}>{course.code}</bdi>
            </span>
            <span>{t(remembered ? "home.nextCourseHint" : "home.nextCourseFallback")}</span>
          </p>
        </div>
        <Button component={Link} to={ROUTES.course(course.id)} variant="filled" size="sm">
          {t("home.openCourse")}
        </Button>
      </section>
    );
  }

  const { mission } = step;
  const isExam = step.kind === HOME_NEXT_KIND.EXAM;
  const isOverdue = step.kind === HOME_NEXT_KIND.OVERDUE;
  const to = isExam
    ? ROUTES.section(mission.courseId, "exams")
    : ROUTES.section(mission.courseId, "tasks");
  const title = isExam ? t("home.examTitle", { course: mission.courseName }) : mission.title;
  const cta = isExam ? t("home.prepareExam") : t("desk.openTask");

  return (
    <section className="kh-next kh-home-next" aria-labelledby={headingId}>
      <div className="kh-next-body">
        <NextStepHeading id={headingId} />
        <p className="kh-home-next-title" dir={dirOf(title)}>
          {title}
        </p>
        <p className="kh-muted kh-small kh-facts">
          <span>
            <bdi dir={dirOf(mission.courseName)}>{mission.courseName}</bdi>
          </span>
          <span className={isOverdue ? "kh-overdue" : isExam ? "kh-on-exam" : undefined}>
            {relativeDays(t, mission.days)}
          </span>
          <span>
            <span className="kh-num">{formatDate(mission.due)}</span>
          </span>
        </p>
      </div>
      <Button component={Link} to={to} variant="filled" size="sm">
        {cta}
      </Button>
    </section>
  );
}

/**
 * The card's heading with its icon, the same while loading and once the step is known.
 *
 * @param props The id that labels the section.
 * @returns The heading.
 */
function NextStepHeading({ id }: { id: string }) {
  const { t } = useTranslation();
  return (
    <h2 id={id} className="kh-eyebrow">
      <IconBolt size={ICON_SIZE.NAV} aria-hidden />
      {t("home.nextStepHeading")}
    </h2>
  );
}
