/**
 * Fixed bottom action bar for a practice session: one primary button slot that moves from Check
 * (and Save Rubric when needed) to Next or Finish, plus a desktop-only keyboard hint.
 */
import { Button, type ButtonProps } from "@mantine/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BAR_BUTTON_GUARD_MS } from "../../config/practice";

interface PracticeActionBarProps {
  /** Whether the current question has been graded. */
  checked: boolean;
  /** Whether Check can be submitted right now. */
  canCheck: boolean;
  /** Whether a check request is in flight. */
  sending: boolean;
  /** True after checking a rubric question whose ticks are not saved yet. */
  needsRubricSave: boolean;
  /** Whether saving rubric ticks is in flight. */
  savingTicks: boolean;
  /** True on the last question of the session. */
  isLast: boolean;
  /** How many options the number keys can pick from; 0 when the question has no choice part. */
  optionCount: number;
  onCheck: () => void;
  onSaveTicks: () => void;
  onNext: () => void;
}

/**
 * A bar button that ignores clicks for a moment after it appears.
 *
 * Developer note: the steps share one place, so the second click of a double click on Check lands
 * on the button that replaces it. Each step has its own key, which mounts a new guarded button.
 *
 * @param props Mantine button props and the click handler.
 * @returns The button.
 */
function BarButton({ disabled, ...props }: ButtonProps & { onClick: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), BAR_BUTTON_GUARD_MS);
    return () => clearTimeout(timer);
  }, []);
  return <Button {...props} disabled={disabled || !armed} />;
}

/**
 * Render the fixed bottom bar so Check and Next share one button position without scrolling.
 *
 * @param props Current step state and action handlers.
 * @returns The action bar.
 */
export function PracticeActionBar({
  checked,
  canCheck,
  sending,
  needsRubricSave,
  savingTicks,
  isLast,
  optionCount,
  onCheck,
  onSaveTicks,
  onNext,
}: PracticeActionBarProps) {
  const { t } = useTranslation();
  const nextLabel = isLast ? t("practice.finish") : t("practice.next");
  const hint = !checked
    ? optionCount > 0
      ? t("practice.keys.choiceCheck", { last: optionCount })
      : t("practice.keys.check")
    : needsRubricSave
      ? t("practice.keys.saveRubric")
      : t("practice.keys.next");

  return (
    <div className="kh-practice-bar" data-testid="practice-action-bar">
      <div className="kh-practice-bar-inner">
        <div className="kh-practice-bar-actions">
          {!checked ? (
            <BarButton
              key="check"
              className="kh-practice-bar-primary"
              disabled={!canCheck}
              loading={sending}
              onClick={onCheck}
            >
              {t("practice.check")}
            </BarButton>
          ) : needsRubricSave ? (
            <>
              <BarButton
                className="kh-practice-bar-primary"
                loading={savingTicks}
                onClick={onSaveTicks}
              >
                {t("practice.saveRubric")}
              </BarButton>
              <BarButton variant="default" disabled={savingTicks} onClick={onNext}>
                {nextLabel}
              </BarButton>
            </>
          ) : (
            <BarButton key="next" className="kh-practice-bar-primary" onClick={onNext}>
              {nextLabel}
            </BarButton>
          )}
        </div>
        <span className="kh-practice-keys">{hint}</span>
      </div>
    </div>
  );
}
