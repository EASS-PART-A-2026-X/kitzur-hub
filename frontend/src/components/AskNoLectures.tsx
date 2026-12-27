/**
 * The Ask page's note in a course with no lectures: why no lecture answer is possible yet, and the
 * way to add the first one.
 */
import { Button, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { AddLectureModal } from "./AddLectureModal";

/**
 * The reason with an "add lecture" action; the composer below keeps working, since a question with
 * nothing to search still gets a general AI answer.
 *
 * @param props The course to add the lecture to.
 * @returns The note and its dialog.
 */
export function AskNoLectures({ courseId }: { courseId: number }) {
  const { t } = useTranslation();
  const [adding, add] = useDisclosure(false);
  return (
    <section className="kh-ask-note">
      <Text>{t("ask.noLectures")}</Text>
      <Button onClick={add.open}>{t("nav.addLecture")}</Button>
      <AddLectureModal courseId={courseId} opened={adding} onClose={add.close} />
    </section>
  );
}
