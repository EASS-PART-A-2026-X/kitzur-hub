/**
 * The summary lane's last step, after the chunk vessels: one call that writes the overview, the
 * glossary and the self-check from all the chunks.
 */
import { IconArrowRight, IconCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, LOADER_STATUS, type LoaderStatus } from "../../../config/constants";
import { synthesisAriaLabel } from "../../../lib/lectureLoaderText";

/**
 * Arrow and tile of the synthesis step. The arrow points right in Hebrew too, because the chunks
 * before it run left to right in lecture order.
 *
 * @param props The synthesis step's status.
 * @returns The arrow and the tile, kept together when the vessels wrap.
 */
export function SummarySynthesisTile({ status }: { status: LoaderStatus }) {
  const { t } = useTranslation();
  return (
    <div className="kh-synthesis-step">
      <IconArrowRight size={ICON_SIZE.NAV} className="kh-synthesis-arrow" aria-hidden />
      <div
        className="kh-vessel kh-synthesis"
        role="img"
        data-status={status}
        aria-label={synthesisAriaLabel(status, t)}
      >
        {status === LOADER_STATUS.DONE && (
          <span className="kh-vessel-check" aria-hidden>
            <IconCheck size={ICON_SIZE.MENU} />
          </span>
        )}
        <span className="kh-synthesis-label">{t("lectureAnalysis.loader.summary.synthesis")}</span>
        {status === LOADER_STATUS.ACTIVE && <span className="kh-ll-bar" dir="rtl" aria-hidden />}
      </div>
    </div>
  );
}
