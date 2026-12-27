/**
 * A short clip of the whole Zoom import, from dragging the bookmark to the lecture in a course.
 */
import { useTranslation } from "react-i18next";
import clip from "../assets/zoom-import-guide.gif";
import still from "../assets/zoom-import-guide-still.png";
import { CLIP_SIZE } from "../config/zoomHandoff";

/**
 * Show the clip. A GIF cannot be paused, so people who asked their system for less motion get
 * one still frame of it.
 *
 * @returns The clip.
 */
export function ZoomGuideClip() {
  const { t } = useTranslation();
  return (
    <picture className="kh-guide-clip">
      <source media="(prefers-reduced-motion: reduce)" srcSet={still} />
      <img
        src={clip}
        alt={t("zoomImport.clipAlt")}
        width={CLIP_SIZE.WIDTH}
        height={CLIP_SIZE.HEIGHT}
      />
    </picture>
  );
}
