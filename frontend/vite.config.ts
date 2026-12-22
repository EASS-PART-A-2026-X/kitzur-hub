/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Backend address used by the dev server proxy. Docker builds use nginx instead. */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";
/** Path segment of installed packages, whose stack frames test output leaves out. */
const DEPENDENCY_DIR = "/node_modules/";
/**
 * Limit for one unit test. "asks before re-extracting" takes 0.9 s on a laptop but 2.6 and 3.8 s in
 * passing CI runs, and hit Vitest's default 5 s on a slow runner (5.1 s, CI run 51031430990).
 */
const TEST_TIMEOUT_MS = 15_000;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The browser only ever calls /api on its own origin, so no CORS is needed.
    // The prefix is stripped because backend routes have none.
    proxy: {
      "/api": {
        target: BACKEND_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    css: false,
    testTimeout: TEST_TIMEOUT_MS,
    // One fixed zone for date tests, the one users and e2e run in: CI machines run in UTC and
    // laptops in Israel, so a day-boundary test could pass on one and fail on the other.
    env: { TZ: "Asia/Jerusalem" },
    // Stack frames inside node_modules (Testing Library's waitFor, React internals) say nothing
    // about the failing test and repeat for every failure; only the repository's own frames print.
    onStackTrace: (_error, frame) => !frame.file.includes(DEPENDENCY_DIR),
  },
});
