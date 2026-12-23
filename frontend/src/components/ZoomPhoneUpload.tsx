/**
 * Phone and touch fallback on the Zoom import page: a short note that the bookmarklet needs a
 * computer, followed by the existing transcript file upload path into a chosen course.
 */
import { Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ApiError } from "../api/errors";
import type { Course, Lecture } from "../api/types";
import {
  API_ERROR_KIND,
  ROUTES,
  SKELETON_ROWS,
  TRANSCRIPT_EXTENSIONS,
  UPLOAD_STATUS,
} from "../config/constants";
import { useCourses } from "../hooks/useCourses";
import { useImportLecture } from "../hooks/useLectures";
import { useLastCourse } from "../hooks/useLocalMemory";
import { fileName, type UploadRow, useUploadQueue } from "../hooks/useUploadQueue";
import { isRecord } from "../lib/guards";
import { FileDropZone } from "./FileDropZone";
import { QueryState } from "./QueryState";
import { UploadResults } from "./UploadResults";

/**
 * Load courses and render the transcript file upload controls for phones and touch devices.
 *
 * @returns The phone upload view.
 */
export function ZoomPhoneUpload() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const courses = useCourses();

  return (
    <Stack gap="lg" className="kh-zoom-phone">
      <Text className="kh-zoom-intro">{t("zoomImport.phoneNotice")}</Text>
      <QueryState
        query={courses}
        skeletonRows={SKELETON_ROWS.SHORT}
        empty={t("zoomImport.noCourses")}
        emptyAction={{ label: t("zoomImport.createCourse"), onClick: () => navigate(ROUTES.home) }}
      >
        {(items) => <PhoneCourseUpload courses={items} />}
      </QueryState>
    </Stack>
  );
}

/**
 * Course picker plus the shared transcript file drop zone and upload results.
 *
 * @param props Non-empty course list.
 * @returns The upload form.
 */
function PhoneCourseUpload({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  const { lastCourseId } = useLastCourse();
  const initial = courses.find((course) => course.id === lastCourseId) ?? courses[0];
  const [courseId, setCourseId] = useState(initial.id);
  const importFile = useImportLecture(courseId).mutateAsync;
  const queue = useUploadQueue((file: File) => importFile(file), fileName);

  /**
   * Link a finished upload to the new lecture, or to the existing lecture on a 409 conflict.
   *
   * @param row Upload row.
   * @returns A lecture URL or null.
   */
  const lectureLink = (row: UploadRow<Lecture>): string | null => {
    if (row.status === UPLOAD_STATUS.DONE && row.result) {
      return ROUTES.lecture(row.result.course_id, row.result.id);
    }
    if (row.error instanceof ApiError && row.error.kind === API_ERROR_KIND.CONFLICT) {
      const existing = isRecord(row.error.detail) ? row.error.detail.lecture_id : null;
      if (typeof existing === "number") return ROUTES.lecture(courseId, existing);
    }
    return null;
  };

  return (
    <Stack gap="md">
      <Select
        label={t("zoomImport.course")}
        data={courses.map((course) => ({ value: String(course.id), label: course.name }))}
        value={String(courseId)}
        onChange={(value) => {
          const picked = courses.find((course) => String(course.id) === value);
          if (picked) setCourseId(picked.id);
        }}
        allowDeselect={false}
      />
      <FileDropZone
        title={t("lectures.dropTitle")}
        hint={t("lectures.dropHint", { formats: TRANSCRIPT_EXTENSIONS.join(" ") })}
        extensions={TRANSCRIPT_EXTENSIONS}
        onFiles={(files) => void queue.add(files)}
        onTooLarge={(names) => queue.reject(names, new ApiError(API_ERROR_KIND.TOO_LARGE, null))}
        onUnsupported={(names) =>
          queue.reject(names, new ApiError(API_ERROR_KIND.UNSUPPORTED, null))
        }
      />
      <UploadResults
        rows={queue.rows}
        linkFor={lectureLink}
        describeSuccess={(lecture) =>
          t("lectures.imported", { count: lecture.segment_count, title: lecture.title })
        }
        onRetry={(key) => void queue.retry(key)}
        onRetryFailed={() => void queue.retryFailed()}
        onClear={queue.clearFinished}
      />
    </Stack>
  );
}
