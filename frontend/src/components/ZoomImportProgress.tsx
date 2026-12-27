/**
 * Where a lecture sent from Zoom stands on its way into a course.
 */
import { VisuallyHidden } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";

/**
 * Three steps: sent from Zoom, choosing a course, in the course. The first is always complete,
 * because the page shows this only once a transcript arrived.
 *
 * @param props Whether the lecture is already in the course.
 * @returns The ordered steps.
 */
export function ZoomImportProgress({ done }: { done: boolean }) {
  const { t } = useTranslation();
  const steps = [
    { label: t("zoomImport.stepSent"), complete: true },
    { label: t("zoomImport.stepCourse"), complete: done },
    { label: t("zoomImport.stepDone"), complete: done },
  ];
  const current = steps.findIndex((step) => !step.complete);
  return (
    <ol className="kh-import-progress" aria-label={t("zoomImport.progress")}>
      {steps.map((step, index) => (
        <li
          key={step.label}
          data-complete={step.complete || undefined}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="kh-import-dot" aria-hidden>
            {step.complete ? <IconCheck size={ICON_SIZE.MENU} /> : index + 1}
          </span>
          <span>{step.label}</span>
          {step.complete && <VisuallyHidden>{t("zoomImport.stepComplete")}</VisuallyHidden>}
        </li>
      ))}
    </ol>
  );
}
