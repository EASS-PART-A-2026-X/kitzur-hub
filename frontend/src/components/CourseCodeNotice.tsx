/**
 * Tells a student who fills the course form that the code already belongs to one of their courses.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useCourses } from "../hooks/useCourses";

interface CourseCodeNoticeProps {
  /** The code typed so far. */
  code: string;
  /** The course being edited, which may keep its own code. */
  courseId?: number;
}

/**
 * Warn about a repeated code without blocking the form: a course taken again keeps its code.
 *
 * @param props The typed code and the edited course.
 * @returns The live region, empty while the code is new.
 */
export function CourseCodeNotice({ code, courseId }: CourseCodeNoticeProps) {
  const { t } = useTranslation();
  const courses = useCourses();
  /** Codes match as a student reads them: case and outer spaces do not count. */
  const normalize = (value: string) => value.trim().toLowerCase();
  const typed = normalize(code);
  const existing =
    typed && courses.data?.find((item) => item.id !== courseId && normalize(item.code) === typed);
  return (
    <div role="status">
      {existing && (
        <Text size="sm" className="kh-notice-text">
          {t("shell.duplicateCode", { name: existing.name, semester: existing.semester })}
        </Text>
      )}
    </div>
  );
}
