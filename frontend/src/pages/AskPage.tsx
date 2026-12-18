/**
 * Course section "I have a question": the ask workspace for the whole course.
 */
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { AskWorkspace } from "../components/AskWorkspace";
import { PageTitle } from "../components/PageTitle";
import { SEARCH_PARAMS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useLectures } from "../hooks/useLectures";

/**
 * The ask page: a centered title and the workspace, preselecting the lecture from the URL.
 *
 * @returns The page content.
 */
export function AskPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const [params] = useSearchParams();
  const lectures = useLectures(course.id);

  return (
    <div className="kh-page kh-ask-page">
      <PageTitle>{t("nav.sections.ask")}</PageTitle>
      <AskWorkspace
        courseId={course.id}
        lectures={lectures.data ?? []}
        initialLectureId={params.get(SEARCH_PARAMS.lecture)}
      />
    </div>
  );
}
