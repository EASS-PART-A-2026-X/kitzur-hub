/**
 * Fixed bottom action bar for a practice session: one primary button slot that moves from Check
 * (and Save Rubric when needed) to Next or Finish, plus a desktop-only keyboard hint.
 */
import { Button } from "@mantine/core";
import { useTranslation } from "react-i18next";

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
  /** True when keys 1-4 pick options on this question. */
  hasChoiceShortcuts: boolean;
  onCheck: () => void;
  onSaveTicks: () => void;
  onNext: () => void;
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
  hasChoiceShortcuts,
  onCheck,
  onSaveTicks,
  onNext,
}: PracticeActionBarProps) {
  const { t } = useTranslation();
  const nextLabel = isLast ? t("practice.finish") : t("practice.next");
  const hint = !checked
    ? hasChoiceShortcuts
      ? t("practice.keys.choiceCheck")
      : t("practice.keys.check")
    : needsRubricSave
      ? t("practice.keys.saveRubric")
      : t("practice.keys.next");

  return (
    <div className="kh-practice-bar" data-testid="practice-action-bar">
      <div className="kh-practice-bar-inner">
        <div className="kh-practice-bar-actions">
          {!checked ? (
            <Button
              className="kh-practice-bar-primary"
              disabled={!canCheck}
              loading={sending}
              onClick={onCheck}
            >
              {t("practice.check")}
            </Button>
          ) : needsRubricSave ? (
            <>
              <Button
                className="kh-practice-bar-primary"
                loading={savingTicks}
                onClick={onSaveTicks}
              >
                {t("practice.saveRubric")}
              </Button>
              <Button variant="default" onClick={onNext}>
                {nextLabel}
              </Button>
            </>
          ) : (
            <Button className="kh-practice-bar-primary" onClick={onNext}>
              {nextLabel}
            </Button>
          )}
        </div>
        <span className="kh-practice-keys">{hint}</span>
      </div>
    </div>
  );
}
