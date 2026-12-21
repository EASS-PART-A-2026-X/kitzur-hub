/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Backend address used by the dev server proxy. Docker builds use nginx instead. */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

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
    // One fixed zone for date tests, the one users and e2e run in: CI machines run in UTC and
    // laptops in Israel, so a day-boundary test could pass on one and fail on the other.
    env: { TZ: "Asia/Jerusalem" },
  },
});
