/**
 * Transcript drop zone with the outcome of every queued import below it.
 */
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/errors";
import type { Lecture } from "../api/types";
import { API_ERROR_KIND, ROUTES, TRANSCRIPT_EXTENSIONS, UPLOAD_STATUS } from "../config/constants";
import type { TranscriptImport, useTranscriptUploads } from "../hooks/useTranscriptUploads";
import type { UploadRow } from "../hooks/useUploadQueue";
import { existingLectureId } from "../lib/existingLecture";
import { FileDropZone } from "./FileDropZone";
import { ImportedLectureForm } from "./ImportedLectureForm";
import { UploadResults } from "./UploadResults";

/**
 * Where an upload row links: the new lecture, or the existing one on a 409.
 *
 * @param row Upload row.
 * @returns A lecture URL in the course the upload was added for, or null.
 */
function lectureLink(row: UploadRow<Lecture, TranscriptImport>): string | null {
  if (!row.item) return null;
  const id =
    row.status === UPLOAD_STATUS.DONE ? (row.result?.id ?? null) : existingLectureId(row.error);
  return id === null ? null : ROUTES.lecture(row.item.courseId, id);
}

interface TranscriptUploadProps {
  /** The queue, owned by the caller so uploads outlive a closed dialog. */
  uploads: ReturnType<typeof useTranscriptUploads>;
  /** Shown between the drop zone and the results. */
  children?: ReactNode;
  /** Called when a result's lecture link is clicked, before it is followed. */
  onLinkClick?: (event: MouseEvent, to: string) => void;
  /** Told when an imported lecture's title or date holds unsaved input. */
  onDirtyChange?: (lectureId: number, dirty: boolean) => void;
}

/**
 * Drop transcript files into the queue and follow each one to its lecture.
 *
 * @param props The upload queue and optional content under the drop zone.
 * @returns The drop zone and results.
 */
export function TranscriptUpload({
  uploads,
  children,
  onLinkClick,
  onDirtyChange,
}: TranscriptUploadProps) {
  const { t } = useTranslation();
  return (
    <>
      <FileDropZone
        title={t("lectures.dropTitle")}
        hint={t("lectures.dropHint", { formats: TRANSCRIPT_EXTENSIONS.join(" ") })}
        extensions={TRANSCRIPT_EXTENSIONS}
        onFiles={(files) => void uploads.add(files)}
        onTooLarge={(names) => uploads.reject(names, new ApiError(API_ERROR_KIND.TOO_LARGE, null))}
        onUnsupported={(names) =>
          uploads.reject(names, new ApiError(API_ERROR_KIND.UNSUPPORTED, null))
        }
      />
      {children}
      <UploadResults
        rows={uploads.rows}
        linkFor={lectureLink}
        onLinkClick={onLinkClick}
        describeSuccess={(lecture) =>
          t("lectures.imported", { count: lecture.segment_count, title: lecture.title })
        }
        renderDetails={(row, lecture) => (
          <ImportedLectureForm
            lecture={lecture}
            onSaved={(saved) => uploads.replaceResult(row.key, saved)}
            onDirtyChange={onDirtyChange}
          />
        )}
        onRetry={(key) => void uploads.retry(key)}
        onRetryFailed={() => void uploads.retryFailed()}
        onClear={uploads.clearFinished}
      />
    </>
  );
}
