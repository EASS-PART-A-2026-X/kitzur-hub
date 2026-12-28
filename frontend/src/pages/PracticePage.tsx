/**
 * Practice page: practice existing questions or build new ones, answer a session, see the score.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PracticeQuestion } from "../api/types";
import { CourseBreadcrumb } from "../components/CourseBreadcrumb";
import { PageTitle } from "../components/PageTitle";
import { ExerciseGeneratingView } from "../components/practice/ExerciseGeneratingView";
import { OpenRoundOffer } from "../components/practice/OpenRoundOffer";
import { PracticeEmptyRound } from "../components/practice/PracticeEmptyRound";
import { PracticeHub } from "../components/practice/PracticeHub";
import { PracticeSession } from "../components/practice/PracticeSession";
import { PracticeSetup } from "../components/practice/PracticeSetup";
import { QueryState } from "../components/QueryState";
import { SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useGeneratePractice } from "../hooks/useGeneratePractice";
import { usePageTitle } from "../hooks/usePageTitle";
import { usePracticeCounts, usePracticeSummary } from "../hooks/usePractice";
import { usePracticeRounds } from "../hooks/usePracticeRounds";
import { useTopOnChange } from "../hooks/useTopOnChange";
import { EMPTY_BUILDER_FORM } from "../lib/practice";
import type { RoundProgress } from "../lib/practiceRound";

/**
 * Switch between an unfinished round, the hub, the setup of existing questions, generation and
 * a session. Finished generation opens a session on exactly the questions it wrote, unless one
 * with questions is already open.
 *
 * @returns The page content.
 */
export function PracticePage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.sections.practice"), course.name);
  const summary = usePracticeSummary(course.id);
  const counts = usePracticeCounts(course.id);
  const rounds = usePracticeRounds(course.id);
  const { options, round, lectures, unfinished, continued } = rounds;
  const [form, setForm] = useState(EMPTY_BUILDER_FORM);
  const gen = useGeneratePractice({
    courseId: course.id,
    lectureId: null,
    onGenerated: ({ input, result }) => {
      setForm(EMPTY_BUILDER_FORM);
      // A session opened meanwhile (from a lecture's link) is not replaced.
      if (round !== null && !rounds.isEmpty) return;
      rounds.startRound({
        count: input.count,
        lectureId: input.lecture_id ?? null,
        answerType: null,
        questionIds: result?.question_ids ?? null,
      });
    },
  });
  const isGenerating = gen.running && (round === null || rounds.isEmpty);
  const isLanding = !isGenerating && round === null && !unfinished.checking && !unfinished.open;

  const inSetup = isLanding && rounds.browsing;
  const inRound = !isGenerating && round !== null;

  /** Leave the setup or the open round for the hub, which offers an unfinished round again. */
  const backToHub = () => {
    if (round !== null) rounds.exitRound();
    rounds.setBrowsing(false);
  };
  const roundLabel = inRound ? t("practice.currentRound") : null;
  const stepLabel = inSetup ? t("practice.setup.title") : roundLabel;
  // A screen opened from far down the hub starts at its top, where the breadcrumb is.
  const headingRef = useTopOnChange<HTMLHeadingElement>(stepLabel ?? t("nav.sections.practice"));

  /**
   * The open round's session.
   *
   * @param questions Its questions.
   * @param progress How far a continued round got.
   * @returns The session.
   */
  const renderSession = (questions: PracticeQuestion[], progress?: RoundProgress) => (
    <PracticeSession
      // A new round remounts the session, which resets its progress.
      key={round}
      courseId={course.id}
      questions={questions}
      roundId={rounds.roundId}
      progress={progress}
      onRetryMissed={(questionIds) => rounds.startRound({ questionIds })}
      onRestart={() => rounds.startRound()}
      onExit={rounds.exitRound}
    />
  );

  return (
    <div className={isLanding ? "kh-page" : "kh-page kh-page-narrow"}>
      <CourseBreadcrumb
        course={course}
        step={stepLabel ? { label: stepLabel, onBack: backToHub } : null}
      />
      <PageTitle headingRef={headingRef}>
        {t(inSetup ? "practice.setup.title" : "nav.sections.practice")}
      </PageTitle>
      {isGenerating ? (
        <ExerciseGeneratingView progress={gen.progress} />
      ) : round === null && unfinished.checking ? (
        <QueryState query={unfinished.query}>{() => null}</QueryState>
      ) : round === null && unfinished.open ? (
        <OpenRoundOffer
          round={unfinished.open}
          onContinue={rounds.continueRound}
          onDiscard={unfinished.discard}
        />
      ) : round === null ? (
        // The lecture list is needed to choose a lecture, so it goes through the shared
        // states; the totals are a bonus and are simply hidden if they fail to load.
        <QueryState query={lectures} skeletonRows={SKELETON_ROWS.LIST}>
          {(items) =>
            rounds.browsing ? (
              <PracticeSetup
                options={options}
                onChange={rounds.setOptions}
                onStart={() => rounds.startRound()}
                onBack={backToHub}
                onCreateNew={() => {
                  setForm({ ...form, expanded: true });
                  backToHub();
                }}
                lectures={items}
                summary={summary.data}
                counts={counts.data}
                generation={gen}
              />
            ) : (
              <PracticeHub
                courseId={course.id}
                form={form}
                onFormChange={setForm}
                lectures={items}
                summary={summary.data}
                counts={counts.data}
                onPracticeExisting={() => rounds.setBrowsing(true)}
                onPracticeLecture={(lectureId) =>
                  rounds.startRound({ lectureId, answerType: null, questionIds: null })
                }
                onGenerate={gen.generate}
                starting={gen.starting}
                failed={gen.failed}
                busy={gen.busy}
              />
            )
          }
        </QueryState>
      ) : continued ? (
        renderSession(continued.questions, continued)
      ) : (
        <QueryState query={rounds.session} skeletonRows={SKELETON_ROWS.DETAIL}>
          {(questions) =>
            questions.length > 0 ? (
              renderSession(questions)
            ) : (
              <PracticeEmptyRound
                // With another filter on, the lecture may have questions after all.
                lecture={
                  options.answerType === null && options.questionIds === null
                    ? lectures.data?.find(({ id }) => id === options.lectureId)
                    : undefined
                }
                count={options.count}
                generation={gen}
                onExit={rounds.exitRound}
              />
            )
          }
        </QueryState>
      )}
    </div>
  );
}
