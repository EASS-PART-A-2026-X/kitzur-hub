/**
 * Points earned against points possible, per topic of a submitted exam. Topics with ungraded
 * rubric parts show points so far and how many parts wait instead of presenting open points as lost.
 */
import { Progress, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { QuestionGradeResult, TopicScore } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { ungradedByTopic } from "../../lib/examResults";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";

interface ExamTopicBreakdownProps {
  topics: TopicScore[];
  questionResults: readonly QuestionGradeResult[];
}

/**
 * One row per topic: its name, its points (or points so far plus waiting count while rubric
 * parts remain ungraded) and a progress bar once all parts in the topic are graded.
 *
 * @param props The topic scores and graded question results.
 * @returns The breakdown, or nothing without topics.
 */
export function ExamTopicBreakdown({ topics, questionResults }: ExamTopicBreakdownProps) {
  const { t } = useTranslation();
  if (topics.length === 0) return null;
  const ungraded = ungradedByTopic(questionResults);

  return (
    <section className="kh-topic-scores" aria-label={t("exams.mock.results.topics")}>
      <Title order={2} size="h4">
        {t("exams.mock.results.topics")}
      </Title>
      <ul>
        {topics.map((topic) => {
          const waiting = ungraded.get(topic.topic)?.count ?? 0;
          return (
            <li key={topic.topic}>
              <div className="kh-topic-score-line">
                <Text size="sm" dir={dirOf(topic.topic)}>
                  {topic.topic}
                </Text>
                {waiting > 0 ? (
                  <p className="kh-facts kh-muted">
                    <span className="kh-figures">
                      {t("exams.mock.results.topicSoFar", {
                        earned: formatPoints(topic.earned_points),
                      })}
                    </span>
                    <span className="kh-on-exam">
                      {t("exams.mock.results.topicWaiting", { count: waiting })}
                    </span>
                  </p>
                ) : (
                  <Text size="sm" className="kh-figures kh-muted">
                    {t("exams.mock.results.topicPoints", {
                      earned: formatPoints(topic.earned_points),
                      max: formatPoints(topic.max_points),
                    })}
                  </Text>
                )}
              </div>
              {waiting === 0 && (
                <Progress
                  value={
                    topic.max_points > 0 ? (topic.earned_points / topic.max_points) * PERCENT : 0
                  }
                  size="sm"
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
