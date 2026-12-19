/**
 * Capture full-page desktop and phone screenshots for Kitzur Hub routes and
 * emit a compact JSON audit report (console errors, page errors, HTTP >= 400,
 * and horizontal overflow in pixels).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const DESKTOP = { name: "desktop", width: 1440, height: 900 };
const PHONE = { name: "phone", width: 390, height: 844 };
const NAV_TIMEOUT_MS = 15_000;
const SETTLE_MS = 250;
const HTTP_ERROR_MIN = 400;
const LOCALE = "he-IL";
const TIMEZONE = "Asia/Jerusalem";
const COLOR_SCHEME_STORAGE_KEY = "kh.colorScheme";
const LIGHT_THEME = "light";
const EXIT_FAILURE = 1;
const REPORT_FILE = "report.json";
const DEFAULT_ROUTES = ["/", "/courses/1", "/courses/1/lectures", "/courses/1/tasks"];
const DEFAULT_THEMES = ["light", "dark"];
const JSON_INDENT = 2;
// "full" captures the whole scrollable page; "viewport" keeps one screen per PNG.
const CAPTURE_FULL = "full";
const CAPTURE_MODES = [CAPTURE_FULL, "viewport"];

/**
 * Parse CLI arguments into baseUrl, routes, themes, and outDir.
 * @param {string[]} argv Raw process arguments after the script path.
 * @returns {{ baseUrl: string, routes: string[], themes: string[], outDir: string, capture: string, clip: string }}
 */
function parseArgs(argv) {
  const args = {
    baseUrl: "",
    routes: DEFAULT_ROUTES,
    themes: DEFAULT_THEMES,
    outDir: "",
    capture: CAPTURE_FULL,
    clip: "",
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!value) {
      throw new Error(`Missing value for ${flag}`);
    }
    if (flag === "--base-url") {
      args.baseUrl = value.replace(/\/+$/, "");
    } else if (flag === "--routes") {
      args.routes = value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (flag === "--themes") {
      args.themes = value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (flag === "--out") {
      args.outDir = value;
    } else if (flag === "--capture") {
      if (!CAPTURE_MODES.includes(value)) {
        throw new Error(`--capture must be one of ${CAPTURE_MODES.join(", ")}`);
      }
      args.capture = value;
    } else if (flag === "--clip") {
      args.clip = value;
    } else {
      throw new Error(`Unknown flag: ${flag}`);
    }
  }
  if (!args.baseUrl || !args.outDir) {
    throw new Error("--base-url and --out are required");
  }
  return args;
}

/**
 * Turn a route path into a safe filename slug.
 * @param {string} route Route path such as "/courses/1/tasks".
 * @returns {string} Filesystem-safe slug.
 */
function slugForRoute(route) {
  const cleaned = route.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
  return cleaned || "home";
}

/**
 * Capture one route at a given viewport and Mantine color scheme.
 * @param {import("@playwright/test").Browser} browser Launched Chromium instance.
 * @param {{ baseUrl: string, route: string, viewport: { name: string, width: number, height: number }, theme: string, outDir: string }} options Capture parameters.
 * @returns {Promise<object>} Capture metrics and file path.
 */
async function captureOne(browser, options) {
  const { baseUrl, route, viewport, theme, outDir, capture, clip } = options;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: LOCALE,
    timezoneId: TIMEZONE,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  page.on("response", (res) => {
    if (res.status() >= HTTP_ERROR_MIN) {
      failedRequests.push({ status: res.status(), url: res.url() });
    }
  });

  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    { key: COLOR_SCHEME_STORAGE_KEY, value: theme },
  );

  const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
  await page.goto(`${baseUrl}${normalizedRoute}`, {
    waitUntil: "networkidle",
    timeout: NAV_TIMEOUT_MS,
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(SETTLE_MS);

  const horizontalOverflowPx = await page.evaluate(() => {
    return Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
  });
  const appliedTheme = await page.evaluate(() => {
    return document.documentElement.getAttribute("data-mantine-color-scheme") ?? "";
  });

  const file = path.join(outDir, `${slugForRoute(normalizedRoute)}-${viewport.name}-${theme}.png`);
  if (clip) {
    await page.locator(clip).first().screenshot({ path: file });
  } else {
    await page.screenshot({ path: file, fullPage: capture === CAPTURE_FULL });
  }
  await context.close();

  return {
    route: normalizedRoute,
    viewport: viewport.name,
    theme,
    appliedTheme,
    file,
    horizontalOverflowPx,
    consoleErrors,
    pageErrors,
    failedRequests,
  };
}

/**
 * Run all requested captures, write report.json, and print a compact JSON summary.
 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.outDir, { recursive: true });

  const browser = await chromium.launch();
  const captures = [];
  try {
    const phoneTheme = args.themes.includes(LIGHT_THEME) ? LIGHT_THEME : args.themes[0];
    for (const route of args.routes) {
      for (const theme of args.themes) {
        captures.push(
          await captureOne(browser, {
            baseUrl: args.baseUrl,
            route,
            viewport: DESKTOP,
            theme,
            outDir: args.outDir,
            capture: args.capture,
            clip: args.clip,
          }),
        );
      }
      if (phoneTheme) {
        captures.push(
          await captureOne(browser, {
            baseUrl: args.baseUrl,
            route,
            viewport: PHONE,
            theme: phoneTheme,
            outDir: args.outDir,
            capture: args.capture,
            clip: args.clip,
          }),
        );
      }
    }
  } finally {
    await browser.close();
  }

  const failures = captures.filter(
    (entry) =>
      entry.horizontalOverflowPx > 0 ||
      entry.consoleErrors.length > 0 ||
      entry.pageErrors.length > 0 ||
      entry.failedRequests.length > 0,
  );
  const summary = {
    outDir: args.outDir,
    ok: failures.length === 0,
    totalCaptures: captures.length,
    failures: failures.length,
    captures,
  };
  writeFileSync(path.join(args.outDir, REPORT_FILE), JSON.stringify(summary, null, JSON_INDENT));
  process.stdout.write(`${JSON.stringify(summary, null, JSON_INDENT)}\n`);
  if (!summary.ok) {
    process.exitCode = EXIT_FAILURE;
  }
}

await main();
