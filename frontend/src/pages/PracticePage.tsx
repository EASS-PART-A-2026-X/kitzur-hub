/**
 * Practice page: choose options, answer a session of questions, see the score.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { PageTitle } from "../components/PageTitle";
import { PracticeSession } from "../components/practice/PracticeSession";
import { PracticeSetup } from "../components/practice/PracticeSetup";
import { QueryState } from "../components/QueryState";
import { DEFAULT_PRACTICE_COUNT, SEARCH_PARAMS, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useLectures } from "../hooks/useLectures";
import { type PracticeOptions, usePracticeSession, usePracticeSummary } from "../hooks/usePractice";

/**
 * Read a lecture id from the URL (`?lectureId=5`, from "practice this lecture").
 *
 * @param raw The search param, if any.
 * @returns A positive integer id, or null.
 */
function lectureFromUrl(raw: string | null): number | null {
  const id = Number(raw);
  return raw && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Switch between setup and an active session. Arriving with one of the course's lectures in the
 * URL starts a session on it once the lectures load; stopping leaves it chosen in the setup.
 *
 * @returns The page content.
 */
export function PracticePage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const [params, setParams] = useSearchParams();
  const linked = lectureFromUrl(params.get(SEARCH_PARAMS.lecture));
  const lectures = useLectures(course.id);
  const summary = usePracticeSummary(course.id);
  const [options, setOptions] = useState<PracticeOptions>({
    count: DEFAULT_PRACTICE_COUNT,
    lectureId: null,
    answerType: null,
  });
  const [round, setRound] = useState<number | null>(null);
  const session = usePracticeSession(course.id, options, round);

  // Developer note: the link is used once and then removed from the URL, so a reload or a
  // return after "stop" does not start another session. An id that is not one of this course's
  // lectures (deleted, or from another course) falls back to the setup instead of a 422.
  useEffect(() => {
    if (linked === null || !lectures.data) return;
    if (lectures.data.some((lecture) => lecture.id === linked)) {
      setOptions((current) => ({ ...current, lectureId: linked }));
      setRound(Date.now());
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(SEARCH_PARAMS.lecture);
        return next;
      },
      { replace: true },
    );
  }, [linked, lectures.data, setParams]);

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.practice")}</PageTitle>
      {round === null ? (
        // The lecture list is needed to choose a lecture, so it goes through the shared
        // states; the totals are a bonus and are simply hidden if they fail to load.
        <QueryState query={lectures} skeletonRows={SKELETON_ROWS.LIST}>
          {(items) => (
            <PracticeSetup
              options={options}
              onChange={setOptions}
              onStart={() => setRound(Date.now())}
              lectures={items}
              summary={summary.data}
            />
          )}
        </QueryState>
      ) : (
        <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
          {(questions) => (
            <PracticeSession
              // A new round remounts the session, which resets its progress.
              key={round}
              courseId={course.id}
              questions={questions}
              onRestart={() => setRound(Date.now())}
              onExit={() => setRound(null)}
            />
          )}
        </QueryState>
      )}
    </div>
  );
}
