/**
 * The Desk's stat strip: lectures, open tasks, course materials and mock exams at a glance.
 */
import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture, Material, MockExamSummary, Task } from "../api/types";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { openByDueDate } from "../lib/desk";
import { QueryState } from "./QueryState";

interface DeskStatsProps {
  /** The open course. */
  courseId: number;
  /** In-page link to the Desk's lecture list. */
  lecturesHref: string;
  lectures: UseQueryResult<Lecture[]>;
  tasks: UseQueryResult<Task[]>;
  materials: UseQueryResult<Material[]>;
  mockExams: UseQueryResult<MockExamSummary[]>;
}

/**
 * Four compact stat cards, each a link to where that count lives.
 *
 * @param props The course, the lecture list anchor and the four queries.
 * @returns The stat strip.
 */
export function DeskStats({
  courseId,
  lecturesHref,
  lectures,
  tasks,
  materials,
  mockExams,
}: DeskStatsProps) {
  const { t } = useTranslation();

  /**
   * A count as text, or "none yet" for zero.
   *
   * @param count How many there are.
   * @param key The plural label for a non-zero count.
   * @returns The stat value.
   */
  const countOrNone = (
    count: number,
    key: "desk.stats.filesCount" | "desk.stats.examsAvailable",
  ) => (count === 0 ? t("desk.stats.noneYet") : t(key, { count }));

  return (
    <ul className="kh-stats">
      <StatCard label={t("desk.stats.lectures")} href={lecturesHref} query={lectures}>
        {(items) => <span className="kh-num">{items.length}</span>}
      </StatCard>
      <StatCard
        label={t("desk.stats.openTasks")}
        href={ROUTES.section(courseId, "tasks")}
        query={tasks}
      >
        {(items) => <span className="kh-num">{openByDueDate(items).length}</span>}
      </StatCard>
      <StatCard
        label={t("desk.stats.materials")}
        href={ROUTES.section(courseId, "materials")}
        query={materials}
      >
        {(items) => countOrNone(items.length, "desk.stats.filesCount")}
      </StatCard>
      <StatCard
        label={t("desk.stats.mockExams")}
        href={ROUTES.section(courseId, "exams")}
        query={mockExams}
      >
        {(items) => countOrNone(items.length, "desk.stats.examsAvailable")}
      </StatCard>
    </ul>
  );
}

interface StatCardProps<T> {
  label: string;
  href: string;
  query: UseQueryResult<T[]>;
  children: (items: T[]) => ReactNode;
}

/**
 * One stat card: a small label over its value, the whole card a link.
 *
 * @param props The label, the link, the query and how to show its value.
 * @returns The list item.
 */
function StatCard<T>({ label, href, query, children }: StatCardProps<T>) {
  const labelId = useId();
  return (
    <li className="kh-stat">
      <Link to={href} className="kh-stat-link" aria-labelledby={labelId}>
        <span id={labelId} className="kh-eyebrow">
          {label}
        </span>
        <span className="kh-stat-value">
          <QueryState query={query} skeletonRows={SKELETON_ROWS.SINGLE}>
            {children}
          </QueryState>
        </span>
      </Link>
    </li>
  );
}
