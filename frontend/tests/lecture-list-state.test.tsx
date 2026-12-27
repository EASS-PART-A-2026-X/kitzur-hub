/**
 * The lecture list while a summary is written, and naming a lecture right after its import.
 */
import { notifications } from "@mantine/notifications";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, Lecture } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { SUMMARY_JOBS_POLL_MS } from "../src/config/lectures";
import { LECTURE } from "./fixtures";
import { analyzeJob } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const ZOOM_FILE = "GMT20261101-080000_Recording.transcript.vtt";
const IMPORTED: Lecture = { ...LECTURE, title: "הרצאה 1.11.2026", held_on: "2026-11-01" };

/** Toasts live outside React, so they would show up in the next test. */
afterEach(() => {
  notifications.clean();
  vi.useRealTimers();
});

/**
 * Serve the course's lectures and jobs from state a test can change.
 *
 * @param state What the server holds.
 */
function serveList(state: { lectures: Lecture[]; jobs: Job[] }) {
  serveFrame();
  server.use(
    http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json(state.lectures)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json(state.jobs)),
  );
}

describe("Summary state on the lecture list", () => {
  it("shows a running summary and updates by itself when it finishes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { lectures: [LECTURE], jobs: [analyzeJob({ status: "running" })] };
    serveList(state);
    renderRoute(ROUTES.lectures(1));
    expect(await screen.findByText("בתהליך סיכום")).toBeInTheDocument();
    expect(screen.queryByText("טרם סוכמה")).toBeNull();
    state.lectures = [{ ...LECTURE, analyzed: true }];
    state.jobs = [analyzeJob({ status: "done" })];
    await act(() => vi.advanceTimersByTimeAsync(SUMMARY_JOBS_POLL_MS));
    expect(await screen.findByText("סוכמה")).toBeInTheDocument();
  });

  it("refetches once for a summary that finished before the list opened", async () => {
    const state = { lectures: [LECTURE], jobs: [analyzeJob({ status: "done" })] };
    serveList(state);
    let reads = 0;
    server.use(
      http.get(apiUrl("/courses/1/lectures"), () => {
        reads += 1;
        return HttpResponse.json([{ ...LECTURE, analyzed: reads > 1 }]);
      }),
    );
    renderRoute(ROUTES.lectures(1));
    expect(await screen.findByText("סוכמה")).toBeInTheDocument();
    expect(reads).toBe(2);
  });
});

describe("Naming an imported lecture", () => {
  it("offers the title and date in the upload row, guards them, and saves them", async () => {
    let sent: unknown = null;
    serveList({ lectures: [], jobs: [] });
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () =>
        HttpResponse.json(IMPORTED, { status: 201 }),
      ),
      http.patch(apiUrl("/lectures/5"), async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ ...IMPORTED, title: "גרפים" });
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "הוספת הרצאה" });
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input in the dialog");
    await userEvent.upload(input, new File(["WEBVTT"], ZOOM_FILE, { type: "text/vtt" }));

    const form = await within(dialog).findByRole("form", { name: /1\.11\.2026/ });
    const title = within(form).getByRole("textbox", { name: "כותרת" });
    const save = within(form).getByRole("button", { name: "שמירת הפרטים" });
    expect(title).toHaveValue(IMPORTED.title);
    expect(within(form).getByLabelText("תאריך ההרצאה")).toHaveValue("2026-11-01");
    expect(save).toBeDisabled();

    await userEvent.clear(title);
    await userEvent.type(title, "גרפים");
    await userEvent.keyboard("{Escape}");
    const question = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(question).getAllByRole("button")[0]);
    await userEvent.click(save);
    expect(await within(dialog).findByText(/יובא: "גרפים"/)).toBeInTheDocument();
    expect(sent).toEqual({ title: "גרפים", held_on: "2026-11-01" });
    await waitFor(() => expect(save).toBeDisabled());
  });
});
