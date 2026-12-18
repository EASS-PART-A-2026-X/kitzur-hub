/**
 * The two-step setup for importing from Zoom, drawn so it reads at a glance.
 */
import {
  IconArrowDown,
  IconBookmark,
  IconHandFinger,
  IconPlayerPlayFilled,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";
import { BookmarkletLink } from "./BookmarkletLink";

/**
 * One numbered step: number, when it is done, a one-line title, a short note and a small
 * picture of the action.
 *
 * @param props Step number, texts and picture.
 * @returns The step card.
 */
function Step({
  number,
  phase,
  title,
  note,
  children,
}: {
  number: number;
  phase: string;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <li className="kh-step">
      <div className="kh-step-head">
        <span className="kh-step-num" aria-hidden>
          {number}
        </span>
        <div>
          <p className="kh-step-phase">{phase}</p>
          <h2 className="kh-step-title">{title}</h2>
        </div>
      </div>
      <p className="kh-muted">{note}</p>
      <div className="kh-step-picture">{children}</div>
    </li>
  );
}

/**
 * Step 1 drags the real bookmark onto a drawn bookmarks bar; step 2 shows it clicked on Zoom.
 *
 * @returns The ordered steps.
 */
export function ZoomInstallSteps() {
  const { t } = useTranslation();
  const steps = [
    {
      key: "drag",
      phase: t("zoomImport.installPhase"),
      title: t("zoomImport.dragTitle"),
      note: t("zoomImport.dragNote"),
      picture: (
        <>
          <BookmarkletLink />
          <IconArrowDown size={ICON_SIZE.TEXT} className="kh-muted" aria-hidden />
          <div className="kh-mock-bar">
            <IconBookmark size={ICON_SIZE.MENU} aria-hidden />
            <span>{t("zoomImport.bar")}</span>
          </div>
        </>
      ),
    },
    {
      key: "click",
      phase: t("zoomImport.usePhase"),
      title: t("zoomImport.clickTitle"),
      note: t("zoomImport.clickNote"),
      picture: (
        <>
          <div className="kh-mock-bar">
            <span className="kh-mock-bookmark">
              <IconBookmark size={ICON_SIZE.MENU} aria-hidden />
              {t("zoomImport.bookmarklet")}
              <IconHandFinger size={ICON_SIZE.TEXT} aria-hidden />
            </span>
          </div>
          <div className="kh-mock-video">
            <IconPlayerPlayFilled size={ICON_SIZE.TEXT} aria-hidden />
            <span>{t("zoomImport.zoomPage")}</span>
          </div>
        </>
      ),
    },
  ];
  return (
    <ol className="kh-steps">
      {steps.map((step, index) => (
        <Step
          key={step.key}
          number={index + 1}
          phase={step.phase}
          title={step.title}
          note={step.note}
        >
          {step.picture}
        </Step>
      ))}
    </ol>
  );
}
