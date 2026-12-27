/**
 * The end of a Zoom import: says the lecture is in the course and where to go next.
 */
import { Button, Group, Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { dirOf } from "../lib/text";

interface ZoomImportDoneProps {
  course: Course;
  lectureId: number;
  /** The recording's name, empty when Zoom gave none. */
  title: string;
  /** The course already had this lecture, so nothing was added. */
  existed: boolean;
}

/**
 * Confirm the import and offer the lecture or the course's lecture list.
 *
 * Developer note: the import button the user pressed is gone by now, so focus moves to the
 * heading; this also makes a screen reader read the result.
 *
 * @param props The course, the lecture, and whether it was there before.
 * @returns The confirmation card.
 */
export function ZoomImportDone({ course, lectureId, title, existed }: ZoomImportDoneProps) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <section className="kh-arrived kh-import-done">
      <span className="kh-ok-badge" aria-hidden>
        <IconCheck size={ICON_SIZE.NAV} />
      </span>
      <h2 ref={headingRef} tabIndex={-1} className="kh-arrived-title">
        {t(existed ? "zoomImport.exists" : "zoomImport.imported")}
      </h2>
      {title && (
        <Text fw={600} dir={dirOf(title)}>
          {title}
        </Text>
      )}
      <Text c="dimmed">
        {t("zoomImport.inCourse")} <bdi>{course.name}</bdi>
      </Text>
      <Text>{t("zoomImport.nextHint")}</Text>
      <Group gap="sm" justify="center">
        <Button component={Link} to={ROUTES.lecture(course.id, lectureId)} size="md">
          {t("desk.openLecture")}
        </Button>
        <Button component={Link} to={ROUTES.lectures(course.id)} size="md" variant="default">
          {t("zoomImport.allLectures")}
        </Button>
      </Group>
    </section>
  );
}
