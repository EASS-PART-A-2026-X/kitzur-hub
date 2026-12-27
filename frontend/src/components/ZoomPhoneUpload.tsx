/**
 * Phone and touch fallback on the Zoom import page: a short note that the bookmarklet needs a
 * computer, followed by the transcript file upload.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ZoomFileUpload } from "./ZoomFileUpload";

/**
 * Render the note and the upload for phones and touch devices.
 *
 * @returns The phone upload view.
 */
export function ZoomPhoneUpload() {
  const { t } = useTranslation();
  return (
    <Stack gap="lg" className="kh-zoom-phone">
      <Text className="kh-zoom-intro">{t("zoomImport.phoneNotice")}</Text>
      <ZoomFileUpload />
    </Stack>
  );
}
