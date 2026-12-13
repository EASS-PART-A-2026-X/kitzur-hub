/**
 * Transcript viewer: lecture details, search with highlighting, edit and delete.
 */
import { Button, Group, Highlight, Text, TextInput } from "@mantine/core";
import { useDebouncedValue, useDisclosure } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { type Ref, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { LectureDetail, Segment } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { LectureFormModal } from "../components/LectureFormModal";
import { QueryState } from "../components/QueryState";
import {
  DEEP_LINK_MARGIN,
  ROUTES,
  SEARCH_DEBOUNCE_MS,
  TRANSCRIPT_PAGE_SIZE,
} from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useDeleteLecture, useLecture } from "../hooks/useLectures";
import { useOpenedLectures } from "../hooks/useLocalMemory";
import { useNotify } from "../hooks/useNotify";
import { formatLocal } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { NotFoundPage } from "./NotFoundPage";

/** Speaker label (as stored by the backend) to translation key; the lecturer is the default voice. */
const SPEAKERS: Record<Segment["speaker"], "lecturer" | "student" | "unknown"> = {
  מרצה: "lecturer",
  "סטודנט/ית": "student",
  "לא ידוע": "unknown",
};

/**
 * Find the transcript block a deep link points at.
 *
 * @param segments The transcript.
 * @param params URL search params: `seg` (block index) or, as a fallback, `t` (seconds).
 * @returns The block's index, or null when the link holds no valid target.
 */
function linkedSegment(segments: Segment[], params: URLSearchParams): number | null {
  const seg = Number(params.get("seg") ?? Number.NaN);
  if (Number.isInteger(seg) && seg >= 0 && seg < segments.length) return seg;
  const seconds = Number(params.get("t") ?? Number.NaN);
  if (!Number.isFinite(seconds) || seconds < 0 || segments.length === 0) return null;
  // The last block that starts at or before the time; the first one for earlier times.
  let index = 0;
  while (index + 1 < segments.length && segments[index + 1].start_sec <= seconds) index += 1;
  return index;
}

/**
 * Validate the URL and load the lecture.
 *
 * @returns The viewer or the not-found page.
 */
export function LecturePage() {
  const id = Number(useParams().lectureId);
  if (!Number.isInteger(id) || id <= 0) return <NotFoundPage />;
  // Keyed so moving to another lecture starts fresh: no search or page count carries over.
  return <LoadedLecture key={id} lectureId={id} />;
}

/**
 * Lecture loader with the shared query states.
 *
 * @param props Lecture id.
 * @returns Loading, error, the viewer, or not found for a lecture of another course.
 */
function LoadedLecture({ lectureId }: { lectureId: number }) {
  const lecture = useLecture(lectureId);
  const course = useCurrentCourse();
  const { markOpened } = useOpenedLectures();
  const loaded = lecture.isSuccess && lecture.data.course_id === course.id;

  // Only a lecture that actually loaded counts as opened (not a 404 or a failed request).
  useEffect(() => {
    if (loaded) markOpened(lectureId);
  }, [loaded, lectureId, markOpened]);

  return (
    <QueryState query={lecture} skeletonRows={6}>
      {(data) =>
        // A lecture is only shown under its own course, never under whatever course the URL names.
        data.course_id === course.id ? <LectureView lecture={data} /> : <NotFoundPage />
      }
    </QueryState>
  );
}

/**
 * Header, actions, search box and the (filtered) transcript.
 *
 * @param props The loaded lecture.
 * @returns The viewer.
 */
function LectureView({ lecture }: { lecture: LectureDetail }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const notify = useNotify();
  const remove = useDeleteLecture(lecture.id);
  const [editing, edit] = useDisclosure(false);
  const [confirming, confirm] = useDisclosure(false);
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const [params] = useSearchParams();
  const target = useMemo(() => linkedSegment(lecture.segments, params), [lecture.segments, params]);
  // A deep link past the first page renders up to the target plus a margin, so it can be shown.
  const firstPage =
    target === null
      ? TRANSCRIPT_PAGE_SIZE
      : Math.max(TRANSCRIPT_PAGE_SIZE, target + DEEP_LINK_MARGIN);
  const [shown, setShown] = useState(firstPage);
  const targetRef = useRef<HTMLLIElement>(null);

  // Filtering 1000+ segments is cheap; rendering them all is not, so the list
  // is shown in pages and the search is debounced.
  // A transcript never changes, so a block's position in it is a stable identity.
  const numbered = useMemo(
    () => lecture.segments.map((segment, position) => ({ segment, position })),
    [lecture.segments],
  );
  const visible = useMemo(() => {
    const needle = debounced.toLocaleLowerCase();
    return needle
      ? numbered.filter(({ segment }) => segment.text.toLocaleLowerCase().includes(needle))
      : numbered;
  }, [numbered, debounced]);

  // A new search starts again from the first page of results.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the term changes
  useEffect(() => setShown(debounced ? TRANSCRIPT_PAGE_SIZE : firstPage), [debounced]);

  // A new deep link (another citation on the same lecture) clears the search and
  // shows enough blocks; the scroll waits for the block to be rendered.
  useEffect(() => {
    if (target === null) return;
    setQuery("");
    setShown((n) => Math.max(n, target + DEEP_LINK_MARGIN));
  }, [target]);
  useEffect(() => {
    if (target !== null && !debounced) {
      targetRef.current?.scrollIntoView({ behavior: "instant", block: "center" });
    }
  }, [target, debounced]);

  /** Delete the lecture and return to the course. */
  const deleteLecture = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        notify.success(t("lectures.deleted"));
        navigate(ROUTES.course(lecture.course_id));
      },
      onError: (error) => {
        confirm.close();
        notify.error(error);
      },
    });

  return (
    <div className="kh-page">
      <header className="kh-title-block">
        <div>
          <p className="kh-meta kh-figures">
            {lecture.held_on ? formatLocal(lecture.held_on, i18n.language) : t("lectures.noDate")}
            {" · "}
            <span className="kh-ts">{formatClock(lecture.duration_sec)}</span>
            {" · "}
            {t("lectures.segments", { count: lecture.segment_count })}
          </p>
          <h1 dir={dirOf(lecture.title)}>{lecture.title}</h1>
        </div>
        <Group gap="xs">
          <Button
            component={Link}
            to={ROUTES.askLecture(lecture.course_id, lecture.id)}
            variant="default"
          >
            {t("ask.askAbout")}
          </Button>
          <Button variant="default" onClick={edit.open}>
            {t("common.edit")}
          </Button>
          <Button variant="default" onClick={confirm.open}>
            {t("common.delete")}
          </Button>
        </Group>
      </header>

      <div>
        <TextInput
          leftSection={<IconSearch size={16} />}
          placeholder={t("lectures.searchPlaceholder")}
          aria-label={t("lectures.searchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          dir="auto"
        />
        {debounced && (
          <Text size="sm" c="dimmed" mt="xs" aria-live="polite">
            {t("lectures.matches", { count: visible.length })}
          </Text>
        )}
      </div>

      <ol className="kh-transcript" aria-label={t("lectures.transcript")}>
        {visible.slice(0, shown).map(({ segment, position }) => (
          <SegmentRow
            key={position}
            segment={segment}
            highlight={debounced}
            ref={position === target ? targetRef : undefined}
            linked={position === target}
          />
        ))}
      </ol>
      {visible.length > shown && (
        <Button
          variant="default"
          style={{ alignSelf: "flex-start" }}
          onClick={() => setShown((n) => n + TRANSCRIPT_PAGE_SIZE)}
        >
          {t("lectures.showMore", { count: visible.length - shown })}
        </Button>
      )}

      <LectureFormModal lecture={lecture} opened={editing} onClose={edit.close} />
      <ConfirmDialog
        opened={confirming}
        title={t("lectures.deleteTitle")}
        message={t("lectures.deleteConfirm", { title: lecture.title })}
        loading={remove.isPending}
        onConfirm={deleteLecture}
        onClose={confirm.close}
      />
    </div>
  );
}

interface SegmentRowProps {
  segment: Segment;
  /** Active search term to mark. */
  highlight: string;
  /** True for the row a deep link points at. */
  linked: boolean;
  /** Element ref, set on the linked row so it can be scrolled into view. */
  ref?: Ref<HTMLLIElement>;
}

/**
 * One transcript row: start time, then the text with search matches marked. Only voices other
 * than the lecturer are named, so the lecture reads as one voice with interruptions.
 *
 * @param props The segment, the active search term and whether it is the linked row.
 * @returns The row.
 */
function SegmentRow({ segment, highlight, linked, ref }: SegmentRowProps) {
  const { t } = useTranslation();
  const speaker = SPEAKERS[segment.speaker];
  return (
    <li
      ref={ref}
      className={linked ? "kh-linked" : undefined}
      data-highlighted={linked || undefined}
    >
      <span className="kh-ts">{formatClock(segment.start_sec)}</span>
      <p dir={dirOf(segment.text)}>
        {speaker !== "lecturer" && (
          <>
            <span className="kh-muted">{t(`lectures.speakers.${speaker}`)}</span>
            {": "}
          </>
        )}
        <Highlight component="span" highlight={highlight} inherit>
          {segment.text}
        </Highlight>
      </p>
    </li>
  );
}
