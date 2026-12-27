/**
 * Outages a user can meet: a stopped backend, a restart, and an AI service that is down.
 */
import { expect, test } from "@playwright/test";
import { BAD_GATEWAY, UNAVAILABLE } from "./http";

const NEW_BOOT = "e2e-restarted-boot";
/** What the faked /api/health answers in the status page test. */
const FAKE_BACKEND = { UP: "up", DOWN: "down", RESTARTED: "restarted" } as const;
type FakeBackend = (typeof FAKE_BACKEND)[keyof typeof FAKE_BACKEND];

test("the status page turns red when the backend stops answering and green after a restart", async ({
  page,
}) => {
  let backend: FakeBackend = FAKE_BACKEND.UP;
  await page.route("**/api/health", async (route) => {
    if (backend === FAKE_BACKEND.DOWN) {
      return route.fulfill({ status: BAD_GATEWAY, contentType: "text/html", body: "<html/>" });
    }
    const response = await route.fetch();
    const body = await response.json();
    return route.fulfill({
      response,
      json: backend === FAKE_BACKEND.RESTARTED ? { ...body, boot_id: NEW_BOOT } : body,
    });
  });
  await page.goto("/status");
  const tile = page.getByRole("region", { name: "שרת" });
  await expect(tile.getByText("פועל")).toBeVisible();

  backend = FAKE_BACKEND.DOWN;
  await expect(tile.getByText("לא זמין")).toBeVisible();
  await expect(page.getByText("השרת לא עונה", { exact: true })).toBeVisible();
  await expect(tile.getByText("לא זמין")).toHaveCSS("color", "rgb(181, 56, 38)"); // --kh-error, light scheme
  await expect(page.getByRole("status")).toHaveText("חלק מהמערכת לא זמין כרגע");

  backend = FAKE_BACKEND.RESTARTED;
  await expect(page.getByText("השרת הופעל מחדש")).toBeVisible();
  await expect(page.getByText("הכל תקין")).toBeVisible();
  await expect(tile.getByText("פועל")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("הכל עובד");
});

test("a stopped backend behind the proxy shows the friendly message and a retry", async ({
  page,
}) => {
  // Match request paths, not Vite's own /src/api/ modules.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.fulfill({ status: BAD_GATEWAY, contentType: "text/html", body: "<html/>" }),
  );
  await page.goto("/");
  await expect(page.getByText("אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב.")).toBeVisible();
  await expect(page.getByRole("button", { name: "נסו שוב" })).toBeVisible();
});

test("an AI outage on a question shows the AI unavailable message", async ({ page }) => {
  await page.route("**/api/courses/*/ask", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: UNAVAILABLE, json: { detail: "AI service unavailable" } })
      : route.continue(),
  );
  await page.goto("/courses/1/ask");
  await page.getByLabel(/השאלה שלכם/).fill("מה זה REST?");
  await page.getByRole("button", { name: "שליחה" }).click();
  await expect(page.getByText("שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר.")).toBeVisible();
});
