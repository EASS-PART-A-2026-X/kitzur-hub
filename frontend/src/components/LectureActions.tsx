/**
 * The two ways to bring lectures into a course, looking the same wherever they appear.
 */
import { Button, Group } from "@mantine/core";
import { IconBrandZoom, IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ICON_SIZE } from "../config/constants";
import { COURSE_ZOOM_IMPORT } from "../config/zoomHandoff";

interface LectureActionsProps {
  /** The course the lectures go into. */
  courseId: number;
  /** Open the "add lecture" dialog. */
  onAdd: () => void;
}

/**
 * Render "add lecture" and "import from Zoom".
 *
 * Developer note: both are outlined, because the Desk already has its one accent-filled button
 * (the next step) and an action must not change its look between screens.
 *
 * @param props The course and how to open the "add lecture" dialog.
 * @returns The buttons.
 */
export function LectureActions({ courseId, onAdd }: LectureActionsProps) {
  const { t } = useTranslation();
  return (
    <Group gap="sm">
      <Button
        variant="default"
        leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />}
        onClick={onAdd}
      >
        {t("nav.addLecture")}
      </Button>
      <Button
        component={Link}
        to={COURSE_ZOOM_IMPORT.path(courseId)}
        variant="default"
        leftSection={<IconBrandZoom size={ICON_SIZE.TEXT} aria-hidden />}
      >
        {t("nav.importZoom")}
      </Button>
    </Group>
  );
}
