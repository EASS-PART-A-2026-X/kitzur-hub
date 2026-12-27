/**
 * "This will be on the exam": the course-wide radar under the exam template, collapsible so it
 * never crowds the template and mock exam work above it.
 */
import { Text, Title, UnstyledButton } from "@mantine/core";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CourseRadar } from "../../api/types";
import { SKELETON_ROWS } from "../../config/constants";
import { QueryState } from "../QueryState";
import { RadarBoard } from "./RadarBoard";

interface CourseRadarSectionProps {
  courseId: number;
  radar: UseQueryResult<CourseRadar>;
  /** False only when it is known that no lecture has a summary, so there was nowhere to look. */
  summarized: boolean;
}

/**
 * Render the title with its show or hide toggle, a short note on how the radar is used, and
 * the radar itself or its empty state.
 *
 * @param props The course, its radar query and whether any lecture was summarized.
 * @returns The section.
 */
export function CourseRadarSection({ courseId, radar, summarized }: CourseRadarSectionProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  return (
    <section className="kh-radar" aria-label={t("exams.radar.title")}>
      <header className="kh-radar-head">
        <Title order={2} size="h4">
          {t("exams.radar.title")}
        </Title>
        <UnstyledButton
          className="kh-text-action"
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
        >
          {open ? t("exams.radar.hide") : t("exams.radar.show")}
        </UnstyledButton>
      </header>
      {open && (
        <>
          <Text size="sm" className="kh-muted">
            {t("exams.radar.intro")}
          </Text>
          <QueryState
            query={radar}
            isEmpty={(data) => data.hits.length === 0}
            empty={t(summarized ? "exams.radar.noHits" : "exams.radar.empty")}
            skeletonRows={SKELETON_ROWS.SHORT}
          >
            {(data) => <RadarBoard courseId={courseId} radar={data} />}
          </QueryState>
        </>
      )}
    </section>
  );
}
