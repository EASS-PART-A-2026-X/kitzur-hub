/**
 * Choose a course for a transcript handed off from Zoom, then import it.
 */
import { Button, Group, Text, Title } from "@mantine/core";
import { IconCircleCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { useCourseChoice } from "../hooks/useCourseChoice";
import { useNotify } from "../hooks/useNotify";
import { useImportTranscript } from "../hooks/useTranscriptUploads";
import { existingLectureId } from "../lib/existingLecture";
import { dirOf } from "../lib/text";
import { transcriptFile, type ZoomTranscript } from "../lib/zoomHandoff";
import { CourseSelect } from "./CourseSelect";

interface ZoomImportFormProps {
  transcript: ZoomTranscript;
  /** The courses to choose from; never empty. */
  courses: Course[];
}

/**
 * Show what arrived, let the user pick a course, and import on their click.
 *
 * @param props The decoded transcript and the course list.
 * @returns The form.
 */
export function ZoomImportForm({ transcript, courses }: ZoomImportFormProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const notify = useNotify();
  const [courseId, setCourseId] = useCourseChoice(courses);
  const importTranscript = useImportTranscript();
  const topic = transcript.result.meet.topic ?? "";

  /** Import the transcript, then open the new lecture, or the existing one on a 409. */
  const submit = async () => {
    try {
      const lecture = await importTranscript.mutateAsync({
        courseId,
        source: transcriptFile(transcript),
      });
      notify.success(t("zoomImport.imported", { title: lecture.title }));
      navigate(ROUTES.lecture(courseId, lecture.id));
    } catch (error) {
      const existing = existingLectureId(error);
      if (existing !== null) {
        notify.success(t("zoomImport.exists"));
        navigate(ROUTES.lecture(courseId, existing));
      } else notify.error(error);
    }
  };

  return (
    <section className="kh-arrived">
      <Group gap="xs">
        <IconCircleCheck size={ICON_SIZE.TEXT} aria-hidden />
        <Text fw={600}>{t("zoomImport.arrived")}</Text>
      </Group>
      {topic && (
        <Title order={2} dir={dirOf(topic)}>
          {topic}
        </Title>
      )}
      <Text c="dimmed">
        {t("zoomImport.lines", { count: transcript.result.transcriptList.length })}
      </Text>
      <CourseSelect
        courses={courses}
        value={courseId}
        onChange={setCourseId}
        className="kh-arrived-field"
      />
      <Button size="md" loading={importTranscript.isPending} onClick={() => void submit()}>
        {t("zoomImport.import")}
      </Button>
    </section>
  );
}
