/**
 * Two Night Studio mode cards for the Practice hub: open existing practice or create new cards.
 */
import { IconArrowLeft, IconCards, IconSparkles } from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../config/constants";

interface PracticeModeCardsProps {
  /** Number of existing questions in the course. */
  questionCount: number;
  /** Number of lectures that have a transcript to generate questions from. */
  usableLectureCount: number;
  /** Whether the inline creation form is currently open below the cards. */
  builderOpen: boolean;
  onPracticeExisting: () => void;
  onToggleBuilder: () => void;
}

/**
 * Render the existing-practice and create-new mode cards matching the Desk tool tile language.
 *
 * Developer note: each card uses `aria-labelledby` and `aria-describedby` so its accessible name
 * stays concise ("תרגול שאלות קיימות" / "יצירת תרגול חדש") instead of concatenating every meta line.
 *
 * @param props Live counts, builder open state and click handlers.
 * @returns The mode cards grid, or null when neither path is available.
 */
export function PracticeModeCards({
  questionCount,
  usableLectureCount,
  builderOpen,
  onPracticeExisting,
  onToggleBuilder,
}: PracticeModeCardsProps) {
  const { t } = useTranslation();
  const existingTitleId = useId();
  const existingDescId = useId();
  const createTitleId = useId();
  const createDescId = useId();
  const canPractice = questionCount > 0;
  const canCreate = usableLectureCount > 0;

  if (!canPractice && !canCreate) return null;

  return (
    <div className="kh-practice-modes kh-stagger-grid">
      {canPractice && (
        <button
          type="button"
          className="kh-practice-mode kh-practice-mode-primary"
          aria-labelledby={existingTitleId}
          aria-describedby={existingDescId}
          onClick={onPracticeExisting}
        >
          <span className="kh-practice-mode-body">
            <span className="kh-practice-mode-head">
              <span className="kh-practice-mode-icon" aria-hidden>
                <IconCards size={ICON_SIZE.NAV} />
              </span>
              <span id={existingTitleId} className="kh-practice-mode-title">
                {t("practice.builder.practiceExisting")}
              </span>
            </span>
            <span id={existingDescId} className="kh-practice-mode-desc">
              {t("practice.hub.existingDesc")}
            </span>
          </span>
          <span className="kh-practice-mode-foot">
            <span className="kh-figures">
              {t("practice.hub.existingMeta", { count: questionCount })}
            </span>
            <span className="kh-practice-mode-cta">
              <span>{t("practice.hub.existingAction")}</span>
              <IconArrowLeft size={ICON_SIZE.TEXT} aria-hidden />
            </span>
          </span>
        </button>
      )}

      {canCreate && (
        <button
          type="button"
          className={canPractice ? "kh-practice-mode" : "kh-practice-mode kh-practice-mode-primary"}
          aria-labelledby={createTitleId}
          aria-describedby={createDescId}
          aria-expanded={builderOpen}
          onClick={onToggleBuilder}
        >
          <span className="kh-practice-mode-body">
            <span className="kh-practice-mode-head">
              <span className="kh-practice-mode-icon" aria-hidden>
                <IconSparkles size={ICON_SIZE.NAV} />
              </span>
              <span id={createTitleId} className="kh-practice-mode-title">
                {t("practice.builder.createNew")}
              </span>
            </span>
            <span id={createDescId} className="kh-practice-mode-desc">
              {t("practice.hub.createDesc")}
            </span>
          </span>
          <span className="kh-practice-mode-foot">
            <span className="kh-figures">
              {t("practice.hub.createMeta", { count: usableLectureCount })}
            </span>
            <span className="kh-practice-mode-cta">
              <span>
                {t(builderOpen ? "practice.hub.createOpen" : "practice.hub.createAction")}
              </span>
              {!builderOpen && <IconArrowLeft size={ICON_SIZE.TEXT} aria-hidden />}
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
