/**
 * The two-step setup for importing from Zoom, beside a clip that shows both steps.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BookmarkletLink } from "./BookmarkletLink";
import { ZoomGuideClip } from "./ZoomGuideClip";

interface StepProps {
  number: number;
  /** When the step is done: once, or for every lecture. */
  phase: string;
  title: string;
  note: string;
  /** What the user acts on in this step, if it is on this page. */
  children?: ReactNode;
}

/**
 * One numbered step: when it is done, a one-line title, its action and a short note.
 *
 * @param props Step number, texts and action.
 * @returns The step.
 */
function Step({ number, phase, title, note, children }: StepProps) {
  return (
    <li className="kh-step">
      <span className="kh-step-num" aria-hidden>
        {number}
      </span>
      <div className="kh-step-body">
        <p className="kh-step-phase">{phase}</p>
        <h2 className="kh-step-title">{title}</h2>
        {children}
        <p className="kh-muted">{note}</p>
      </div>
    </li>
  );
}

/**
 * Step 1 holds the real bookmark to drag; the clip stays in view next to both steps.
 *
 * @returns The steps and the clip.
 */
export function ZoomInstallSteps() {
  const { t } = useTranslation();
  return (
    <div className="kh-zoom-guide">
      <ol className="kh-steps">
        <Step
          number={1}
          phase={t("zoomImport.installPhase")}
          title={t("zoomImport.dragTitle")}
          note={t("zoomImport.dragNote")}
        >
          <BookmarkletLink />
        </Step>
        <Step
          number={2}
          phase={t("zoomImport.usePhase")}
          title={t("zoomImport.clickTitle")}
          note={t("zoomImport.clickNote")}
        />
      </ol>
      <ZoomGuideClip />
    </div>
  );
}
