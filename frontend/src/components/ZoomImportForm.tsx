/**
 * Choose a course for a transcript handed off from Zoom, then import it.
 */
import { Button, Stack, Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Course } from "../api/types";
import { ICON_SIZE } from "../config/constants";
import { useCourseChoice } from "../hooks/useCourseChoice";
import { useNotify } from "../hooks/useNotify";
import { useImportTranscript } from "../hooks/useTranscriptUploads";
import { formatDate } from "../lib/dates";
import { existingLectureId } from "../lib/existingLecture";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { recordedOn, transcriptFile, type ZoomTranscript } from "../lib/zoomHandoff";
import { CourseSelect } from "./CourseSelect";
import { ZoomImportDone } from "./ZoomImportDone";
import { ZoomImportProgress } from "./ZoomImportProgress";

interface ZoomImportFormProps {
  transcript: ZoomTranscript;
  /** The courses to choose from; never empty. */
  courses: Course[];
  /** Called once the transcript is imported (or matched to an existing lecture). */
  onComplete?: () => void;
}

/** A finished import: the lecture, its course, and whether the course had it before. */
interface FinishedImport {
  course: Course;
  lectureId: number;
  existed: boolean;
}

/**
 * Show what arrived, let the user pick a course, import on their click, and confirm it.
 *
 * @param props The decoded transcript and the course list.
 * @returns The form.
 */
export function ZoomImportForm({ transcript, courses, onComplete }: ZoomImportFormProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const [courseId, setCourseId] = useCourseChoice(courses);
  const importTranscript = useImportTranscript();
  const [finished, setFinished] = useState<FinishedImport | null>(null);
  const { meet, duration, transcriptList: lines } = transcript.result;
  const topic = meet.topic ?? "";
  const date = recordedOn(transcript);

  /** Import the transcript; a 409 means the course already has it, which also ends well. */
  const submit = async () => {
    const course = courses.find((item) => item.id === courseId);
    if (!course) return;
    try {
      const lecture = await importTranscript.mutateAsync({
        courseId,
        source: transcriptFile(transcript),
      });
      onComplete?.();
      setFinished({ course, lectureId: lecture.id, existed: false });
    } catch (error) {
      const existing = existingLectureId(error);
      if (existing !== null) {
        onComplete?.();
        setFinished({ course, lectureId: existing, existed: true });
      } else notify.error(error);
    }
  };

  return (
    <Stack gap="lg">
      <ZoomImportProgress done={finished !== null} />
      {finished ? (
        <ZoomImportDone {...finished} title={topic} />
      ) : (
        <section className="kh-arrived">
          <div className="kh-arrived-banner">
            <span className="kh-ok-badge" aria-hidden>
              <IconCheck size={ICON_SIZE.NAV} />
            </span>
            <div>
              <h2 className="kh-arrived-title">{t("zoomImport.arrived")}</h2>
              <Text>{t("zoomImport.arrivedHint")}</Text>
            </div>
          </div>
          <div>
            {topic && (
              <h3 className="kh-arrived-topic">
                <bdi dir={dirOf(topic)}>{topic}</bdi>
              </h3>
            )}
            <ul className="kh-arrived-facts">
              {date && <li>{formatDate(date)}</li>}
              {duration ? (
                <li>{t("zoomImport.length", { clock: formatClock(duration) })}</li>
              ) : null}
              <li>{t("zoomImport.lines", { count: lines.length })}</li>
            </ul>
          </div>
          <CourseSelect courses={courses} value={courseId} onChange={setCourseId} />
          <Button size="md" loading={importTranscript.isPending} onClick={() => void submit()}>
            {t("zoomImport.import")}
          </Button>
        </section>
      )}
    </Stack>
  );
}
