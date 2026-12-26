/**
 * The system status page: a verdict, one row per part of the system and the recovery timeline,
 * driven by the three health endpoints.
 */
import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { HEALTH_STATUS } from "../src/api/generated";
import type { JobsHealth, ServiceHealth } from "../src/api/types";
import { RecoveryTimeline } from "../src/components/status/RecoveryTimeline";
import { ROUTES } from "../src/config/constants";
import { INCIDENT_STEP } from "../src/config/status";
import { EMPTY_TIMELINE } from "../src/lib/incidents";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute, renderWithProviders } from "./render";

const STATUS_PATH = "/status";
const BAD_GATEWAY = 502;
const UNAVAILABLE = 503;
const LABEL = {
  backend: "שרת",
  ai: "שירות AI",
  jobs: "תור העבודות",
  up: "פועל",
  degraded: "עמוס",
  down: "לא זמין",
  unknown: "לא ידוע",
};

const HEALTH: ServiceHealth = {
  status: HEALTH_STATUS.OK,
  boot_id: "boot-a",
  started_at: "2026-12-16T09:00:00Z",
};

const JOBS: JobsHealth = {
  workers_alive: 2,
  queued: 0,
  running: 0,
  oldest_queued_seconds: null,
  recovered_on_startup: 0,
  queue_max: 20,
};

/** Serve the three health endpoints; a number answers with that error status. */
function serveHealth({
  backend = HEALTH,
  ai = HEALTH,
  jobs = JOBS,
}: {
  backend?: ServiceHealth | number;
  ai?: ServiceHealth | number;
  jobs?: JobsHealth;
} = {}) {
  serveFrame();
  const reply = (body: object | number) =>
    typeof body === "number" ? new HttpResponse(null, { status: body }) : HttpResponse.json(body);
  server.use(
    http.get(apiUrl("/health"), () => reply(backend)),
    http.get(apiUrl("/health/ai"), () => reply(ai)),
    http.get(apiUrl("/health/jobs"), () => reply(jobs)),
  );
}

/** The row of one part of the system. */
const tile = (name: string) => screen.findByRole("region", { name });

describe("Status page", () => {
  it("shows every part up and a quiet timeline", async () => {
    serveHealth();
    renderRoute(STATUS_PATH);
    expect(await within(await tile(LABEL.backend)).findByText(LABEL.up)).toBeInTheDocument();
    expect(await within(await tile(LABEL.ai)).findByText(LABEL.up)).toBeInTheDocument();
    expect(await within(await tile(LABEL.jobs)).findByText(LABEL.up)).toBeInTheDocument();
    expect(screen.getByText(/הכל שקט/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("הכל עובד");
  });

  it("offers a clear way back home", async () => {
    serveHealth();
    renderRoute(STATUS_PATH);
    const back = await screen.findByRole("link", { name: "חזרה לדף הבית" });
    expect(back).toHaveAttribute("href", ROUTES.home);
  });

  it("shows the backend down, the rest unknown, and opens an incident", async () => {
    serveHealth({ backend: BAD_GATEWAY });
    renderRoute(STATUS_PATH);
    expect(await within(await tile(LABEL.backend)).findByText(LABEL.down)).toBeInTheDocument();
    expect(within(await tile(LABEL.ai)).getByText(LABEL.unknown)).toBeInTheDocument();
    expect(within(await tile(LABEL.jobs)).getByText(LABEL.unknown)).toBeInTheDocument();
    expect(await screen.findByText("השרת לא עונה")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("חלק מהמערכת לא זמין כרגע");
  });

  it("shows the AI service down while the backend is up", async () => {
    serveHealth({ ai: UNAVAILABLE });
    renderRoute(STATUS_PATH);
    expect(await within(await tile(LABEL.ai)).findByText(LABEL.down)).toBeInTheDocument();
    expect(within(await tile(LABEL.backend)).getByText(LABEL.up)).toBeInTheDocument();
    expect(await screen.findByText("שירות ה-AI לא עונה")).toBeInTheDocument();
  });

  it("shows a full queue with its numbers", async () => {
    serveHealth({ jobs: { ...JOBS, queued: 20, running: 2, oldest_queued_seconds: 12 } });
    renderRoute(STATUS_PATH);
    const queue = await tile(LABEL.jobs);
    expect(await within(queue).findByText(LABEL.degraded)).toBeInTheDocument();
    expect(within(queue).getByText("20/20")).toBeInTheDocument();
    expect(queue).toHaveTextContent("12 שנ׳");
    expect(within(queue).getByText("12")).toHaveClass("kh-num");
    expect(await screen.findByText("התור מלא")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("המערכת עמוסה");
  });

  it("says how often it checks, from the poll interval", async () => {
    serveHealth();
    renderRoute(STATUS_PATH);
    expect(await screen.findByText(/כל 2 שניות/)).toBeInTheDocument();
  });

  it("names two recovered jobs with the Hebrew dual form", () => {
    const at = new Date("2026-12-16T10:00:00Z");
    const step = { kind: INCIDENT_STEP.JOBS_RECOVERED, at, count: 2 };
    const open = { id: 1, steps: [step], closedAt: null };
    renderWithProviders(<RecoveryTimeline timeline={{ ...EMPTY_TIMELINE, open }} />);
    expect(screen.getByText("שתי עבודות שוחזרו")).toBeInTheDocument();
  });

  it("renders inside the HomeSidebar frame and omits developer script commands", async () => {
    serveHealth();
    renderRoute(STATUS_PATH);
    expect(await screen.findByText(/הכל שקט/)).toBeInTheDocument();
    expect(screen.queryByText(/scripts\/check_all\.sh/)).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "ניווט ראשי" });
    expect(within(nav).getByRole("link", { name: "Kitzur Hub" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
  });

  it("explains in plain Hebrew what the current state means and what a student can do", async () => {
    serveHealth({ ai: UNAVAILABLE });
    const first = renderRoute(STATUS_PATH);
    expect(
      await screen.findByText(/אפשר לצפות בהרצאות, במשימות ובחומרים כרגיל/),
    ).toBeInTheDocument();
    first.unmount();

    serveHealth({ backend: BAD_GATEWAY });
    const second = renderRoute(STATUS_PATH);
    expect(await screen.findByText(/המתינו כמה שניות ונסו לרענן/)).toBeInTheDocument();
    second.unmount();

    serveHealth({ jobs: { ...JOBS, queued: 20, running: 2 } });
    const third = renderRoute(STATUS_PATH);
    expect(await screen.findByText(/עשויים להמתין בתור/)).toBeInTheDocument();
    third.unmount();

    serveHealth();
    renderRoute(STATUS_PATH);
    expect(await screen.findByText(/אפשר להעלות הרצאות, לשאול שאלות/)).toBeInTheDocument();
  });
});
