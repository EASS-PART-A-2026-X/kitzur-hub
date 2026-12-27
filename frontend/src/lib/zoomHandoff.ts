/**
 * The Zoom transcript a bookmarklet hands to the import page in the URL fragment.
 */
import { ZOOM_HANDOFF } from "../config/zoomHandoff";
import { isRecord } from "./guards";

/** One transcript line as Zoom's play-info reply gives it. */
interface ZoomLine {
  ts: string;
  text: string;
  end_ts?: string;
  username?: string;
}

/** What the bookmarklet keeps of Zoom's play-info reply, in the shape the Zoom parser reads. */
export interface ZoomTranscript {
  result: {
    meet: { topic?: string | null; meetingStartTimeStr?: string | null };
    duration?: number | null;
    transcriptList: ZoomLine[];
  };
}

/**
 * @param value Any parsed JSON value.
 * @returns True when it is one transcript line with its time and text.
 */
function isZoomLine(value: unknown): value is ZoomLine {
  return isRecord(value) && typeof value.ts === "string" && typeof value.text === "string";
}

/**
 * @param value Any parsed JSON value.
 * @returns True when it is a transcript with at least one line.
 */
function isZoomTranscript(value: unknown): value is ZoomTranscript {
  if (!isRecord(value) || !isRecord(value.result) || !isRecord(value.result.meet)) return false;
  const { meet, duration, transcriptList: lines } = value.result;
  // The fragment can come from any page, so every field the import page renders is type-checked.
  const optional = (field: unknown, type: "string" | "number") =>
    field === undefined || field === null || typeof field === type;
  return (
    optional(meet.topic, "string") &&
    optional(meet.meetingStartTimeStr, "string") &&
    optional(duration, "number") &&
    Array.isArray(lines) &&
    lines.length > 0 &&
    lines.every(isZoomLine)
  );
}

/**
 * Decode base64url text into bytes.
 *
 * @param text Base64url without padding.
 * @returns The bytes, or null when the text is not base64url.
 */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Gunzip bytes into text.
 *
 * @param bytes Compressed bytes.
 * @returns The text.
 * @throws {TypeError} When the bytes are not valid compressed data.
 */
async function decompress(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const input = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const output = input.pipeThrough(new DecompressionStream(ZOOM_HANDOFF.COMPRESSION));
  return new Response(output).text();
}

/**
 * Read the transcript out of a URL fragment written by the bookmarklet.
 *
 * Developer note: the fragment is input from any page that links here, so every step can fail
 * and each failure is the same "not a transcript" answer. The import itself goes through the
 * normal upload endpoint, where the server validates the file again.
 *
 * @param fragment The location hash, with or without its leading "#".
 * @returns The transcript, or null when the fragment does not hold one.
 */
export async function decodeHandoff(fragment: string): Promise<ZoomTranscript | null> {
  const body = fragment.replace(/^#/, "");
  if (!body.startsWith(ZOOM_HANDOFF.PREFIX)) return null;
  const bytes = fromBase64Url(body.slice(ZOOM_HANDOFF.PREFIX.length));
  if (!bytes) return null;
  try {
    const parsed: unknown = JSON.parse(await decompress(bytes));
    return isZoomTranscript(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The day a recording was made.
 *
 * Developer note: Zoom writes wall-clock text without a zone ("Dec 14, 2026 05:00 PM"). It is
 * read and formatted in the same device zone, so the day never shifts.
 *
 * @param transcript The decoded transcript.
 * @returns "YYYY-MM-DD", or null when Zoom gave no readable date.
 */
export function recordedOn(transcript: ZoomTranscript): string | null {
  const started = new Date(transcript.result.meet.meetingStartTimeStr ?? "");
  // en-CA formats dates as YYYY-MM-DD.
  return Number.isNaN(started.getTime()) ? null : new Intl.DateTimeFormat("en-CA").format(started);
}

/**
 * Wrap a transcript as the file the import endpoint takes.
 *
 * @param transcript The decoded transcript.
 * @returns A JSON file named after the recording's topic.
 */
export function transcriptFile(transcript: ZoomTranscript): File {
  const topic = transcript.result.meet.topic?.replace(ZOOM_HANDOFF.UNSAFE_NAME_CHARS, "_").trim();
  const name = `${topic || ZOOM_HANDOFF.FALLBACK_NAME}${ZOOM_HANDOFF.FILE_EXTENSION}`;
  return new File([JSON.stringify(transcript)], name, { type: ZOOM_HANDOFF.FILE_TYPE });
}
