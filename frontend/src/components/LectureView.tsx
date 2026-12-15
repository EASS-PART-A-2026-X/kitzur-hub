/**
 * Transcript viewer body: lecture details, search with highlighting, edit and delete.
 */
import { Button, Group, Text, TextInput } from "@mantine/core";
import { useDebouncedValue, useDisclosure } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { LectureDetail } from "../api/types";
import {
  DEEP_LINK_MARGIN,
  ICON_SIZE,
  ROUTES,
  SEARCH_DEBOUNCE_MS,
  TRANSCRIPT_PAGE_SIZE,
} from "../config/constants";
import { useDeleteLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { formatLocal } from "../lib/dates";
import { linkedSegment } from "../lib/deepLink";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { ConfirmDialog } from "./ConfirmDialog";
import { LectureFormModal } from "./LectureFormModal";
import { SegmentRow } from "./SegmentRow";

/**
 * Header, actions, search box and the (filtered) transcript.
 *
 * @param props The loaded lecture.
 * @returns The viewer.
 */
export function LectureView({ lecture }: { lecture: LectureDetail }) {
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
          <Button
            component={Link}
            to={ROUTES.practiceLecture(lecture.course_id, lecture.id)}
            variant="default"
          >
            {t("lectures.practiceThis")}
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
          leftSection={<IconSearch size={ICON_SIZE.TEXT} />}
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
          className="kh-self-start"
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
