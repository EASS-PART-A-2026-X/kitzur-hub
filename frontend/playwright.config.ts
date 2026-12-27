/**
 * End-to-end tests in a real browser against the real backend.
 *
 * Default: starts a fresh backend (its own SQLite file) and serves the production
 * build on spare ports. Set E2E_BASE_URL to test an already running stack
 * instead, for example the Docker Compose one at http://localhost:8501.
 */
import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 5174;
const API_PORT = 8010;
const AI_PORT = 8011;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "e2e",
  // The tests share one backend database, so they run one at a time.
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    // Fail fast on missing/renamed selectors instead of hanging for the full 30s test timeout.
    actionTimeout: 10_000,
    // Animations and smooth scrolls finish at once, so no assertion races a transition.
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Every host but this machine fails to resolve, so no test reaches the network (hard rule 6).
        launchOptions: {
          args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
        },
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: `uv run fastapi run --port ${AI_PORT}`,
          cwd: "../ai-service",
          env: { AI_MODEL: "test" },
          url: `http://127.0.0.1:${AI_PORT}/health`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          // A new database file per run, so every run starts from the seed.
          command: `rm -f data/e2e.db && uv run fastapi run --port ${API_PORT}`,
          cwd: "../backend",
          env: {
            DATABASE_URL: "sqlite:///./data/e2e.db",
            AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}`,
          },
          url: `http://localhost:${API_PORT}/health`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          // The built app, not the dev server: that one sends every module as its own request, and a
          // fresh browser per test loads them all again, which made the suite almost twice as slow.
          command: `npx vite build && npx vite preview --port ${WEB_PORT} --strictPort`,
          env: { BACKEND_URL: `http://localhost:${API_PORT}` },
          url: baseURL,
          reuseExistingServer: false,
        },
      ],
});
