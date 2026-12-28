/**
 * One asked question with its answer: cited, unsupported (general knowledge), or failed.
 */
import { Anchor, Button, Group, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { AskJob, AskLectureCreate, LectureCitation } from "../api/types";
import { FAILED_JOB_STATUS, ROUTES } from "../config/constants";
import { formatInstantDateTime } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { FormulaText } from "./FormulaText";
import { SpeakerQuote } from "./SpeakerQuote";

interface AskAnswerCardProps {
  /** The course the question was asked in; citation links open its lectures. */
  courseId: number;
  /** A finished ask_lecture job. */
  job: AskJob;
  /** Title of the lecture the question was limited to, when it was limited and is still known. */
  scopeTitle?: string;
  /** Ids of lectures that currently exist in the course; undefined while loading. */
  knownLectureIds?: ReadonlySet<number>;
  /** The course had no lecture yet when this was asked, so none could have mentioned it. */
  nothingToSearch?: boolean;
  /** Another question is being answered, so this one cannot be asked again now. */
  busy: boolean;
  /** Ask a failed question again, with the same scope. */
  onRetry: (body: AskLectureCreate) => void;
}

/**
 * Question header plus the answer body for one finished job.
 *
 * @param props The job, its lecture scope and the retry handler.
 * @returns The card.
 */
export function AskAnswerCard({
  courseId,
  job,
  scopeTitle,
  knownLectureIds,
  nothingToSearch = false,
  busy,
  onRetry,
}: AskAnswerCardProps) {
  const { t } = useTranslation();
  const question = job.input.question;
  const result = job.result;
  const scoped = typeof job.input.lecture_id === "number";
  const unnamedScope = scoped ? t("ask.unknownScope") : t("ask.allScope");

  return (
    <article className="kh-ask-card">
      <Stack gap="sm">
        <Stack gap={2}>
          <Text fw={600} dir={dirOf(question)}>
            {question}
          </Text>
          <div className="kh-facts kh-muted kh-small">
            <span>
              <bdi dir={dirOf(scopeTitle)}>
                {scopeTitle ? t("ask.scopedTo", { title: scopeTitle }) : unnamedScope}
              </bdi>
            </span>
            <span className="kh-num">{formatInstantDateTime(job.created_at)}</span>
          </div>
        </Stack>
        {job.status === FAILED_JOB_STATUS || result === null ? (
          <Group gap="sm">
            <Text className="kh-error" role="alert">
              {t("ask.failed")}
            </Text>
            {/* A question about a lecture that was deleted has nowhere left to be asked. */}
            {(!scoped || scopeTitle !== undefined) && (
              <Button
                variant="default"
                size="xs"
                disabled={busy}
                onClick={() => onRetry({ question, lecture_id: job.input.lecture_id })}
              >
                {t("common.retry")}
              </Button>
            )}
          </Group>
        ) : result.supported ? (
          <>
            <Text className="kh-pre-wrap" dir={dirOf(result.answer)}>
              <FormulaText>{result.answer ?? ""}</FormulaText>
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
                  deleted={
                    knownLectureIds !== undefined && !knownLectureIds.has(citation.lecture_id)
                  }
                />
              ))}
            </Stack>
          </>
        ) : (
          <>
            <Text fw={600}>{t(nothingToSearch ? "ask.nothingToSearch" : "ask.unsupported")}</Text>
            {result.general_answer && (
              <div className="kh-answer" data-testid="general-answer">
                <Stack gap={4}>
                  <Text size="xs" fw={500} c="dimmed">
                    {t("ask.generalLabel")}
                  </Text>
                  <Text size="sm" className="kh-pre-wrap" dir={dirOf(result.general_answer)}>
                    <FormulaText>{result.general_answer}</FormulaText>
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
function CitationRow({
  courseId,
  citation,
  deleted,
}: {
  courseId: number;
  citation: LectureCitation;
  deleted: boolean;
}) {
  const { t } = useTranslation();
  const to = ROUTES.lectureSegment(courseId, citation.lecture_id, citation.seg_index);
  return (
    <Stack gap={4} className="kh-citation">
      <Group gap="xs">
        {deleted ? (
          <Text size="sm" c="var(--kh-muted)">
            <bdi dir={dirOf(citation.lecture_title)}>{citation.lecture_title}</bdi> (
            {t("ask.deletedLecture")})
          </Text>
        ) : (
          <>
            <Link to={to} className="kh-text-action kh-ask-jump">
              <span>{t("ask.playAt")}</span>{" "}
              <span className="kh-ts" dir="ltr">
                {formatClock(citation.start_sec)}
              </span>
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
          </>
        )}
      </Group>
      <SpeakerQuote speaker={citation.speaker}>{citation.quote}</SpeakerQuote>
    </Stack>
  );
}
