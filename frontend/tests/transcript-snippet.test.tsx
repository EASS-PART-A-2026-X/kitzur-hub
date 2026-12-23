/**
 * The quote popup: cutting an excerpt out of the transcript and showing it with a way on to
 * the full transcript.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SPEAKER_ROLE } from "../src/api/generated";
import type { Segment } from "../src/api/types";
import { TranscriptSnippetModal } from "../src/components/lecture/TranscriptSnippetModal";
import { extractTranscriptSnippet } from "../src/lib/transcriptSnippet";
import { renderWithProviders } from "./render";

/**
 * A lecturer block for the tests.
 *
 * @param startSec When it starts.
 * @param text What was said.
 * @returns The block.
 */
function segment(startSec: number, text: string): Segment {
  return { start_sec: startSec, end_sec: startSec + 1, speaker: SPEAKER_ROLE.LECTURER, text };
}

const SEGMENTS: Segment[] = [
  segment(0, "היום נדבר על HTTP."),
  segment(61, "PATCH מעדכן חלק. זה יהיה במבחן! PUT מחליף הכל."),
  segment(90, "נעבור לקודי סטטוס."),
];

describe("extractTranscriptSnippet", () => {
  it("focuses the quoted sentence with the sentences around it", () => {
    expect(extractTranscriptSnippet(SEGMENTS, 1, "זה  יהיה במבחן")).toEqual({
      before: "PATCH מעדכן חלק.",
      focus: "זה יהיה במבחן!",
      after: "PUT מחליף הכל.",
      startSec: 61,
      segmentIndex: 1,
      speaker: SPEAKER_ROLE.LECTURER,
    });
  });

  it("takes context from the neighbouring blocks at the edges of a block", () => {
    const snippet = extractTranscriptSnippet(SEGMENTS, 1, "patch מעדכן");
    expect(snippet?.before).toBe("היום נדבר על HTTP.");
    expect(snippet?.focus).toBe("PATCH מעדכן חלק.");
    expect(extractTranscriptSnippet(SEGMENTS, 1, "PUT מחליף")?.after).toBe("נעבור לקודי סטטוס.");
  });

  it("shows the whole block between its neighbours when there is no quote", () => {
    expect(extractTranscriptSnippet(SEGMENTS, 2)).toMatchObject({
      before: "PATCH מעדכן חלק. זה יהיה במבחן! PUT מחליף הכל.",
      focus: "נעבור לקודי סטטוס.",
      after: null,
    });
  });

  it("returns null for a block that does not exist", () => {
    expect(extractTranscriptSnippet(SEGMENTS, SEGMENTS.length)).toBeNull();
    expect(extractTranscriptSnippet(SEGMENTS, -1)).toBeNull();
  });
});

describe("TranscriptSnippetModal", () => {
  it("shows the focused words with context and opens the full transcript", async () => {
    const onOpenTranscript = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      <TranscriptSnippetModal
        opened
        segments={SEGMENTS}
        target={{ segmentIndex: 1, quote: "זה יהיה במבחן" }}
        onClose={onClose}
        onOpenTranscript={onOpenTranscript}
      />,
    );
    expect(await screen.findByText("מתוך תמלול ההרצאה")).toBeInTheDocument();
    const focus = screen.getByText("זה יהיה במבחן!").parentElement;
    expect(focus).toHaveClass("kh-snippet-focus", "kh-quote");
    expect(focus).not.toHaveClass("kh-quote-other");
    expect(focus).toHaveTextContent("מרצה");
    expect(screen.getByText("PATCH מעדכן חלק.")).toHaveClass("kh-snippet-context");
    expect(screen.getByText("1:01")).toHaveAttribute("dir", "ltr");
    await userEvent.click(screen.getByRole("button", { name: "מעבר למיקום בתמלול המלא" }));
    expect(onOpenTranscript).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    [SPEAKER_ROLE.STUDENT, "סטודנט/ית"],
    [SPEAKER_ROLE.UNKNOWN, null],
  ])("sets the words of a %s apart from the lecturer's", async (speaker, label) => {
    renderWithProviders(
      <TranscriptSnippetModal
        opened
        segments={[{ ...segment(0, "אפשר לשאול?"), speaker }]}
        target={{ segmentIndex: 0 }}
        onClose={vi.fn()}
        onOpenTranscript={vi.fn()}
      />,
    );
    const quote = (await screen.findByText("אפשר לשאול?")).parentElement;
    expect(quote).toHaveClass("kh-quote-other");
    expect(quote).toHaveTextContent(`${label ?? ""}אפשר לשאול?`);
  });
});
