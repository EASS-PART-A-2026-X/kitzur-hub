/**
 * End-to-end tests in a real browser against the real backend.
 *
 * Default: starts a fresh backend (its own SQLite file) and serves the production
 * build on spare ports. Set E2E_BASE_URL to test an already running stack
 * instead, for example the Docker Compose one at http://localhost:8501.
 */
import { defineConfig, devices } from "@playwright/test";

const DEFAULT_WEB_PORT = 5174;
const DEFAULT_API_PORT = 8010;
const DEFAULT_AI_PORT = 8011;
/** Parallel workers across tests: 4 on CI runners, 6 locally, without overloading SQLite. */
const CI_WORKERS = 4;
const LOCAL_WORKERS = 6;
const DEFAULT_WORKERS = process.env.CI ? CI_WORKERS : LOCAL_WORKERS;
/** Milliseconds to wait for backend/AI startup on cold CI runners. */
const SERVER_TIMEOUT_MS = 120_000;
/** Fail fast on missing/renamed selectors instead of hanging for the full 30s test timeout. */
const ACTION_TIMEOUT_MS = 10_000;

const webPort = Number(process.env.E2E_WEB_PORT ?? DEFAULT_WEB_PORT);
const apiPort = Number(process.env.E2E_API_PORT ?? DEFAULT_API_PORT);
const aiPort = Number(process.env.E2E_AI_PORT ?? DEFAULT_AI_PORT);
const dbPath = process.env.E2E_DB_PATH ?? "data/e2e.db";
const workers = Number(process.env.E2E_WORKERS ?? DEFAULT_WORKERS);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${webPort}`;

const CHROMIUM_USE = {
  ...devices["Desktop Chrome"],
  // Every host but this machine fails to resolve, so no test reaches the network (hard rule 6).
  launchOptions: {
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  },
};

export default defineConfig({
  testDir: "e2e",
  // Tests isolate their own courses and share read-only seed state prepared by the setup project.
  fullyParallel: true,
  workers,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    actionTimeout: ACTION_TIMEOUT_MS,
    // Animations and smooth scrolls finish at once, so no assertion races a transition.
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
      use: CHROMIUM_USE,
    },
    {
      name: "chromium",
      dependencies: ["setup"],
      testIgnore: /.*\.setup\.ts/,
      use: CHROMIUM_USE,
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: `uv run fastapi run --port ${aiPort}`,
          cwd: "../ai-service",
          env: { AI_MODEL: "test", PYDANTIC_AI_NO_BANNER: "1" },
          url: `http://127.0.0.1:${aiPort}/health`,
          reuseExistingServer: false,
          timeout: SERVER_TIMEOUT_MS,
        },
        {
          // A new database file per run, so every run starts from the seed.
          command: `rm -f ${dbPath} && uv run fastapi run --port ${apiPort}`,
          cwd: "../backend",
          env: {
            DATABASE_URL: `sqlite:///./${dbPath}`,
            AI_SERVICE_URL: `http://127.0.0.1:${aiPort}`,
            JOB_POLL_SECONDS: "0.05",
            JOB_WORKERS: String(workers),
          },
          url: `http://localhost:${apiPort}/health`,
          reuseExistingServer: false,
          timeout: SERVER_TIMEOUT_MS,
        },
        {
          // The built app, not the dev server: that one sends every module as its own request, and a
          // fresh browser per test loads them all again, which made the suite almost twice as slow.
          command: `npx vite build && npx vite preview --port ${webPort} --strictPort`,
          env: { BACKEND_URL: `http://localhost:${apiPort}` },
          url: baseURL,
          reuseExistingServer: false,
        },
      ],
});
