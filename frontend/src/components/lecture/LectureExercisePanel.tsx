/**
 * The lecture page's exercise tab: this lecture's practice questions first, and a builder for more.
 */
import { Button, Stack } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SKELETON_ROWS } from "../../config/constants";
import { useGeneratePractice } from "../../hooks/useGeneratePractice";
import { type PracticeOptions, usePracticeSession } from "../../hooks/usePractice";
import { EMPTY_BUILDER_FORM } from "../../lib/practice";
import { ExerciseBuilder } from "../practice/ExerciseBuilder";
import { ExerciseGeneratingView } from "../practice/ExerciseGeneratingView";
import { PracticeSession } from "../practice/PracticeSession";
import { nextRoundId } from "../practice/practiceSessionHelpers";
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
 * more; a lecture without questions opens the builder directly. Finished generation starts a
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
  /**
   * Start a fresh round, which refetches the questions and remounts the session.
   *
   * @param only The questions to limit it to; all of the lecture's when null.
   */
  const nextRound = (only: number[] | null = null) => {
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
  const session = usePracticeSession(courseId, options, gen.loaded ? round : null);

  if (gen.running) return <ExerciseGeneratingView progress={gen.progress} />;

  /**
   * The builder locked to this lecture.
   *
   * @param expanded Whether its steps are open.
   * @returns The builder.
   */
  const builder = (expanded: boolean) => (
    <ExerciseBuilder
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

  return (
    <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(questions) =>
        questions.length > 0 ? (
          <Stack gap="lg">
            <PracticeSession
              key={round}
              courseId={courseId}
              questions={questions}
              onRetryMissed={(ids) => nextRound(ids)}
              onRestart={() => nextRound()}
            />
            {form.expanded || gen.failed ? (
              builder(true)
            ) : (
              <Button
                variant="subtle"
                className="kh-self-start"
                onClick={() => setForm({ ...form, expanded: true })}
              >
                {t("practice.builder.createAnother")}
              </Button>
            )}
          </Stack>
        ) : (
          builder(form.expanded)
        )
      }
    </QueryState>
  );
}
