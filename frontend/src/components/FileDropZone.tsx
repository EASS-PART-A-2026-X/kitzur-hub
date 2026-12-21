/**
 * Drop area for files, also usable with the keyboard through its button.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import { IconCloudUpload } from "@tabler/icons-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { MAX_UPLOAD_BYTES } from "../config/constants";

/** Tall enough for the hint and the button on one phone-width row. */
const DROP_ZONE_MIN_HEIGHT = 88;
/** The large zone's icon: big enough to read as the page's main action. */
const LARGE_ICON_SIZE = 48;
/** Thin strokes keep the big icon as light as the page's text. */
const LARGE_ICON_STROKE = 1.5;

interface FileDropZoneProps {
  /** Main line, e.g. "Drop transcripts here". */
  title: string;
  /** Second line, e.g. the supported formats. */
  hint: string;
  onFiles: (files: File[]) => void;
  /** Files refused before upload (only size is checked locally). */
  onTooLarge: (names: string[]) => void;
  /** A tall, centered, fully clickable zone with an icon, for a page whose first step is the drop. */
  large?: boolean;
}

/**
 * Accept dropped or picked files. File types are not filtered here: the
 * server decides, and its 415 message is shown in the results.
 *
 * @param props Texts, handlers and the optional large look.
 * @returns The drop zone.
 */
export function FileDropZone({
  title,
  hint,
  onFiles,
  onTooLarge,
  large = false,
}: FileDropZoneProps) {
  const { t } = useTranslation();
  const openRef = useRef<() => void>(null);
  const choose = (
    <Button
      variant={large ? "filled" : "default"}
      className="kh-catch-pointer"
      onClick={(event) => {
        // The large zone opens the dialog on its own click; one open per press is enough.
        event.stopPropagation();
        openRef.current?.();
      }}
    >
      {t("upload.choose")}
    </Button>
  );
  return (
    <Dropzone
      openRef={openRef}
      onDrop={onFiles}
      onReject={(rejections: FileRejection[]) => onTooLarge(rejections.map((r) => r.file.name))}
      maxSize={MAX_UPLOAD_BYTES}
      multiple
      activateOnClick={large}
      className={large ? "kh-dropzone kh-dropzone-large" : "kh-dropzone"}
    >
      {large ? (
        <Stack align="center" gap="sm" className="kh-pass-through">
          <IconCloudUpload
            size={LARGE_ICON_SIZE}
            stroke={LARGE_ICON_STROKE}
            className="kh-dropzone-icon"
            aria-hidden
          />
          <Text fw={600} className="kh-dropzone-title">
            {title}
          </Text>
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
          {choose}
        </Stack>
      ) : (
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
          {choose}
        </Group>
      )}
    </Dropzone>
  );
}
