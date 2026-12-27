/**
 * "This week's missions" on the Control Center: open tasks due this week (plus overdue tasks) and
 * imminent course exams across all courses, and the next deadline when it is further away.
 */
import { IconChecklist, IconCircleCheck } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CALENDAR_ITEM_KIND } from "../api/generated";
import type { CalendarItem } from "../api/types";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { courseTone } from "../lib/courseColor";
import { formatDate } from "../lib/dates";
import { relativeDays } from "../lib/format";
import { type HomeMission, weeklyMissions } from "../lib/home";
import { dirOf } from "../lib/text";
import { CourseDot } from "./CourseDot";
import { QueryState } from "./QueryState";

interface HomeWeeklyMissionsProps {
  /** Calendar query covering every course's dated tasks and exams. */
  calendar: UseQueryResult<CalendarItem[]>;
}

/**
 * Render this week's cross-course missions list, or a calm empty note when the week is clear.
 *
 * @param props The shared calendar query.
 * @returns The weekly missions section.
 */
export function HomeWeeklyMissions({ calendar }: HomeWeeklyMissionsProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section className="kh-home-block kh-home-panel" aria-labelledby={headingId}>
      <div className="kh-section-head">
        <h2 id={headingId} className="kh-home-section-title">
          <IconChecklist size={ICON_SIZE.TEXT} aria-hidden />
          {t("home.missionsHeading")}
        </h2>
      </div>
      <QueryState query={calendar} skeletonRows={SKELETON_ROWS.SHORT}>
        {(items) => {
          const { items: missions, hidden, next } = weeklyMissions(items);
          return (
            <>
              {missions.length > 0 ? (
                <MissionList missions={missions} />
              ) : (
                <p className="kh-home-missions-empty">
                  <IconCircleCheck size={ICON_SIZE.NAV} aria-hidden />
                  <span>{t(next.length > 0 ? "home.missionsClear" : "home.missionsEmpty")}</span>
                </p>
              )}
              {hidden > 0 && (
                <p className="kh-muted kh-small">{t("home.missionsMore", { count: hidden })}</p>
              )}
              {next.length > 0 && (
                <>
                  <h3 className="kh-home-next-deadline">{t("home.nextDeadline")}</h3>
                  <MissionList missions={next} />
                </>
              )}
            </>
          );
        }}
      </QueryState>
    </section>
  );
}

/**
 * Deadline rows, each linking to where the student handles it.
 *
 * @param props The missions in display order.
 * @returns The list.
 */
function MissionList({ missions }: { missions: HomeMission[] }) {
  const { t } = useTranslation();
  return (
    <ul className="kh-home-missions">
      {missions.map((mission) => {
        const isExam = mission.kind === CALENDAR_ITEM_KIND.EXAM;
        const isOverdue = mission.days < 0;
        const to = isExam
          ? ROUTES.section(mission.courseId, "exams")
          : ROUTES.section(mission.courseId, "tasks");
        const title = isExam ? t("desk.examDeadline") : mission.title;
        const daysClass = isOverdue ? "kh-overdue" : isExam ? "kh-on-exam" : "kh-muted";
        return (
          <li key={mission.id}>
            <Link
              to={to}
              className="kh-home-mission-row"
              data-course-tone={courseTone(mission.courseId)}
              data-kind={mission.kind}
              data-overdue={isOverdue || undefined}
            >
              <CourseDot courseId={mission.courseId} />
              <span className="kh-home-mission-main">
                <span className="kh-home-mission-text">
                  <span
                    className={
                      isExam ? "kh-home-mission-title kh-on-exam" : "kh-home-mission-title"
                    }
                    dir={dirOf(title)}
                  >
                    {title}
                  </span>
                  <span className="kh-home-mission-course">
                    <bdi className="kh-course-pill" dir={dirOf(mission.courseCode)}>
                      {mission.courseCode}
                    </bdi>
                    <span className="kh-truncate" dir={dirOf(mission.courseName)}>
                      {mission.courseName}
                    </span>
                  </span>
                </span>
                <span className="kh-deadline-meta">
                  <span className="kh-num kh-muted">{formatDate(mission.due)}</span>
                  <span className={daysClass}>{relativeDays(t, mission.days)}</span>
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
