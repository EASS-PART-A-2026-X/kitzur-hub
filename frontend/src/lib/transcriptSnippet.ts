/**
 * Cut a short, readable excerpt out of a lecture transcript around one block or one quote.
 */
import type { Segment, SpeakerRole } from "../api/types";

/** Longest context taken from a neighbouring block, so the excerpt stays a glance, not a page. */
const BUFFER_MAX_CHARS = 160;
/** A block longer than this shows only its opening sentences when there is no quote to find. */
const LONG_FOCUS_CHARS = 280;
/** Opening sentences kept from a long block without a quote. */
const FOCUS_SENTENCES = 2;
/** Marks text cut short at the edge of a buffer. */
const ELLIPSIS = "…";
/** End of a sentence: terminal punctuation followed by whitespace. */
const SENTENCE_END = /(?<=[.!?…])\s+/;
const WHITESPACE = /\s+/g;

/** The excerpt shown in the quote popup. */
interface TranscriptSnippet {
  /** Muted context before the focus, or null when there is none. */
  before: string | null;
  /** The highlighted words. */
  focus: string;
  /** Who said the highlighted words; the context may be another voice. */
  speaker: SpeakerRole;
  /** Muted context after the focus, or null when there is none. */
  after: string | null;
  /** When the block starts, in seconds. */
  startSec: number;
  /** The block the excerpt comes from. */
  segmentIndex: number;
}

/**
 * Collapse runs of whitespace and trim.
 *
 * @param text Raw text.
 * @returns The tidied text.
 */
function tidy(text: string): string {
  return text.replace(WHITESPACE, " ").trim();
}

/**
 * Split text into sentences.
 *
 * @param text Tidied text.
 * @returns Its non-empty sentences in order.
 */
function sentencesOf(text: string): string[] {
  return text.split(SENTENCE_END).filter((sentence) => sentence.length > 0);
}

/**
 * The end of a neighbouring block, cut at a word boundary.
 *
 * @param segment The block before the focus, if any.
 * @returns Up to the buffer size of its closing words, or null.
 */
function tailOf(segment: Segment | undefined): string | null {
  const text = segment ? tidy(segment.text) : "";
  if (!text) return null;
  if (text.length <= BUFFER_MAX_CHARS) return text;
  const cut = text.slice(-BUFFER_MAX_CHARS);
  const space = cut.indexOf(" ");
  return ELLIPSIS + (space === -1 ? cut : cut.slice(space + 1));
}

/**
 * The start of a neighbouring block, cut at a word boundary.
 *
 * @param segment The block after the focus, if any.
 * @returns Up to the buffer size of its opening words, or null.
 */
function headOf(segment: Segment | undefined): string | null {
  const text = segment ? tidy(segment.text) : "";
  if (!text) return null;
  if (text.length <= BUFFER_MAX_CHARS) return text;
  const cut = text.slice(0, BUFFER_MAX_CHARS);
  const space = cut.lastIndexOf(" ");
  return (space === -1 ? cut : cut.slice(0, space)) + ELLIPSIS;
}

/**
 * Find the sentences of a block that hold a quote.
 *
 * Developer note: the match is case-insensitive and whitespace-tolerant because the model's
 * "verbatim" quote often differs from the transcript in spacing or Latin letter case. A quote
 * may span sentences, so the focus runs from the sentence where it starts to where it ends.
 *
 * @param sentences The block's sentences.
 * @param quote The quote to find.
 * @returns The first and last sentence index of the quote, or null when it is not there.
 */
function quoteRange(sentences: string[], quote: string): [number, number] | null {
  const haystack = sentences.join(" ").toLowerCase();
  const start = haystack.indexOf(tidy(quote).toLowerCase());
  if (start === -1) return null;
  const end = start + tidy(quote).length;
  let offset = 0;
  let first = -1;
  let last = -1;
  sentences.forEach((sentence, index) => {
    const sentenceEnd = offset + sentence.length;
    if (first === -1 && start < sentenceEnd) first = index;
    if (last === -1 && end <= sentenceEnd) last = index;
    offset = sentenceEnd + 1;
  });
  return [first, last === -1 ? sentences.length - 1 : last];
}

/**
 * Build the excerpt for one block, centred on a quote when it is found in the block.
 *
 * @param segments The lecture's transcript blocks.
 * @param segmentIndex The block to show.
 * @param quote Words to highlight, if the excerpt was opened from a quote.
 * @returns The excerpt, or null when the block does not exist.
 */
export function extractTranscriptSnippet(
  segments: readonly Segment[],
  segmentIndex: number,
  quote?: string | null,
): TranscriptSnippet | null {
  const segment = segments[segmentIndex];
  if (!segment) return null;
  const sentences = sentencesOf(tidy(segment.text));
  const previous = segments[segmentIndex - 1];
  const next = segments[segmentIndex + 1];
  const base = { startSec: segment.start_sec, segmentIndex, speaker: segment.speaker };
  const range = quote && tidy(quote) ? quoteRange(sentences, quote) : null;
  if (range) {
    const [first, last] = range;
    return {
      ...base,
      before: first > 0 ? sentences[first - 1] : tailOf(previous),
      focus: sentences.slice(first, last + 1).join(" "),
      after: last < sentences.length - 1 ? sentences[last + 1] : headOf(next),
    };
  }
  const whole = sentences.join(" ");
  return {
    ...base,
    before: tailOf(previous),
    focus: whole.length > LONG_FOCUS_CHARS ? sentences.slice(0, FOCUS_SENTENCES).join(" ") : whole,
    after: headOf(next),
  };
}
