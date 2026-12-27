/**
 * Dropdown for choosing the course an import goes to.
 */
import { Select } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Course } from "../api/types";

interface CourseSelectProps {
  courses: Course[];
  value: number;
  onChange: (id: number) => void;
  className?: string;
}

/**
 * Pick a course by name, with the code and semester only where two courses share a name.
 *
 * @param props The courses, the choice and its handler.
 * @returns The select.
 */
export function CourseSelect({ courses, value, onChange, className }: CourseSelectProps) {
  const { t } = useTranslation();
  return (
    <Select
      label={t("zoomImport.course")}
      data={courses.map((course) => ({
        value: String(course.id),
        label: courses.some((other) => other.id !== course.id && other.name === course.name)
          ? t("shell.sameName", { name: course.name, code: course.code, semester: course.semester })
          : course.name,
      }))}
      value={String(value)}
      onChange={(picked) => {
        if (picked !== null) onChange(Number(picked));
      }}
      allowDeselect={false}
      className={className}
    />
  );
}
