/**
 * The "send to Kitzur Hub" bookmarklet: code that runs on a Zoom recording page.
 */
import { ZOOM_HANDOFF } from "../config/zoomHandoff";

/** Texts the bookmarklet shows on the Zoom page, already translated. */
interface CaptureMessages {
  notZoom: string;
  noId: string;
  failed: string;
  noTranscript: string;
  tooLong: string;
}

/** The handoff settings the bookmarklet reads. */
type CaptureSettings = Omit<
  typeof ZOOM_HANDOFF,
  "FILE_EXTENSION" | "FILE_TYPE" | "FALLBACK_NAME" | "UNSAFE_NAME_CHARS" | "SCHEME"
>;

/** Everything the bookmarklet needs; it runs on Zoom's page and cannot import anything. */
export interface CaptureConfig {
  /** Absolute URL of the Hub's Zoom import page. */
  hubUrl: string;
  handoff: CaptureSettings;
  messages: CaptureMessages;
}

/** A tab the bookmarklet opened. */
interface OpenedTab {
  location: { href: string };
  close: () => void;
}

/** The parts of the Zoom page's window the bookmarklet uses (the real `window` in a browser). */
export interface ZoomPage {
  location: { hostname: string; href: string };
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  performance: { getEntriesByType: (type: string) => readonly { name: string }[] };
  open: (url: string, target: string) => OpenedTab | null;
  alert: (message: string) => void;
  __data__?: unknown;
}

/** A transcript line as it arrives from Zoom, before only its known fields are copied. */
interface RawLine {
  ts: string;
  text: string;
  end_ts?: unknown;
  username?: unknown;
}

/**
 * Read the open recording's transcript and open the Hub's import page with it.
 *
 * Developer note: this function becomes a bookmarklet through `toString()`, so its body may use
 * only its parameters and browser globals. The tab opens before the first `await`, while the
 * click still counts as a user action, or popup blockers would stop it. Only topic, start time,
 * duration and the lines leave Zoom's reply: its signed video URLs and user ids are dropped.
 *
 * @param config Hub URL, handoff settings and texts.
 * @param page The Zoom page's window.
 * @returns Resolves once the import page was opened or a message was shown.
 */
export async function captureZoomTranscript(config: CaptureConfig, page: ZoomPage): Promise<void> {
  const { handoff, messages } = config;
  if (!page.location.hostname.endsWith(handoff.ZOOM_HOST_SUFFIX)) {
    page.alert(messages.notZoom);
    return;
  }
  const tab = page.open("", handoff.NEW_TAB);

  /**
   * Close the waiting tab and tell the user why.
   *
   * @param message The text to show.
   */
  const fail = (message: string) => {
    tab?.close();
    page.alert(message);
  };

  /**
   * @param value Any value.
   * @returns True when it is an object whose keys can be read.
   */
  const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

  /**
   * @param value One entry of Zoom's transcript list.
   * @returns True when it has a time and a text.
   */
  const isLine = (value: unknown): value is RawLine =>
    isObject(value) &&
    "ts" in value &&
    typeof value.ts === "string" &&
    "text" in value &&
    typeof value.text === "string";

  const data = page.__data__;
  let fileId =
    isObject(data) && "fileId" in data && typeof data.fileId === "string" ? data.fileId : "";
  if (!fileId) {
    const entry = page.performance
      .getEntriesByType(handoff.RESOURCE_ENTRY)
      .find((resource) => resource.name.includes(handoff.INFO_PATH));
    fileId = entry?.name.split(handoff.INFO_PATH)[1]?.split(/[?#]/)[0] ?? "";
  }
  if (!fileId) return fail(messages.noId);

  let path = "";
  try {
    path = handoff.INFO_PATH + encodeURIComponent(decodeURIComponent(fileId));
  } catch {
    return fail(messages.noId);
  }
  let info: unknown = null;
  try {
    const response = await page.fetch(new URL(path, page.location.href).href, {
      credentials: handoff.CREDENTIALS,
    });
    if (response.ok) info = await response.json();
  } catch {
    info = null;
  }
  const result = isObject(info) && "result" in info && isObject(info.result) ? info.result : null;
  if (!result) return fail(messages.failed);
  const list: unknown[] =
    "transcriptList" in result && Array.isArray(result.transcriptList) ? result.transcriptList : [];
  const lines = list.filter(isLine).map((line) => ({
    ts: line.ts,
    end_ts: line.end_ts,
    username: line.username,
    text: line.text,
  }));
  if (lines.length === 0) return fail(messages.noTranscript);
  const meet = "meet" in result && isObject(result.meet) ? result.meet : {};
  const slim = {
    result: {
      meet: {
        topic: "topic" in meet ? meet.topic : undefined,
        meetingStartTimeStr: "meetingStartTimeStr" in meet ? meet.meetingStartTimeStr : undefined,
      },
      duration: "duration" in result ? result.duration : undefined,
      transcriptList: lines,
    },
  };

  let encoded = "";
  try {
    const input = new TextEncoder().encode(JSON.stringify(slim));
    const compressed = new ReadableStream<BufferSource>({
      start(controller) {
        controller.enqueue(input);
        controller.close();
      },
    }).pipeThrough(new CompressionStream(handoff.COMPRESSION));
    const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
    let binary = "";
    for (let start = 0; start < bytes.length; start += handoff.BASE64_CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(start, start + handoff.BASE64_CHUNK));
    }
    encoded = btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  } catch {
    return fail(messages.failed);
  }
  const target = `${config.hubUrl}#${handoff.PREFIX}${encoded}`;
  if (target.length > handoff.MAX_URL_CHARS) return fail(messages.tooLong);
  if (tab) tab.location.href = target;
  else page.location.href = target;
}

/**
 * Build the bookmark's address: the capture function, called with its settings and `window`.
 *
 * @param config Hub URL, handoff settings and texts.
 * @returns A `javascript:` URL for a link the user drags to the bookmarks bar.
 */
export function buildBookmarklet(config: CaptureConfig): string {
  const code = `void (${captureZoomTranscript.toString()})(${JSON.stringify(config)}, window)`;
  return `${ZOOM_HANDOFF.SCHEME}${encodeURIComponent(code)}`;
}
