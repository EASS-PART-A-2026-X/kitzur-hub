/**
 * Every route sets its own Hebrew browser-tab title through the shared page-title hook.
 */
import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { HEALTH_STATUS } from "../src/api/generated";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const APP = "Kitzur Hub";

describe("Browser-tab page titles", () => {
  it("sets the title on Home, Status, Zoom import and top-level not-found", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/health"), () =>
        HttpResponse.json({
          status: HEALTH_STATUS.OK,
          boot_id: "b1",
          started_at: "2026-12-16T09:00:00Z",
        }),
      ),
      http.get(apiUrl("/health/ai"), () =>
        HttpResponse.json({
          status: HEALTH_STATUS.OK,
          boot_id: "b1",
          started_at: "2026-12-16T09:00:00Z",
        }),
      ),
      http.get(apiUrl("/health/jobs"), () =>
        HttpResponse.json({
          workers_alive: 1,
          queued: 0,
          running: 0,
          oldest_queued_seconds: null,
          recovered_on_startup: 0,
          queue_max: 20,
        }),
      ),
    );

    const { router } = renderRoute(ROUTES.home);
    await screen.findByRole("heading", { level: 1, name: "הקורסים שלי" });
    expect(document.title).toBe(`הקורסים שלי · ${APP}`);

    await router.navigate(ROUTES.status);
    await screen.findByRole("heading", { level: 1, name: "מצב המערכת" });
    expect(document.title).toBe(`מצב המערכת · ${APP}`);

    await router.navigate(ROUTES.zoomImport);
    await screen.findByRole("heading", { level: 1, name: "ייבוא תמלולים מ-Zoom" });
    expect(document.title).toBe(`ייבוא תמלולים מ-Zoom · ${APP}`);

    await router.navigate("/no/such/page");
    await screen.findByRole("heading", { level: 1, name: "העמוד לא נמצא" });
    expect(document.title).toBe(`העמוד לא נמצא · ${APP}`);
  });

  it("sets '<page> · <course> · Kitzur Hub' across course pages", async () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
      http.get(apiUrl(`/courses/${COURSE.id}/practice/summary`), () =>
        HttpResponse.json({ questions: 0, answered: 0, correct: 0 }),
      ),
      http.get(apiUrl(`/lectures/${LECTURE.id}`), () => HttpResponse.json(LECTURE_DETAIL)),
    );

    const { router } = renderRoute(ROUTES.course(COURSE.id));
    await screen.findByRole("heading", { level: 1, name: COURSE.name });
    expect(document.title).toBe(`ראשי · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.section(COURSE.id, "ask"));
    await screen.findByRole("heading", { level: 1, name: "יש לי שאלה" });
    expect(document.title).toBe(`יש לי שאלה · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.section(COURSE.id, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    expect(document.title).toBe(`המשימות שלי · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.section(COURSE.id, "materials"));
    await screen.findByRole("heading", { level: 1, name: "חומרי הקורס" });
    expect(document.title).toBe(`חומרי הקורס · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.section(COURSE.id, "practice"));
    await screen.findByRole("heading", { level: 1, name: "תרגול" });
    expect(document.title).toBe(`תרגול · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.section(COURSE.id, "exams"));
    await screen.findByRole("heading", { level: 1, name: "הכנה למבחן" });
    expect(document.title).toBe(`הכנה למבחן · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.lectures(COURSE.id));
    await screen.findByRole("heading", { level: 1, name: "הרצאות" });
    expect(document.title).toBe(`הרצאות · ${COURSE.name} · ${APP}`);

    await router.navigate(ROUTES.lecture(COURSE.id, LECTURE.id));
    await waitFor(() =>
      expect(document.title).toBe(`${LECTURE_DETAIL.title} · ${COURSE.name} · ${APP}`),
    );

    await router.navigate(`/courses/${COURSE.id}/unknown-subpage`);
    await screen.findByRole("heading", { level: 1, name: "העמוד לא נמצא" });
    expect(document.title).toBe(`העמוד לא נמצא · ${COURSE.name} · ${APP}`);
  });
});
