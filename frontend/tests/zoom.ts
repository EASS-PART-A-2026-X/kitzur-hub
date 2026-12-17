/**
 * A fake Zoom recording page for the bookmarklet tests, and the play-info reply it serves.
 */
import type { ZoomPage } from "../src/lib/zoomBookmarklet";

/** A play-info reply with the fields the bookmarklet must drop (signed URL, user ids). */
export const ZOOM_INFO = {
  result: {
    meet: { topic: "EASS שיעור 3", meetingStartTimeStr: "Dec 14, 2026 05:00 PM" },
    duration: 3600,
    viewMp4Url: "https://ssrweb.zoom.us/replay/secret.mp4?sig=1",
    transcriptList: [
      {
        ts: "00:00:01.000",
        end_ts: "00:00:04.000",
        username: "Lecturer",
        userId: "U1",
        text: "שלום לכולם",
      },
      {
        ts: "00:00:05.000",
        end_ts: "00:00:09.000",
        username: "Student",
        userId: "U2",
        text: "מה עם PATCH?",
      },
    ],
  },
};

/** How the fake page is set up. */
interface FakeOptions {
  host?: string;
  data?: unknown;
  entries?: { name: string }[];
  blocked?: boolean;
  status?: number;
  body?: unknown;
}

/**
 * Build a fake Zoom page and record what the bookmarklet does on it.
 *
 * @param options Host, page data, request log, popup blocking and the play-info reply.
 * @returns The page, its opened tab, alerts and requested URLs.
 */
export function fakeZoomPage(options: FakeOptions) {
  const alerts: string[] = [];
  const requests: string[] = [];
  const tab = { location: { href: "" }, close: () => {} };
  const page: ZoomPage = {
    location: {
      hostname: options.host ?? "hit-ac-il.zoom.us",
      href: "https://hit-ac-il.zoom.us/rec/play/abc",
    },
    __data__: options.data,
    performance: { getEntriesByType: () => options.entries ?? [] },
    open: () => (options.blocked ? null : tab),
    alert: (message) => alerts.push(message),
    fetch: async (url) => {
      requests.push(url);
      const body = JSON.stringify(options.body ?? ZOOM_INFO);
      return new Response(body, { status: options.status ?? 200 });
    },
  };
  return { page, tab, alerts, requests };
}
