/**
 * Lecture page pieces: the header's settings gear menu and the exercise panel's states.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { LectureExercisePanel } from "../src/components/lecture/LectureExercisePanel";
import { LectureHeader } from "../src/components/lecture/LectureHeader";
import { LECTURE_DETAIL } from "./fixtures";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q } from "./practiceFixtures";
import { renderWithProviders } from "./render";

const GEAR_NAME = `פעולות להרצאה ${LECTURE_DETAIL.title}`;

/**
 * Render the header with spy handlers.
 *
 * @param analyzed Whether the lecture has a saved analysis.
 * @returns The spies passed to the header.
 */
function renderHeader(analyzed: boolean) {
  const spies = {
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onOpenTranscript: vi.fn(),
    onAnalyze: vi.fn(),
  };
  renderWithProviders(
    <LectureHeader
      lecture={LECTURE_DETAIL}
      analyze={{ analyzed, working: false, onClick: spies.onAnalyze }}
      onEdit={spies.onEdit}
      onDelete={spies.onDelete}
      onOpenTranscript={spies.onOpenTranscript}
    />,
  );
  return spies;
}

/**
 * Open the gear menu and click one of its items.
 *
 * @param name The item's accessible name.
 */
async function clickMenuItem(name: string) {
  await userEvent.click(screen.getByRole("button", { name: GEAR_NAME }));
  await userEvent.click(await screen.findByRole("menuitem", { name }));
}

/**
 * Serve the lecture's practice questions and no generation jobs.
 *
 * @param questions What the practice endpoint returns.
 */
function servePractice(questions: unknown[]) {
  server.use(
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json(questions)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
  );
}

describe("LectureHeader", () => {
  it("puts the gear next to the title and runs each menu action", async () => {
    const spies = renderHeader(true);
    const title = screen.getByRole("heading", { level: 1, name: LECTURE_DETAIL.title });
    expect(title.parentElement).toContainElement(screen.getByRole("button", { name: GEAR_NAME }));
    expect(screen.queryByRole("button", { name: "עריכה" })).toBeNull();

    await clickMenuItem("עריכה");
    expect(spies.onEdit).toHaveBeenCalledOnce();
    await clickMenuItem("מחיקה");
    expect(spies.onDelete).toHaveBeenCalledOnce();
    await clickMenuItem("ניתוח מחדש");
    expect(spies.onAnalyze).toHaveBeenCalledOnce();
    await clickMenuItem("צפייה בתמלול המלא");
    expect(spies.onOpenTranscript).toHaveBeenCalledOnce();
  });

  it("hides re-summarize before the lecture is analyzed", async () => {
    renderHeader(false);
    await userEvent.click(screen.getByRole("button", { name: GEAR_NAME }));
    expect(await screen.findByRole("menuitem", { name: "צפייה בתמלול המלא" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "ניתוח מחדש" })).toBeNull();
  });
});

describe("LectureExercisePanel", () => {
  it("shows the lecture's questions as flashcards right away", async () => {
    servePractice([CHOICE_Q]);
    renderWithProviders(
      <MemoryRouter>
        <LectureExercisePanel courseId={1} lectureId={LECTURE_DETAIL.id} />
      </MemoryRouter>,
    );
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    expect(screen.getByTestId("flashcard-question")).toBeInTheDocument();
  });

  it("offers a quiet way to build more practice under the flashcards", async () => {
    servePractice([CHOICE_Q]);
    renderWithProviders(
      <MemoryRouter>
        <LectureExercisePanel courseId={1} lectureId={LECTURE_DETAIL.id} />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "יצירת תרגול נוסף" }));
    expect(screen.getByText("אילו סוגי שאלות תרצו?")).toBeInTheDocument();
    expect(screen.getByText(CHOICE_Q.prompt)).toBeInTheDocument();
  });

  it("opens the exercise builder when the lecture has no questions", async () => {
    servePractice([]);
    renderWithProviders(
      <MemoryRouter>
        <LectureExercisePanel courseId={1} lectureId={LECTURE_DETAIL.id} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("button", { name: "יצירת תרגול חדש" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "תרגול שאלות קיימות" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
