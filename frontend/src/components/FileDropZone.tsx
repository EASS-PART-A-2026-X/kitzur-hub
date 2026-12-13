/**
 * Drop area for files, also usable with the keyboard through its button.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { MAX_UPLOAD_BYTES } from "../config/constants";

/** Tall enough for the hint and the button on one phone-width row. */
const DROP_ZONE_MIN_HEIGHT = 88;

interface FileDropZoneProps {
  /** Main line, e.g. "Drop transcripts here". */
  title: string;
  /** Second line, e.g. the supported formats. */
  hint: string;
  onFiles: (files: File[]) => void;
  /** Files refused before upload (only size is checked locally). */
  onTooLarge: (names: string[]) => void;
}

/**
 * Accept dropped or picked files. File types are not filtered here: the
 * server decides, and its 415 message is shown in the results.
 *
 * @param props Texts and handlers.
 * @returns The drop zone.
 */
export function FileDropZone({ title, hint, onFiles, onTooLarge }: FileDropZoneProps) {
  const { t } = useTranslation();
  const openRef = useRef<() => void>(null);
  return (
    <Dropzone
      openRef={openRef}
      onDrop={onFiles}
      onReject={(rejections: FileRejection[]) => onTooLarge(rejections.map((r) => r.file.name))}
      maxSize={MAX_UPLOAD_BYTES}
      multiple
      activateOnClick={false}
      className="kh-dropzone"
    >
      <Group
        justify="space-between"
        gap="lg"
        mih={DROP_ZONE_MIN_HEIGHT}
        className="kh-pass-through"
      >
        <Stack gap={4}>
          <Text fw={500}>{title}</Text>
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
        </Stack>
        <Button variant="default" className="kh-catch-pointer" onClick={() => openRef.current?.()}>
          {t("upload.choose")}
        </Button>
      </Group>
    </Dropzone>
  );
}
