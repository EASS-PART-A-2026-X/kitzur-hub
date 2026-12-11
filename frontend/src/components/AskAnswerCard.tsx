/**
 * One asked question with its answer: cited, unsupported (general knowledge), or failed.
 */
import { Anchor, Group, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { type Job, type LectureCitation, parseAskResult } from "../api/types";
import { ROUTES } from "../config/constants";
import { formatInstantDateTime } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";

interface AskAnswerCardProps {
  /** The course the question was asked in; citation links open its lectures. */
  courseId: number;
  /** A finished ask_lecture job. */
  job: Job;
  /** Title of the lecture the question was limited to, or null for all lectures. */
  scopeTitle: string | null;
}

/**
 * Question header plus the answer body for one finished job.
 *
 * @param props The job and its lecture scope.
 * @returns The card.
 */
export function AskAnswerCard({ courseId, job, scopeTitle }: AskAnswerCardProps) {
  const { t, i18n } = useTranslation();
  const question = typeof job.input.question === "string" ? job.input.question : "";
  const result = parseAskResult(job.result);

  return (
    <article className="kh-ask-card">
      <Stack gap="sm">
        <Stack gap={2}>
          <Text fw={600} dir={dirOf(question)}>
            {question}
          </Text>
          <Group gap={6}>
            <Text size="xs" c="dimmed" dir={dirOf(scopeTitle)}>
              {scopeTitle ? t("ask.scopedTo", { title: scopeTitle }) : t("ask.allScope")}
            </Text>
            <Text size="xs" c="dimmed" aria-hidden="true">
              ·
            </Text>
            <Text size="xs" c="dimmed">
              {formatInstantDateTime(job.created_at, i18n.language)}
            </Text>
          </Group>
        </Stack>
        {job.status === "failed" || result === null ? (
          <Text className="kh-error" role="alert">
            {t("ask.failed")}
          </Text>
        ) : result.supported ? (
          <>
            <Text style={{ whiteSpace: "pre-wrap" }} dir={dirOf(result.answer)}>
              {result.answer}
            </Text>
            <Stack gap="xs">
              <Text size="sm" fw={500}>
                {t("ask.sources")}
              </Text>
              {result.citations.map((citation) => (
                <CitationRow
                  key={`${citation.lecture_id}-${citation.seg_index}`}
                  courseId={courseId}
                  citation={citation}
                />
              ))}
            </Stack>
          </>
        ) : (
          <>
            <Text fw={600}>{t("ask.unsupported")}</Text>
            {result.general_answer && (
              <div className="kh-answer" data-testid="general-answer">
                <Stack gap={4}>
                  <Text size="xs" fw={500} c="dimmed">
                    {t("ask.generalLabel")}
                  </Text>
                  <Text
                    size="sm"
                    style={{ whiteSpace: "pre-wrap" }}
                    dir={dirOf(result.general_answer)}
                  >
                    {result.general_answer}
                  </Text>
                </Stack>
              </div>
            )}
          </>
        )}
      </Stack>
    </article>
  );
}

/**
 * One citation: a time chip that opens the transcript at that block, and the quote.
 *
 * @param props The course and the citation.
 * @returns The row.
 */
function CitationRow({ courseId, citation }: { courseId: number; citation: LectureCitation }) {
  const { t } = useTranslation();
  const to = ROUTES.lectureSegment(courseId, citation.lecture_id, citation.seg_index);
  return (
    <Stack gap={4} className="kh-citation">
      <Group gap="xs">
        <Link to={to} className="kh-text-action kh-ts">
          {t("ask.playAt", { time: formatClock(citation.start_sec) })}
        </Link>
        <Anchor
          component={Link}
          to={to}
          size="sm"
          c="var(--kh-muted)"
          dir={dirOf(citation.lecture_title)}
        >
          {citation.lecture_title}
        </Anchor>
      </Group>
      <Text className="kh-quote" dir={dirOf(citation.quote)}>
        {citation.quote}
      </Text>
    </Stack>
  );
}
