/**
 * Points earned against points possible, per topic of a submitted exam.
 */
import { Progress, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { TopicScore } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";

/**
 * One row per topic: its name, its points and a bar.
 *
 * @param props The topic scores.
 * @returns The breakdown, or nothing without topics.
 */
export function ExamTopicBreakdown({ topics }: { topics: TopicScore[] }) {
  const { t } = useTranslation();
  if (topics.length === 0) return null;
  return (
    <section className="kh-topic-scores" aria-label={t("exams.mock.results.topics")}>
      <Title order={2} size="h4">
        {t("exams.mock.results.topics")}
      </Title>
      <ul>
        {topics.map((topic) => (
          <li key={topic.topic}>
            <div className="kh-topic-score-line">
              <Text size="sm" dir={dirOf(topic.topic)}>
                {topic.topic}
              </Text>
              <Text size="sm" className="kh-figures kh-muted">
                {t("exams.mock.results.topicPoints", {
                  earned: formatPoints(topic.earned_points),
                  max: formatPoints(topic.max_points),
                })}
              </Text>
            </div>
            <Progress
              value={topic.max_points > 0 ? (topic.earned_points / topic.max_points) * PERCENT : 0}
              size="sm"
              aria-hidden
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
