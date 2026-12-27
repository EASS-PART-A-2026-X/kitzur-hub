/**
 * Exam cover page, focus mode, solved-on-paper tracking and reachable stimuli:
 * facts/rules/time-up policy before starting, direct redirect for an active attempt, hiding
 * course chrome during an active attempt and restoring it on results, paper-done toggles
 * persisted in localStorage, and sticky/collapsible part stimuli.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import he from "../src/i18n/locales/he";
import {
  EXAM_Q1,
  EXAM_Q2,
  inProgressAttempt,
  MOCK_EXAM_PUBLIC,
  MOCK_EXAM_SUMMARY,
  PARTIAL_EXAM_SUMMARY,
} from "./mockExamFixtures";
import { serveMockExamAttempt, serveMockExamHub } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const START = he.exams.mock.cover.startAction;
const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";

afterEach(() => window.localStorage.clear());

describe("Exam cover page and focus mode", () => {
  it("shows exam name, time, question count, points, rules and time-up policy before starting", async () => {
    const calls = serveMockExamHub([{ ...MOCK_EXAM_SUMMARY }]);
    renderRoute("/courses/1/exams/50");

    expect(
      await screen.findByRole("heading", { level: 1, name: "מבחן לדוגמה #1" }),
    ).toBeInTheDocument();
    expect(screen.getByText("90 דק׳")).toBeInTheDocument();
    expect(screen.getByText("שתי שאלות")).toBeInTheDocument();
    expect(screen.getByText("ציון מרבי 100")).toBeInTheDocument();
    expect(screen.getByText("סה״כ 105 נק׳")).toBeInTheDocument();
    expect(screen.getByText("חומר פתוח")).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("Allowed: basic calculator")).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("שאלה 2: עונים על 2 מתוך 3 סעיפים")).toBeInTheDocument();
    expect(screen.getByText(/נפתרים על דף ונבדקים מול הפתרון/)).toBeInTheDocument();
    expect(screen.getByText(/המבחן לא ננעל ולא מוגש אוטומטית/)).toBeInTheDocument();
    expect(calls.starts).toEqual([]);
  });

  it("opens an already in-progress attempt directly when visiting the cover URL", async () => {
    const calls = serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY }]);
    server.use(
      http.get(apiUrl("/mock-exam-attempts/91"), () =>
        HttpResponse.json(inProgressAttempt({ id: 91, mock_exam_id: 51 })),
      ),
    );
    const { router } = renderRoute("/courses/1/exams/51");

    expect(await screen.findByRole("timer", { name: "זמן שנותר" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/1/exams/51/attempts/91");
    expect(calls.starts).toEqual([]);
  });

  it("offers no start before the exam list tells whether an attempt is running", async () => {
    const calls = serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY }]);
    let reads = 0;
    server.use(
      http.get(apiUrl("/courses/1/mock-exams"), () => {
        reads += 1;
        if (reads === 1) return HttpResponse.json({ detail: "busy" }, { status: 429 });
        return HttpResponse.json([PARTIAL_EXAM_SUMMARY]);
      }),
      http.get(apiUrl("/mock-exam-attempts/91"), () =>
        HttpResponse.json(inProgressAttempt({ id: 91, mock_exam_id: 51 })),
      ),
    );
    renderRoute("/courses/1/exams/51");

    const retry = await screen.findByRole("button", { name: he.common.retry });
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    await userEvent.click(retry);
    expect(await screen.findByRole("timer", { name: "זמן שנותר" })).toBeInTheDocument();
    expect(calls.starts).toEqual([]);
  });

  it("waits for a slow exam list before showing the cover", async () => {
    serveMockExamHub([{ ...MOCK_EXAM_SUMMARY }]);
    const list: { send: () => void } = { send: () => undefined };
    const held = new Promise<void>((resolve) => {
      list.send = resolve;
    });
    let examRead = false;
    server.use(
      http.get(apiUrl("/courses/1/mock-exams"), async () => {
        await held;
        return HttpResponse.json([MOCK_EXAM_SUMMARY]);
      }),
      http.get(apiUrl("/mock-exams/50"), () => {
        examRead = true;
        return HttpResponse.json(MOCK_EXAM_PUBLIC);
      }),
    );
    renderRoute("/courses/1/exams/50");

    await waitFor(() => expect(examRead).toBe(true));
    // The page title follows the loaded exam, so the cover had everything but the list.
    await waitFor(() => expect(document.title).toContain(MOCK_EXAM_PUBLIC.title));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    list.send();
    expect(await screen.findByRole("button", { name: START })).toBeEnabled();
  });

  it("never puts another course's exam in the page title", async () => {
    serveMockExamAttempt(inProgressAttempt());
    server.use(
      http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json([])),
      http.get(apiUrl("/mock-exams/50"), () =>
        HttpResponse.json({ ...MOCK_EXAM_PUBLIC, course_id: 2 }),
      ),
    );
    const titles: string[] = [];
    const watcher = new MutationObserver(() => titles.push(document.title));
    watcher.observe(document.head, { childList: true, subtree: true, characterData: true });
    renderRoute("/courses/1/exams/50");
    await screen.findByRole("heading", { name: "העמוד לא נמצא" });
    await waitFor(() => expect(document.title).toContain("העמוד לא נמצא"));
    watcher.disconnect();
    expect(titles.filter((title) => title.includes(MOCK_EXAM_PUBLIC.title))).toEqual([]);
  });

  it("hides the course sidebar in focus mode and restores it on results", async () => {
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);

    expect(await screen.findByRole("timer", { name: "זמן שנותר" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "הקורס" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "נתיב ניווט" })).toBeNull();

    const exitLink = screen.getByRole("link", { name: "יציאה למבחנים" });
    expect(exitLink).toHaveAttribute("href", "/courses/1/exams");
    expect(
      screen.getByText("התשובות נשמרות, אבל השעון ממשיך לרוץ גם אחרי היציאה"),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    await screen.findByTestId("exam-score");
    await waitFor(() =>
      expect(screen.getByRole("navigation", { name: "הקורס" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("navigation", { name: "נתיב ניווט" })).toBeInTheDocument();
  });
});

describe("Solved on paper and reachable stimuli", () => {
  it("marks rubric parts as solved on paper, updates progress and submit dialog, persists across reload, and excludes them from submit", async () => {
    const paperOnly = {
      ...EXAM_Q1,
      id: 202,
      position: 3,
      parts: [
        { id: "r3", label: "א", prompt: "הוכחה", points: 50, answer_type: "rubric" as const },
      ],
    };
    const calls = serveMockExamAttempt(
      inProgressAttempt({
        exam: { ...MOCK_EXAM_PUBLIC, questions: [EXAM_Q2, paperOnly] },
      }),
    );
    const first = renderRoute(ATTEMPT_ROUTE);

    await screen.findByRole("region", { name: "שאלה 2" });
    await userEvent.click(screen.getByRole("button", { name: "לא" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "פתרתי על דף" }));
    expect(screen.getByText("עונים על 2 מתוך 3 סעיפים · נענו 2")).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "שאלות המבחן" });
    expect(within(nav).getByRole("button", { name: "שאלה 2, נענתה" })).toHaveAttribute(
      "data-done",
      "true",
    );

    await userEvent.click(within(nav).getByRole("button", { name: "שאלה 3" }));
    expect(within(nav).getByRole("button", { name: "שאלה 3" })).not.toHaveAttribute("data-done");
    await userEvent.click(screen.getByRole("checkbox", { name: "פתרתי על דף" }));
    expect(within(nav).getByRole("button", { name: "שאלה 3, נענתה" })).toHaveAttribute(
      "data-done",
      "true",
    );

    // Reload preserves paperDone in browser draft storage, and the open question.
    first.unmount();
    renderRoute(ATTEMPT_ROUTE);
    await screen.findByRole("region", { name: "שאלה 3" });
    expect(screen.getByRole("checkbox", { name: "פתרתי על דף" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2, נענתה" }));
    expect(screen.getByRole("checkbox", { name: "פתרתי על דף" })).toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    const items = within(dialog).getAllByRole("listitem");
    expect(items[0]).toHaveAttribute("data-complete", "true");
    expect(items[0]).toHaveTextContent("שאלה 2: נענו 2 מתוך 2");
    expect(items[1]).toHaveAttribute("data-complete", "true");
    expect(items[1]).toHaveTextContent("שאלה 3: נענו 1 מתוך 1");

    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));
    await waitFor(() => expect(calls.submits).toHaveLength(1));
    expect(calls.submits[0].answers).toEqual({
      102: [{ answer_type: "choice", part_id: "q2b", chosen_index: 1 }],
    });
  });

  it("keeps graphs and tables reachable in a sticky split and collapsible part toggle", async () => {
    const graphQ = {
      ...EXAM_Q1,
      stimuli: [
        {
          kind: "graph" as const,
          id: "g1",
          title: "גרף קלט",
          directed: false,
          nodes: [
            { id: "A", label: "A", x: 20, y: 50 },
            { id: "B", label: "B", x: 80, y: 50 },
          ],
          edges: [{ source: "A", target: "B", weight: "4" }],
        },
      ],
    };
    serveMockExamAttempt(inProgressAttempt({ exam: { ...MOCK_EXAM_PUBLIC, questions: [graphQ] } }));
    renderRoute(ATTEMPT_ROUTE);

    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    expect(q1.querySelector(".kh-exam-question-split")).not.toBeNull();
    expect(q1.querySelector(".kh-exam-stimuli-sticky")).not.toBeNull();

    const toggles = within(q1).getAllByRole("button", { name: "הצגת הגרף" });
    expect(toggles).toHaveLength(2);
    expect(within(q1).getAllByText("גרף קלט")).toHaveLength(1);

    await userEvent.click(toggles[0]);
    expect(within(q1).getByRole("button", { name: "הסתרת הגרף" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(within(q1).getAllByText("גרף קלט")).toHaveLength(2);
  });
});
