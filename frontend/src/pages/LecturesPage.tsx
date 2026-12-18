/**
 * Lectures page: every lecture of the course as a card, plus the ways to add one.
 */
import { Button, Group } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconBrandZoom, IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { AddLectureModal } from "../components/AddLectureModal";
import { LectureCard } from "../components/LectureCard";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useLectures } from "../hooks/useLectures";

/**
 * List the course's lectures through the shared four states.
 *
 * @returns The page content.
 */
export function LecturesPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const lectures = useLectures(course.id);
  const [adding, add] = useDisclosure(false);

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.lectures")}</PageTitle>
      <Group gap="sm">
        <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} />} onClick={add.open}>
          {t("nav.addLecture")}
        </Button>
        <Button
          component={Link}
          to={ROUTES.zoomImport}
          variant="default"
          leftSection={<IconBrandZoom size={ICON_SIZE.TEXT} />}
        >
          {t("nav.importZoom")}
        </Button>
      </Group>

      <QueryState
        query={lectures}
        skeletonRows={SKELETON_ROWS.LIST}
        empty={t("lectures.empty")}
        emptyAction={{ label: t("nav.addLecture"), onClick: add.open }}
      >
        {(items) => (
          <ol className="kh-lecture-grid" aria-label={t("lectures.listLabel")}>
            {items.map((lecture, index) => (
              <li key={lecture.id}>
                <LectureCard lecture={lecture} number={index + 1} />
              </li>
            ))}
          </ol>
        )}
      </QueryState>

      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
    </div>
  );
}
