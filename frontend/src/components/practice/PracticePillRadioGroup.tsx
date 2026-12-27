/**
 * Tactile Night Studio pill radio group, matching the exam-hints filter pill language.
 */
import { useId } from "react";

/** One selectable pill option. */
export interface PillRadioOption {
  value: string;
  label: string;
  /** Optional tabular count badge shown beside the label. */
  count?: number;
  disabled?: boolean;
  /** Render the label itself in tabular figures (for numeric counts like 5, 10, 20). */
  numeric?: boolean;
}

interface PracticePillRadioGroupProps {
  label: string;
  value: string;
  options: PillRadioOption[];
  onChange: (value: string) => void;
}

/**
 * Accessible radio group rendered as tactile Night Studio pills with optional count badges.
 *
 * @param props Group label, selected value, options and change handler.
 * @returns The radiogroup of pill radios.
 */
export function PracticePillRadioGroup({
  label,
  value,
  options,
  onChange,
}: PracticePillRadioGroupProps) {
  const name = useId();
  const labelId = useId();
  return (
    <div className="kh-pill-group">
      <span id={labelId} className="kh-pill-group-label">
        {label}
      </span>
      <div className="kh-pill-row" role="radiogroup" aria-labelledby={labelId}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className="kh-pill-radio"
              data-checked={checked || undefined}
              data-disabled={option.disabled || undefined}
            >
              <input
                type="radio"
                className="kh-sr-only"
                name={name}
                value={option.value}
                checked={checked}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
              />
              <span className={option.numeric ? "kh-figures" : undefined}>{option.label}</span>
              {option.count !== undefined && (
                <span className="kh-hint-count kh-figures">{option.count}</span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
