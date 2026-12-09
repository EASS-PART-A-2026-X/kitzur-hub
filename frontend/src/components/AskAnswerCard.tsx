/**
 * One asked question with its answer: cited, unsupported (general knowledge), or failed.
 */
import { Alert, Anchor, Badge, Button, Group, Paper, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { type Job, type LectureCitation, parseAskResult } from "../api/types";
import { ROUTES } from "../config/constants";
import { formatInstantDateTime } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";

interface AskAnswerCardProps {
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
export function AskAnswerCard({ job, scopeTitle }: AskAnswerCardProps) {
  const { t, i18n } = useTranslation();
  const question = typeof job.input.question === "string" ? job.input.question : "";
  const result = parseAskResult(job.result);

  return (
    <Paper withBorder p="md" component="article">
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
          <Alert color="red" role="alert">
            {t("ask.failed")}
          </Alert>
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
                  citation={citation}
                />
              ))}
            </Stack>
          </>
        ) : (
          <>
            <Badge color="gray" variant="light" size="lg">
              {t("ask.unsupported")}
            </Badge>
            {result.general_answer && (
              <Paper p="sm" bg="var(--mantine-color-gray-light)" data-testid="general-answer">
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
              </Paper>
            )}
          </>
        )}
      </Stack>
    </Paper>
  );
}

/**
 * One citation: a time chip that opens the transcript at that block, and the quote.
 *
 * @param props The citation.
 * @returns The row.
 */
function CitationRow({ citation }: { citation: LectureCitation }) {
  const { t } = useTranslation();
  const to = ROUTES.lectureSegment(citation.lecture_id, citation.seg_index);
  return (
    <Stack gap={2} ps="sm" style={{ borderInlineStart: "2px solid var(--mantine-color-indigo-4)" }}>
      <Group gap="xs">
        <Button component={Link} to={to} size="compact-xs" variant="light" dir="ltr">
          {t("ask.playAt", { time: formatClock(citation.start_sec) })}
        </Button>
        <Anchor component={Link} to={to} size="sm" dir={dirOf(citation.lecture_title)}>
          {citation.lecture_title}
        </Anchor>
      </Group>
      <Text size="sm" c="dimmed" dir={dirOf(citation.quote)}>
        {citation.quote}
      </Text>
    </Stack>
  );
}
