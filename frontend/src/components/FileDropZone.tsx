/**
 * Drop area for files, also usable with the keyboard through its button.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import { IconCloudUpload } from "@tabler/icons-react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { MAX_UPLOAD_BYTES } from "../config/constants";
import { acceptForExtensions, DROPZONE_ERROR_CODE, hasAcceptedExtension } from "../config/forms";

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
  /** Allowed lowercase dot-prefixed file extensions, matching what the backend accepts. */
  extensions: readonly string[];
  onFiles: (files: File[]) => void;
  /** Files refused locally for exceeding MAX_UPLOAD_BYTES. */
  onTooLarge: (names: string[]) => void;
  /** Files refused locally for having an extension not in `extensions`. */
  onUnsupported: (names: string[]) => void;
  /** A tall, centered, fully clickable zone with an icon, for a page whose first step is the drop. */
  large?: boolean;
}

/**
 * Accept dropped or picked files matching the backend's exact extension list and size limit.
 *
 * @param props Texts, allowed extensions, handlers and the optional large look.
 * @returns The drop zone.
 */
export function FileDropZone({
  title,
  hint,
  extensions,
  onFiles,
  onTooLarge,
  onUnsupported,
  large = false,
}: FileDropZoneProps) {
  const { t } = useTranslation();
  const openRef = useRef<() => void>(null);
  const accept = useMemo(() => acceptForExtensions(extensions), [extensions]);
  const acceptAttr = useMemo(() => extensions.join(","), [extensions]);

  /** Split rejected files into unsupported type vs too large so each shows its true reason. */
  const handleReject = (rejections: FileRejection[]) => {
    const unsupported: string[] = [];
    const tooLarge: string[] = [];
    for (const rejection of rejections) {
      const isInvalidType = rejection.errors.some(
        (error) => error.code === DROPZONE_ERROR_CODE.INVALID_TYPE,
      );
      if (isInvalidType) unsupported.push(rejection.file.name);
      else tooLarge.push(rejection.file.name);
    }
    if (unsupported.length > 0) onUnsupported(unsupported);
    if (tooLarge.length > 0) onTooLarge(tooLarge);
  };

  /** Enforce exact extension match on drop, since OS MIME types can be broad (e.g. text/plain). */
  const validateExtension = (file: File) =>
    hasAcceptedExtension(file.name, extensions)
      ? null
      : { code: DROPZONE_ERROR_CODE.INVALID_TYPE, message: DROPZONE_ERROR_CODE.INVALID_TYPE };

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
      onReject={handleReject}
      accept={accept}
      inputProps={{ accept: acceptAttr }}
      validator={validateExtension}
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
