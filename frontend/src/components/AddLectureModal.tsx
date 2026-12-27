/**
 * "Add lecture" dialog: YouTube link, transcript drop zone and per-item upload results.
 */
import { Anchor, Modal, Stack } from "@mantine/core";
import { type MouseEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { COURSE_ZOOM_IMPORT } from "../config/zoomHandoff";
import { useTranscriptUploads } from "../hooks/useTranscriptUploads";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { DiscardChangesDialog } from "./DiscardChangesDialog";
import { LectureLinkForm } from "./LectureLinkForm";
import { TranscriptUpload } from "./TranscriptUpload";

/**
 * Whether a click opens its link in another tab or window, which leaves this page as it is.
 *
 * @param event The click on a link.
 * @returns True for a click with a modifier key.
 */
function opensElsewhere(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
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
  const navigate = useNavigate();
  const [linkDirty, setLinkDirty] = useState(false);
  /** Imported lectures whose title or date was changed and not saved. */
  const [editedIds, setEditedIds] = useState<readonly number[]>([]);
  const uploads = useTranscriptUploads(courseId);

  /** Note whether an imported lecture's row holds unsaved input. */
  const markEdited = useCallback((lectureId: number, dirty: boolean) => {
    setEditedIds((ids) => {
      if (ids.includes(lectureId) === dirty) return ids;
      return dirty ? [...ids, lectureId] : ids.filter((id) => id !== lectureId);
    });
  }, []);

  useEffect(() => {
    if (!opened) setLinkDirty(false);
  }, [opened]);

  const unsaved = useUnsavedChanges(linkDirty || editedIds.length > 0, onClose, opened);

  /** Close the dialog and follow a link inside it, asking first when a typed link would be lost. */
  const followLink = (event: MouseEvent, to: string) => {
    if (opensElsewhere(event)) return;
    event.preventDefault();
    unsaved.requestLeave(() => navigate(to));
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
          <LectureLinkForm
            onSubmit={(url) => void uploads.add([url])}
            onDirtyChange={setLinkDirty}
          />
          <TranscriptUpload uploads={uploads} onLinkClick={followLink} onDirtyChange={markEdited}>
            <Anchor
              component={Link}
              to={COURSE_ZOOM_IMPORT.path(courseId)}
              onClick={(event) => followLink(event, COURSE_ZOOM_IMPORT.path(courseId))}
              size="sm"
            >
              {t("lectures.fromZoom")}
            </Anchor>
          </TranscriptUpload>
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
