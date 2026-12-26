/**
 * "Add lecture" dialog: YouTube link, transcript drop zone and per-item upload results.
 */
import { Anchor, Modal, Stack } from "@mantine/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ROUTES } from "../config/constants";
import { useTranscriptUploads } from "../hooks/useTranscriptUploads";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { DiscardChangesDialog } from "./DiscardChangesDialog";
import { LectureLinkForm } from "./LectureLinkForm";
import { TranscriptUpload } from "./TranscriptUpload";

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
  const uploads = useTranscriptUploads(courseId);

  useEffect(() => {
    if (!opened) setLinkDirty(false);
  }, [opened]);

  const unsaved = useUnsavedChanges(linkDirty, onClose, opened);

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
          <TranscriptUpload uploads={uploads}>
            <Anchor component={Link} to={ROUTES.zoomImport} onClick={unsaved.closeClean} size="sm">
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
