/**
 * A lecture's transcript: search with highlighting, paging, and the deep-linked block.
 */
import { Button, Text, TextInput } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Segment } from "../../api/types";
import {
  DEEP_LINK_MARGIN,
  ICON_SIZE,
  SEARCH_DEBOUNCE_MS,
  TRANSCRIPT_PAGE_SIZE,
} from "../../config/constants";
import { SegmentRow } from "../SegmentRow";

interface LectureTranscriptProps {
  segments: Segment[];
  /** The block a deep link points at, or null. */
  target: number | null;
}

/**
 * Search box and the (filtered) transcript, scrolled to the deep-linked block.
 *
 * @param props The transcript and the linked block.
 * @returns The transcript view.
 */
export function LectureTranscript({ segments, target }: LectureTranscriptProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  // A deep link past the first page renders up to the target plus a margin, so it can be shown.
  const firstPage =
    target === null
      ? TRANSCRIPT_PAGE_SIZE
      : Math.max(TRANSCRIPT_PAGE_SIZE, target + DEEP_LINK_MARGIN);
  const [shown, setShown] = useState(firstPage);
  const targetRef = useRef<HTMLLIElement>(null);
  const targetShown = target !== null && target < shown;

  // Filtering 1000+ segments is cheap; rendering them all is not, so the list
  // is shown in pages and the search is debounced.
  // A transcript never changes, so a block's position in it is a stable identity.
  const numbered = useMemo(
    () => segments.map((segment, position) => ({ segment, position })),
    [segments],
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
  // Aligned to the block's start (with the margin of .kh-linked), not its center: a block taller
  // than a phone screen would open on its middle, with its time and first words out of view.
  // A far block is rendered only after the effect above, so its appearance triggers the scroll.
  useEffect(() => {
    if (target !== null && targetShown && !debounced) {
      targetRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }, [target, targetShown, debounced]);

  return (
    <>
      <div>
        <TextInput
          leftSection={<IconSearch size={ICON_SIZE.TEXT} aria-hidden />}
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
    </>
  );
}
