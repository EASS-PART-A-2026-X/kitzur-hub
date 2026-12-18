/**
 * The lecture page's exercise tab: this lecture's practice questions first, and a builder for more.
 */
import { Button, Stack } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SKELETON_ROWS } from "../../config/constants";
import { useGeneratePractice } from "../../hooks/useGeneratePractice";
import { type PracticeOptions, usePracticeSession } from "../../hooks/usePractice";
import { ExerciseBuilder } from "../practice/ExerciseBuilder";
import { ExerciseGeneratingView } from "../practice/ExerciseGeneratingView";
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
 * more; a lecture without questions opens the builder directly. Finished generation starts a new
 * round, so the new questions show up at once.
 *
 * @param props The course and lecture ids.
 * @returns The exercise panel.
 */
export function LectureExercisePanel({ courseId, lectureId }: LectureExercisePanelProps) {
  const { t } = useTranslation();
  const [round, setRound] = useState(1);
  const [building, setBuilding] = useState(false);
  const options: PracticeOptions = { count: LECTURE_PRACTICE_LIMIT, lectureId, answerType: null };
  const session = usePracticeSession(courseId, options, round);
  /** Start a fresh round, which refetches the questions and remounts the session. */
  const nextRound = () => setRound((current) => current + 1);
  const gen = useGeneratePractice(courseId, () => {
    setBuilding(false);
    nextRound();
  });

  if (gen.running) return <ExerciseGeneratingView progress={gen.progress} />;

  /**
   * The builder locked to this lecture.
   *
   * @param initiallyExpanded Open its steps at once.
   * @returns The builder.
   */
  const builder = (initiallyExpanded: boolean) => (
    <ExerciseBuilder
      lectures={NO_LECTURES}
      fixedLectureId={lectureId}
      hasExisting={false}
      onGenerate={(request) => gen.start.mutate(request)}
      starting={gen.start.isPending}
      failed={gen.failed}
      busy={gen.conflict}
      initiallyExpanded={initiallyExpanded}
    />
  );

  return (
    <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(questions) =>
        questions.length > 0 ? (
          <Stack gap="lg">
            <PracticeSession
              key={round}
              courseId={courseId}
              questions={questions}
              onRestart={nextRound}
              onExit={nextRound}
            />
            {building ? (
              builder(true)
            ) : (
              <Button variant="subtle" className="kh-self-start" onClick={() => setBuilding(true)}>
                {t("practice.builder.createAnother")}
              </Button>
            )}
          </Stack>
        ) : (
          builder(false)
        )
      }
    </QueryState>
  );
}
