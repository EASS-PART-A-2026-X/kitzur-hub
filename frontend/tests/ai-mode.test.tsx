/**
 * The AI mode switch in the side column footer: status, switching, the demo-only server and an outage.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { AIMODE } from "../src/api/generated";
import type { AIModeUpdate } from "../src/api/types";
import { OFFLINE_WITH_KEY, serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

// The recheck after an outage runs at test speed.
vi.mock("../src/config/aiMode", async (original) => ({
  ...(await original<typeof import("../src/config/aiMode")>()),
  AI_MODE_RECHECK_MS: 20,
}));

/** The switch, once the mode has loaded. */
const modeSwitch = () => screen.findByRole("switch", { name: "AI חי" });

describe("AI mode switch", () => {
  it("shows the offline demo and switches to live AI in one click", async () => {
    const sent: AIModeUpdate[] = [];
    let status = OFFLINE_WITH_KEY;
    serveFrame();
    server.use(
      http.get(apiUrl("/ai/mode"), () => HttpResponse.json(status)),
      http.put(apiUrl("/ai/mode"), async ({ request }) => {
        const body = (await request.json()) as AIModeUpdate;
        sent.push(body);
        status = { ...status, mode: body.mode };
        return HttpResponse.json(status);
      }),
    );
    renderRoute("/courses/1");
    const toggle = await modeSwitch();
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("הדגמה אופליין")).toBeInTheDocument();
    await userEvent.click(toggle);
    await waitFor(() => expect(sent).toEqual([{ mode: AIMODE.LIVE }]));
    expect(await modeSwitch()).toBeChecked();
  });

  it("says the answers are samples, with no switch, when only the demo can run", async () => {
    serveFrame({ aiMode: { ...OFFLINE_WITH_KEY, can_go_live: false, live_model: null } });
    renderRoute("/");
    expect(await screen.findByText("מצב הדגמה: התשובות הן דוגמאות.")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("OPENROUTER");
  });

  it("stays quiet in the side column when the AI service is down", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/ai/mode"), () => new HttpResponse(null, { status: 503 })));
    renderRoute("/courses/1");
    const nav = await screen.findByRole("navigation", { name: "הקורס" });
    expect(
      await within(nav).findByText("שירות ה-AI לא זמין כרגע", {}, { timeout: 4000 }),
    ).toBeVisible();
    expect(within(nav).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "מצב המערכת" })).toBeInTheDocument();
  });

  it("recovers by itself once the AI service is back", async () => {
    let down = true;
    serveFrame();
    server.use(
      http.get(apiUrl("/ai/mode"), () =>
        down ? new HttpResponse(null, { status: 503 }) : HttpResponse.json(OFFLINE_WITH_KEY),
      ),
    );
    renderRoute("/");
    await screen.findByText("שירות ה-AI לא זמין כרגע", {}, { timeout: 4000 });
    down = false;
    expect(
      await screen.findByRole("switch", { name: "AI חי" }, { timeout: 4000 }),
    ).toBeInTheDocument();
  });
});
