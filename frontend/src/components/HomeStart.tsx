/**
 * The empty Control Center: what KitzurHub gives a student, and the three steps to get it.
 */
import { Button } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";

/**
 * Render the start screen of a student without courses.
 *
 * @param props The "new course" action.
 * @returns The start screen.
 */
export function HomeStart({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation();
  const steps = [
    { title: t("home.start.courseTitle"), text: t("home.start.courseText") },
    { title: t("home.start.lectureTitle"), text: t("home.start.lectureText") },
    { title: t("home.start.studyTitle"), text: t("home.start.studyText") },
  ];
  return (
    <div className="kh-home-start">
      <p className="kh-home-start-lead">{t("home.start.lead")}</p>
      <ol className="kh-home-start-steps" aria-label={t("home.start.stepsLabel")}>
        {steps.map(({ title, text }, index) => (
          <li key={title} className="kh-home-start-step">
            <span className="kh-num kh-home-start-num" aria-hidden>
              {index + 1}
            </span>
            <span className="kh-home-start-title">{title}</span>
            <span className="kh-muted kh-small">{text}</span>
          </li>
        ))}
      </ol>
      <Button leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />} onClick={onNew}>
        {t("courses.new")}
      </Button>
    </div>
  );
}
