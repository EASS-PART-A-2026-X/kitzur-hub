/**
 * Practice page: practice existing questions or build new ones, answer a session, see the score.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { PageTitle } from "../components/PageTitle";
import { ExerciseBuilder } from "../components/practice/ExerciseBuilder";
import { ExerciseGeneratingView } from "../components/practice/ExerciseGeneratingView";
import { PracticeSession } from "../components/practice/PracticeSession";
import { PracticeSetup } from "../components/practice/PracticeSetup";
import { nextRoundId } from "../components/practice/practiceSessionHelpers";
import { QueryState } from "../components/QueryState";
import { DEFAULT_PRACTICE_COUNT, SEARCH_PARAMS, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useGeneratePractice } from "../hooks/useGeneratePractice";
import { useLectures } from "../hooks/useLectures";
import { usePageTitle } from "../hooks/usePageTitle";
import { type PracticeOptions, usePracticeSession, usePracticeSummary } from "../hooks/usePractice";
import { EMPTY_BUILDER_FORM } from "../lib/practice";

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
 * Switch between the builder, the setup of existing questions, generation and a session.
 * Arriving with one of the course's lectures in the URL starts a session on it once the lectures
 * load; stopping leaves it chosen in the setup. Finished generation opens a session on exactly
 * the questions it wrote, unless one is already open.
 *
 * @returns The page content.
 */
export function PracticePage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.sections.practice"), course.name);
  const [params, setParams] = useSearchParams();
  const linked = lectureFromUrl(params.get(SEARCH_PARAMS.lecture));
  const lectures = useLectures(course.id);
  const summary = usePracticeSummary(course.id);
  const [options, setOptions] = useState<PracticeOptions>({
    count: DEFAULT_PRACTICE_COUNT,
    lectureId: null,
    answerType: null,
    questionIds: null,
  });
  const [round, setRound] = useState<number | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [form, setForm] = useState(EMPTY_BUILDER_FORM);
  const session = usePracticeSession(course.id, options, round);
  const gen = useGeneratePractice({
    courseId: course.id,
    lectureId: null,
    onGenerated: ({ input, result }) => {
      setForm(EMPTY_BUILDER_FORM);
      // A session opened meanwhile (from a lecture's link) is not replaced.
      if (round !== null) return;
      setOptions({
        count: input.count,
        lectureId: input.lecture_id ?? null,
        answerType: null,
        questionIds: result?.question_ids ?? null,
      });
      setRound((current) => nextRoundId(current));
    },
  });
  /** Leave the open round; the next one is not limited to generated or missed questions. */
  const startNewRound = () => {
    setOptions((current) => ({ ...current, questionIds: null }));
    setRound((current) => nextRoundId(current));
  };
  /** Exit the open round back to the setup screen. */
  const exitRound = () => {
    setOptions((current) => ({ ...current, questionIds: null }));
    setRound(null);
  };
  /** Start a round containing only the missed questions from the finished round. @param questionIds Missed ids. */
  const retryMissed = (questionIds: number[]) => {
    setOptions((current) => ({ ...current, questionIds }));
    setRound((current) => nextRoundId(current));
  };
  const hasExisting = (summary.data?.questions ?? 0) > 0;

  // Developer note: the link is used once and then removed from the URL, so a reload or a
  // return after "stop" does not start another session. An id that is not one of this course's
  // lectures (deleted, or from another course) falls back to the setup instead of a 422.
  useEffect(() => {
    if (linked === null || !lectures.data) return;
    if (lectures.data.some((lecture) => lecture.id === linked)) {
      setOptions((current) => ({ ...current, lectureId: linked }));
      setBrowsing(true);
      setRound((current) => nextRoundId(current));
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
      {gen.running && round === null ? (
        <ExerciseGeneratingView progress={gen.progress} />
      ) : round === null ? (
        // The lecture list is needed to choose a lecture, so it goes through the shared
        // states; the totals are a bonus and are simply hidden if they fail to load.
        <QueryState query={lectures} skeletonRows={SKELETON_ROWS.LIST}>
          {(items) =>
            browsing ? (
              <PracticeSetup
                options={options}
                onChange={setOptions}
                onStart={() => setRound((current) => nextRoundId(current))}
                onCreateNew={() => setBrowsing(false)}
                lectures={items}
                summary={summary.data}
              />
            ) : (
              <ExerciseBuilder
                form={form}
                onFormChange={setForm}
                lectures={items}
                hasExisting={hasExisting}
                summary={summary.data}
                onPracticeExisting={() => setBrowsing(true)}
                onGenerate={gen.generate}
                starting={gen.starting}
                failed={gen.failed}
                busy={gen.busy}
              />
            )
          }
        </QueryState>
      ) : (
        <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
          {(questions) => (
            <PracticeSession
              // A new round remounts the session, which resets its progress.
              key={round}
              courseId={course.id}
              questions={questions}
              onRetryMissed={retryMissed}
              onRestart={startNewRound}
              onExit={exitRound}
            />
          )}
        </QueryState>
      )}
    </div>
  );
}
