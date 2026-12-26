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
import { usePageTitle } from "../hooks/usePageTitle";

/**
 * The ask page: shared page title and the workspace, preselecting the lecture from the URL.
 *
 * @returns The page content.
 */
export function AskPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const [params] = useSearchParams();
  const lectures = useLectures(course.id);
  usePageTitle(t("nav.sections.ask"), course.name);

  return (
    <div className="kh-page kh-page-narrow">
      <PageTitle>{t("nav.sections.ask")}</PageTitle>
      <AskWorkspace
        // Another course starts a fresh composer and send state.
        key={course.id}
        courseId={course.id}
        lectures={lectures.data ?? []}
        initialLectureId={params.get(SEARCH_PARAMS.lecture)}
      />
    </div>
  );
}
