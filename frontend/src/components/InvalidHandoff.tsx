/**
 * Zoom import page when its link holds no readable transcript: the error and two ways on.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconListNumbers, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";
import { TOUCH_OR_PHONE_QUERY } from "../config/touch";
import { HANDOFF_HELP, type HandoffHelp } from "../config/zoomHandoff";
import { ZoomFileUpload } from "./ZoomFileUpload";
import { ZoomInstallSteps } from "./ZoomInstallSteps";
import { ZoomPhoneUpload } from "./ZoomPhoneUpload";

/**
 * Say what went wrong and open the file upload or the setup steps in place. The steps need a
 * computer, so touch and phone screens get the upload straight away.
 *
 * @returns The error and the ways on.
 */
export function InvalidHandoff() {
  const { t } = useTranslation();
  const [help, setHelp] = useState<HandoffHelp | null>(null);
  const touchOrPhone = useMediaQuery(TOUCH_OR_PHONE_QUERY);
  const error = (
    <Text className="kh-error" role="alert">
      {t("zoomImport.invalid")}
    </Text>
  );
  if (touchOrPhone) {
    return (
      <Stack gap="lg">
        {error}
        <ZoomPhoneUpload />
      </Stack>
    );
  }
  return (
    <Stack gap="lg">
      {error}
      <Group gap="sm">
        <Button
          leftSection={<IconUpload size={ICON_SIZE.TEXT} aria-hidden />}
          aria-expanded={help === HANDOFF_HELP.UPLOAD}
          onClick={() => setHelp(HANDOFF_HELP.UPLOAD)}
        >
          {t("zoomImport.uploadFile")}
        </Button>
        <Button
          variant="default"
          leftSection={<IconListNumbers size={ICON_SIZE.TEXT} aria-hidden />}
          aria-expanded={help === HANDOFF_HELP.STEPS}
          onClick={() => setHelp(HANDOFF_HELP.STEPS)}
        >
          {t("zoomImport.showSteps")}
        </Button>
      </Group>
      {help === HANDOFF_HELP.UPLOAD && (
        <div className="kh-zoom-phone">
          <ZoomFileUpload />
        </div>
      )}
      {help === HANDOFF_HELP.STEPS && <ZoomInstallSteps />}
    </Stack>
  );
}
