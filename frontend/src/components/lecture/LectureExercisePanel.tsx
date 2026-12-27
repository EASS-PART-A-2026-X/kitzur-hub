/**
 * The lecture page's exercise tab: this lecture's practice questions first, and a builder for more.
 */
import { Stack, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PracticeQuestion } from "../../api/types";
import { SKELETON_ROWS } from "../../config/constants";
import { useGeneratePractice } from "../../hooks/useGeneratePractice";
import { useOpenRound } from "../../hooks/useOpenRound";
import { type PracticeOptions, usePracticeSession } from "../../hooks/usePractice";
import { EMPTY_BUILDER_FORM, nextRoundId } from "../../lib/practice";
import { lectureRoundId, type OpenRound, type RoundProgress } from "../../lib/practiceRound";
import { ExerciseBuilder } from "../practice/ExerciseBuilder";
import { ExerciseGeneratingView } from "../practice/ExerciseGeneratingView";
import { OpenRoundOffer } from "../practice/OpenRoundOffer";
import { PracticeSession } from "../practice/PracticeSession";
import { QueryState } from "../QueryState";

/** Enough questions to cover one lecture's bank in a single sitting. */
const LECTURE_PRACTICE_LIMIT = 20;

/** The builder needs no lecture list here: the lecture is fixed. */
const NO_LECTURES: [] = [];

interface LectureExercisePanelProps {
  courseId: number;
  lectureId: number;
}

/**
 * Load the lecture's questions and show them as a practice session, with a quiet way to generate
 * more. A round left unfinished here is offered first. A lecture without questions opens the builder directly. Finished generation starts a
 * round of exactly the questions it wrote.
 *
 * Developer note: every mount is a new round, so returning to the tab never shows questions cached
 * before a generation finished. The round opens only once the job list is known, because a
 * generation found running then takes the round's place.
 *
 * @param props The course and lecture ids.
 * @returns The exercise panel.
 */
export function LectureExercisePanel({ courseId, lectureId }: LectureExercisePanelProps) {
  const { t } = useTranslation();
  const [round, setRound] = useState(() => Date.now());
  const [form, setForm] = useState(EMPTY_BUILDER_FORM);
  const [questionIds, setQuestionIds] = useState<number[] | null>(null);
  const options: PracticeOptions = {
    count: LECTURE_PRACTICE_LIMIT,
    lectureId,
    answerType: null,
    questionIds,
  };
  // A continued round brings its questions along, so nothing is fetched for it.
  const [continued, setContinued] = useState<OpenRound | null>(null);
  const roundId = lectureRoundId(lectureId);
  const unfinished = useOpenRound(courseId, roundId);
  /**
   * Start a fresh round, which refetches the questions and remounts the session.
   *
   * @param only The questions to limit it to; all of the lecture's when null.
   */
  const nextRound = (only: number[] | null = null) => {
    unfinished.hide();
    setContinued(null);
    setQuestionIds(only);
    setRound((current) => nextRoundId(current));
  };
  const gen = useGeneratePractice({
    courseId,
    lectureId,
    onGenerated: ({ result }) => {
      setForm(EMPTY_BUILDER_FORM);
      nextRound(result?.question_ids);
    },
  });
  const session = usePracticeSession(
    courseId,
    options,
    gen.loaded && !unfinished.checking && !unfinished.open ? round : null,
  );

  if (gen.running) return <ExerciseGeneratingView progress={gen.progress} />;

  /**
   * The builder locked to this lecture.
   *
   * @param expanded Whether its steps are open.
   * @returns The builder.
   */
  const builder = (expanded: boolean) => (
    <ExerciseBuilder
      courseId={courseId}
      form={{ ...form, expanded }}
      onFormChange={setForm}
      lectures={NO_LECTURES}
      fixedLectureId={lectureId}
      hasExisting={false}
      onGenerate={gen.generate}
      starting={gen.starting}
      failed={gen.failed}
      busy={gen.busy}
    />
  );

  /**
   * A round with the quiet way to generate more under it.
   *
   * @param questions The round's questions.
   * @param progress How far a continued round got.
   * @returns The session and the builder.
   */
  const renderSession = (questions: PracticeQuestion[], progress?: RoundProgress) => (
    <Stack gap="lg">
      <PracticeSession
        key={round}
        courseId={courseId}
        questions={questions}
        roundId={roundId}
        progress={progress}
        onRetryMissed={(ids) => nextRound(ids)}
        onRestart={() => nextRound()}
      />
      {form.expanded || gen.failed ? (
        builder(true)
      ) : (
        <UnstyledButton
          className="kh-text-action kh-self-start"
          onClick={() => setForm({ ...form, expanded: true })}
        >
          {t("practice.builder.createAnother")}
        </UnstyledButton>
      )}
    </Stack>
  );

  if (continued) return renderSession(continued.questions, continued);
  if (unfinished.open) {
    return (
      <OpenRoundOffer
        round={unfinished.open}
        onContinue={setContinued}
        onDiscard={unfinished.discard}
      />
    );
  }

  return (
    <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(questions) => (questions.length > 0 ? renderSession(questions) : builder(form.expanded))}
    </QueryState>
  );
}
