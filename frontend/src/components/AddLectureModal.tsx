/**
 * "Add lecture" dialog: YouTube link, transcript drop zone and per-item upload results.
 */
import { Anchor, Modal, Stack } from "@mantine/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ApiError } from "../api/errors";
import type { Lecture } from "../api/types";
import { API_ERROR_KIND, ROUTES, TRANSCRIPT_EXTENSIONS, UPLOAD_STATUS } from "../config/constants";
import { useImportLecture, useImportLectureLink } from "../hooks/useLectures";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { fileName, type UploadRow, useUploadQueue } from "../hooks/useUploadQueue";
import { isRecord } from "../lib/guards";
import { DiscardChangesDialog } from "./DiscardChangesDialog";
import { FileDropZone } from "./FileDropZone";
import { LectureLinkForm } from "./LectureLinkForm";
import { UploadResults } from "./UploadResults";

/** What a lecture is imported from: a transcript file or a video link. */
type LectureSource = File | string;

/**
 * Row name for a lecture source.
 *
 * @param source File or link.
 * @returns The file name or the link itself.
 */
function sourceName(source: LectureSource): string {
  return typeof source === "string" ? source : fileName(source);
}

interface AddLectureModalProps {
  courseId: number;
  opened: boolean;
  onClose: () => void;
}

/**
 * Import transcripts or video links into a course. Uploads keep running if the dialog is closed.
 *
 * @param props Course and open state.
 * @returns The dialog.
 */
export function AddLectureModal({ courseId, opened, onClose }: AddLectureModalProps) {
  const { t } = useTranslation();
  const [linkDirty, setLinkDirty] = useState(false);
  const importFile = useImportLecture(courseId).mutateAsync;
  const importLink = useImportLectureLink(courseId).mutateAsync;
  const queue = useUploadQueue(
    (source: LectureSource) =>
      typeof source === "string" ? importLink(source) : importFile(source),
    sourceName,
  );

  useEffect(() => {
    if (!opened) setLinkDirty(false);
  }, [opened]);

  const unsaved = useUnsavedChanges(linkDirty, onClose, opened);

  /**
   * Where an upload row should link: the new lecture, or the existing one on a 409.
   *
   * @param row Upload row.
   * @returns A lecture URL or null.
   */
  const lectureLink = (row: UploadRow<Lecture>): string | null => {
    if (row.status === UPLOAD_STATUS.DONE && row.result)
      return ROUTES.lecture(courseId, row.result.id);
    if (row.error instanceof ApiError && row.error.kind === API_ERROR_KIND.CONFLICT) {
      const existing = isRecord(row.error.detail) ? row.error.detail.lecture_id : null;
      if (typeof existing === "number") return ROUTES.lecture(courseId, existing);
    }
    return null;
  };

  return (
    <>
      <Modal
        opened={opened}
        onClose={unsaved.requestClose}
        closeOnEscape={!unsaved.confirmOpen}
        closeOnClickOutside={!unsaved.confirmOpen}
        title={t("nav.addLecture")}
        size="lg"
      >
        <Stack>
          <LectureLinkForm onSubmit={(url) => void queue.add([url])} onDirtyChange={setLinkDirty} />
          <FileDropZone
            title={t("lectures.dropTitle")}
            hint={t("lectures.dropHint", { formats: TRANSCRIPT_EXTENSIONS.join(" ") })}
            extensions={TRANSCRIPT_EXTENSIONS}
            onFiles={(files) => void queue.add(files)}
            onTooLarge={(names) =>
              queue.reject(names, new ApiError(API_ERROR_KIND.TOO_LARGE, null))
            }
            onUnsupported={(names) =>
              queue.reject(names, new ApiError(API_ERROR_KIND.UNSUPPORTED, null))
            }
          />
          <Anchor component={Link} to={ROUTES.zoomImport} onClick={unsaved.closeClean} size="sm">
            {t("lectures.fromZoom")}
          </Anchor>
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
      </Modal>
      <DiscardChangesDialog
        opened={unsaved.confirmOpen}
        onKeepEditing={unsaved.cancelDiscard}
        onDiscard={unsaved.confirmDiscard}
      />
    </>
  );
}
