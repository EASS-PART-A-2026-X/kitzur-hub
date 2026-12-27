/**
 * Why a course cannot create practice yet, with the way to fix it.
 */
import { Button, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../config/constants";
import { AddLectureModal } from "../AddLectureModal";

/**
 * Say that practice is written from a lecture's transcript and open the "add lecture" dialog.
 *
 * @param props The course to add to.
 * @returns The reason and its button.
 */
export function PracticeNeedsLecture({ courseId }: { courseId: number }) {
  const { t } = useTranslation();
  const [adding, add] = useDisclosure(false);
  return (
    <Stack gap="sm" align="flex-start">
      <Text>{t("practice.builder.noTranscripts")}</Text>
      <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />} onClick={add.open}>
        {t("nav.addLecture")}
      </Button>
      <AddLectureModal courseId={courseId} opened={adding} onClose={add.close} />
    </Stack>
  );
}
