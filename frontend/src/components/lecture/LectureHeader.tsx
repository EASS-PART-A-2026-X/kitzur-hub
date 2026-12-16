/**
 * A lecture's title block: its facts, title and actions.
 */
import { Button, Group } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { LectureDetail } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { formatLocal } from "../../lib/dates";
import { formatClock } from "../../lib/format";
import { dirOf } from "../../lib/text";

/** The Analyze action, once the lecture's analysis state is known. */
interface AnalyzeAction {
  /** The lecture has a saved analysis, so the action runs it again. */
  analyzed: boolean;
  /** An analysis is running or being started. */
  working: boolean;
  onClick: () => void;
}

interface LectureHeaderProps {
  lecture: LectureDetail;
  /** The Analyze action, or null while the analysis is loading. */
  analyze: AnalyzeAction | null;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Date, length and block count over the title, then ask, practice, analyze, edit and delete.
 *
 * @param props The lecture, its Analyze action and the edit and delete handlers.
 * @returns The header.
 */
export function LectureHeader({ lecture, analyze, onEdit, onDelete }: LectureHeaderProps) {
  const { t, i18n } = useTranslation();
  return (
    <header className="kh-title-block">
      <div>
        <p className="kh-meta kh-figures">
          {lecture.held_on ? formatLocal(lecture.held_on, i18n.language) : t("lectures.noDate")}
          {" · "}
          <span className="kh-ts">{formatClock(lecture.duration_sec)}</span>
          {" · "}
          {t("lectures.segments", { count: lecture.segment_count })}
        </p>
        <h1 dir={dirOf(lecture.title)}>{lecture.title}</h1>
      </div>
      <Group gap="xs">
        <Button
          component={Link}
          to={ROUTES.askLecture(lecture.course_id, lecture.id)}
          variant="default"
        >
          {t("ask.askAbout")}
        </Button>
        <Button
          component={Link}
          to={ROUTES.practiceLecture(lecture.course_id, lecture.id)}
          variant="default"
        >
          {t("lectures.practiceThis")}
        </Button>
        {analyze && (
          <Button variant="default" disabled={analyze.working} onClick={analyze.onClick}>
            {analyze.analyzed ? t("lectureAnalysis.reanalyze") : t("lectureAnalysis.analyze")}
          </Button>
        )}
        <Button variant="default" onClick={onEdit}>
          {t("common.edit")}
        </Button>
        <Button variant="default" onClick={onDelete}>
          {t("common.delete")}
        </Button>
      </Group>
    </header>
  );
}
