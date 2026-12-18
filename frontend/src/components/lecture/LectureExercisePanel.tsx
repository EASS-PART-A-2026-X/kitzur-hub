/**
 * The lecture page's exercise tab: this lecture's practice questions, ready to answer.
 */
import { Button, Text, Title } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ROUTES, SKELETON_ROWS } from "../../config/constants";
import { type PracticeOptions, usePracticeSession } from "../../hooks/usePractice";
import { PracticeSession } from "../practice/PracticeSession";
import { QueryState } from "../QueryState";

/** Enough questions to cover one lecture's bank in a single sitting. */
const LECTURE_PRACTICE_LIMIT = 20;

interface LectureExercisePanelProps {
  courseId: number;
  lectureId: number;
}

/**
 * Load the lecture's questions at once and show them as a practice session, or an empty state
 * that links to the course practice page.
 *
 * @param props The course and lecture ids.
 * @returns The exercise panel.
 */
export function LectureExercisePanel({ courseId, lectureId }: LectureExercisePanelProps) {
  const { t } = useTranslation();
  const [round, setRound] = useState(1);
  const options: PracticeOptions = { count: LECTURE_PRACTICE_LIMIT, lectureId, answerType: null };
  const session = usePracticeSession(courseId, options, round);
  /** Start a fresh round, which refetches the questions and remounts the session. */
  const nextRound = () => setRound((current) => current + 1);

  return (
    <QueryState query={session} skeletonRows={SKELETON_ROWS.DETAIL}>
      {(questions) =>
        questions.length > 0 ? (
          <PracticeSession
            key={round}
            courseId={courseId}
            questions={questions}
            onRestart={nextRound}
            onExit={nextRound}
          />
        ) : (
          <section className="kh-lecture-exercise-empty">
            <Title order={3}>{t("lectureAnalysis.exercise.emptyTitle")}</Title>
            <Text className="kh-muted">{t("lectureAnalysis.exercise.emptyBody")}</Text>
            <Button component={Link} to={ROUTES.practiceLecture(courseId, lectureId)}>
              {t("lectureAnalysis.exercise.openPractice")}
            </Button>
          </section>
        )
      }
    </QueryState>
  );
}
