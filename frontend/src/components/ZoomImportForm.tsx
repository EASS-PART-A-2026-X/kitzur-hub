/**
 * Choose a course for a transcript handed off from Zoom, then import it.
 */
import { Button, Group, Select, Text, Title } from "@mantine/core";
import { IconCircleCheck } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ApiError } from "../api/errors";
import type { Course } from "../api/types";
import { API_ERROR_KIND, ICON_SIZE, ROUTES } from "../config/constants";
import { useImportLecture } from "../hooks/useLectures";
import { useLastCourse } from "../hooks/useLocalMemory";
import { useNotify } from "../hooks/useNotify";
import { isRecord } from "../lib/guards";
import { dirOf } from "../lib/text";
import { transcriptFile, type ZoomTranscript } from "../lib/zoomHandoff";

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
  const { lastCourseId } = useLastCourse();
  const initial = courses.find((course) => course.id === lastCourseId) ?? courses[0];
  const [courseId, setCourseId] = useState(initial.id);
  const importLecture = useImportLecture(courseId);
  const topic = transcript.result.meet.topic ?? "";

  /** Import the transcript, then open the new lecture, or the existing one on a 409. */
  const submit = async () => {
    try {
      const lecture = await importLecture.mutateAsync(transcriptFile(transcript));
      notify.success(t("zoomImport.imported", { title: lecture.title }));
      navigate(ROUTES.lecture(courseId, lecture.id));
    } catch (error) {
      const existing =
        error instanceof ApiError &&
        error.kind === API_ERROR_KIND.CONFLICT &&
        isRecord(error.detail)
          ? error.detail.lecture_id
          : null;
      if (typeof existing === "number") {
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
      <Select
        label={t("zoomImport.course")}
        data={courses.map((course) => ({ value: String(course.id), label: course.name }))}
        value={String(courseId)}
        onChange={(value) => {
          const picked = courses.find((course) => String(course.id) === value);
          if (picked) setCourseId(picked.id);
        }}
        allowDeselect={false}
        className="kh-arrived-field"
      />
      <Button size="md" loading={importLecture.isPending} onClick={() => void submit()}>
        {t("zoomImport.import")}
      </Button>
    </section>
  );
}
