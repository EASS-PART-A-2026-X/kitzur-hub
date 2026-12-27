/**
 * Dropdown for choosing one of a course's lectures, optionally with an "all lectures" choice.
 */
import { Select } from "@mantine/core";
import type { Lecture } from "../api/types";
import { dirOf } from "../lib/text";

/** Option value for "all lectures" (Mantine options need a non-empty value). */
const ALL = "all";

interface LectureSelectProps {
  label: string;
  lectures: Lecture[];
  /** The chosen lecture, or null for all lectures (or none, without `allLabel`). */
  value: number | null;
  onChange: (id: number | null) => void;
  /** Text of the "all lectures" option; without it the option is not offered. */
  allLabel?: string;
  className?: string;
  /** Shown at the end of an option, such as how much it holds; null is the "all" option. */
  noteOf?: (id: number | null) => { text: string; disabled?: boolean };
}

/**
 * Pick a lecture by title.
 *
 * @param props The lectures, the choice and its handler.
 * @returns The select.
 */
export function LectureSelect({
  label,
  lectures,
  value,
  onChange,
  allLabel,
  className,
  noteOf,
}: LectureSelectProps) {
  /** The lecture an option stands for. @param option The option's value. */
  const idOf = (option: string) => (option === ALL ? null : Number(option));
  const options = lectures.map((lecture) => ({
    value: String(lecture.id),
    label: lecture.title,
    disabled: noteOf?.(lecture.id).disabled,
  }));
  const none = allLabel === undefined ? null : ALL;
  return (
    <Select
      label={label}
      value={value === null ? none : String(value)}
      allowDeselect={false}
      data={allLabel === undefined ? options : [{ value: ALL, label: allLabel }, ...options]}
      onChange={(picked) => onChange(picked === null ? null : idOf(picked))}
      renderOption={
        noteOf &&
        (({ option }) => (
          <span className="kh-option">
            <span dir={dirOf(option.label)}>{option.label}</span>
            <span className="kh-option-note kh-figures">{noteOf(idOf(option.value)).text}</span>
          </span>
        ))
      }
      className={className}
    />
  );
}
