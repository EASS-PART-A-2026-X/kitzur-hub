/**
 * The Zoom bookmarklet and the import page's decoder: what leaves Zoom, and that it arrives intact.
 */
import { describe, expect, it } from "vitest";
import { ROUTES, TRANSCRIPT_EXTENSIONS } from "../src/config/constants";
import { ZOOM_HANDOFF } from "../src/config/zoomHandoff";
import {
  buildBookmarklet,
  type CaptureConfig,
  captureZoomTranscript,
  type ZoomPage,
} from "../src/lib/zoomBookmarklet";
import { decodeHandoff, transcriptFile } from "../src/lib/zoomHandoff";
import { fakeZoomPage, ZOOM_INFO } from "./zoom";

const CONFIG: CaptureConfig = {
  hubUrl: `http://localhost:3000${ROUTES.zoomImport}`,
  handoff: ZOOM_HANDOFF,
  messages: { notZoom: "NZ", noId: "NI", failed: "F", noTranscript: "NT", tooLong: "TL" },
};

describe("Zoom bookmarklet", () => {
  it("sends only the transcript fields, and the import page decodes them intact", async () => {
    const zoom = fakeZoomPage({ data: { fileId: "ab%2Bc=" } });
    await captureZoomTranscript(CONFIG, zoom.page);
    expect(zoom.alerts).toEqual([]);
    expect(zoom.requests).toEqual([
      "https://hit-ac-il.zoom.us/nws/recording/1.0/play/info/ab%2Bc%3D",
    ]);
    const url = new URL(zoom.tab.location.href);
    expect(url.pathname).toBe(ROUTES.zoomImport);
    const transcript = await decodeHandoff(url.hash);
    expect(transcript?.result.meet.topic).toBe(ZOOM_INFO.result.meet.topic);
    expect(transcript?.result.transcriptList.map((line) => line.text)).toEqual(
      ZOOM_INFO.result.transcriptList.map((line) => line.text),
    );
    const sent = JSON.stringify(transcript);
    expect(sent).not.toContain("https://");
    expect(sent).not.toContain("userId");
  });

  it("finds the recording id in the page's requests when the page data lacks it", async () => {
    const zoom = fakeZoomPage({
      entries: [{ name: "https://hit-ac-il.zoom.us/nws/recording/1.0/play/info/XYZ?_x=1" }],
      blocked: true,
    });
    await captureZoomTranscript(CONFIG, zoom.page);
    expect(zoom.requests).toEqual(["https://hit-ac-il.zoom.us/nws/recording/1.0/play/info/XYZ"]);
    expect(zoom.page.location.href).toContain(`#${ZOOM_HANDOFF.PREFIX}`);
  });

  it.each([
    ["a page outside Zoom", { host: "example.com" }, "NZ"],
    ["no recording id", {}, "NI"],
    ["a refused request", { data: { fileId: "a" }, status: 401 }, "F"],
    ["no transcript", { data: { fileId: "a" }, body: { result: { meet: {} } } }, "NT"],
  ])("explains %s and opens nothing", async (_case, options, message) => {
    const zoom = fakeZoomPage(options);
    await captureZoomTranscript(CONFIG, zoom.page);
    expect(zoom.alerts).toEqual([message]);
    expect(zoom.tab.location.href).toBe("");
  });

  it("builds a bookmark that runs the same capture with its settings", async () => {
    const href = buildBookmarklet(CONFIG);
    expect(href.startsWith(ZOOM_HANDOFF.SCHEME)).toBe(true);
    const code = decodeURIComponent(href.slice(ZOOM_HANDOFF.SCHEME.length));
    const zoom = fakeZoomPage({ data: { fileId: "a" } });
    // The bookmark discards the promise with `void`; the test keeps it to wait for the capture.
    const call = code.replace(/^void /, "");
    const run = new Function("window", `return ${call}`) as (page: ZoomPage) => Promise<void>;
    await run(zoom.page);
    expect(zoom.tab.location.href).toContain(CONFIG.hubUrl);
  });
});

/**
 * Encode a one-line transcript the way the bookmarklet does.
 *
 * @param result Fields to add to the reply's `result`.
 * @returns The URL fragment.
 */
async function fragmentOf(result: Record<string, unknown>): Promise<string> {
  const json = JSON.stringify({
    result: { ...result, transcriptList: [{ ts: "00:00:01", text: "x" }] },
  });
  const gzip = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(json));
      controller.close();
    },
  }).pipeThrough(new CompressionStream(ZOOM_HANDOFF.COMPRESSION));
  const bytes = new Uint8Array(await new Response(gzip).arrayBuffer());
  const base64url = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return `#${ZOOM_HANDOFF.PREFIX}${base64url}`;
}

describe("Zoom handoff decoder", () => {
  it.each(["", "#v2.abc", "#v1.!!!", "#v1.aGVsbG8", "#v1."])("rejects %j", async (fragment) => {
    expect(await decodeHandoff(fragment)).toBeNull();
  });

  it.each([{ topic: { a: 1 } }, { topic: 7 }, { meetingStartTimeStr: [] }])(
    "rejects a transcript whose meeting fields have the wrong type: %j",
    async (meet) => {
      expect(await decodeHandoff(await fragmentOf({ meet }))).toBeNull();
    },
  );

  it("accepts a transcript whose meeting fields are null", async () => {
    const meet = { topic: null, meetingStartTimeStr: null };
    const transcript = await decodeHandoff(await fragmentOf({ meet, duration: null }));
    expect(transcript?.result.transcriptList).toHaveLength(1);
  });

  it("names the uploaded file after the topic, in a format the import endpoint accepts", () => {
    const line = { ts: "00:00:01", text: "שלום" };
    const named = transcriptFile({
      result: { meet: { topic: 'EASS: שיעור 3/4 "HTTP"' }, transcriptList: [line] },
    });
    expect(named.name).toBe("EASS_ שיעור 3_4 _HTTP_.json");
    const untitled = transcriptFile({ result: { meet: {}, transcriptList: [line] } });
    expect(untitled.name).toBe(`${ZOOM_HANDOFF.FALLBACK_NAME}${ZOOM_HANDOFF.FILE_EXTENSION}`);
    expect(TRANSCRIPT_EXTENSIONS).toContain(ZOOM_HANDOFF.FILE_EXTENSION);
  });
});
