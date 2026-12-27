/**
 * The filter bar of a list of exam hints: everything, or only some kinds of hint.
 */
import { UnstyledButton } from "@mantine/core";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { HINT_CATEGORY, type HintCategory, type HintCategoryCount } from "../lib/examHint";
import { HintCount } from "./HintCount";

interface HintFilterBarProps {
  /** The kinds of hint in the list; a single kind leaves nothing to choose. */
  kinds: readonly HintCategoryCount[];
  chosen: readonly HintCategory[];
  onToggle: (category: HintCategory) => void;
  /** Whether any filter is on, including filters shown outside this bar. */
  filtered: boolean;
  /** How many hints are shown now, out of the total. */
  shown: number;
  total: number;
  /** Remove every filter and focus the "all" button. */
  onClear: () => void;
  /** The "all" button: it stays on screen when the control that cleared the filters goes away. */
  allRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Render the "all" button and one toggle per kind, then what is shown while a filter is on.
 *
 * @param props The kinds, the chosen ones, the counts and the handlers.
 * @returns The bar.
 */
export function HintFilterBar(props: HintFilterBarProps) {
  const { kinds, chosen, onToggle, filtered, shown, total, onClear, allRef } = props;
  const { t } = useTranslation();
  return (
    <fieldset className="kh-hint-filter" aria-label={t("exams.radar.filter")}>
      <UnstyledButton
        ref={allRef}
        className="kh-hint-pill"
        aria-pressed={!filtered}
        onClick={onClear}
      >
        {t("exams.radar.all")}
        <HintCount count={total} />
      </UnstyledButton>
      {kinds.length > 1 &&
        kinds.map(({ category, count }) => (
          <UnstyledButton
            key={category}
            className="kh-hint-pill"
            aria-pressed={chosen.includes(category)}
            onClick={() => onToggle(category)}
          >
            {category === HINT_CATEGORY.EXPLICIT_EXAM && (
              <span className="kh-hint-dot" aria-hidden />
            )}
            {t(`exams.radar.signals.${category}`)}
            <HintCount count={count} />
          </UnstyledButton>
        ))}
      {/* Always in the page, because a live region added together with its text is not announced. */}
      <span role="status" className="kh-hint-shown kh-figures">
        {filtered && t("exams.radar.shown", { count: shown, total })}
      </span>
      {filtered && (
        <UnstyledButton className="kh-text-action kh-hint-clear" onClick={onClear}>
          {t("exams.radar.clear")}
        </UnstyledButton>
      )}
    </fieldset>
  );
}
