/**
 * The rules popover of a running exam closes from the keyboard, its own button and the page
 * around it, and never takes the focus from where the student put it.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExamRunnerHeader } from "../src/components/exams/ExamRunnerHeader";
import he from "../src/i18n/locales/he";
import { MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { renderWithProviders } from "./render";

const RUNNER = he.exams.mock.runner;
const OUTSIDE = "outside";
const HOUR_SECONDS = 3600;

/** The button that opens the rules. */
const rulesButton = () => screen.getByRole("button", { name: RUNNER.rules });

/** Wait until the rules are off the page. */
const rulesClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(async () => {
  renderWithProviders(
    <MemoryRouter>
      <ExamRunnerHeader
        courseId={1}
        exam={MOCK_EXAM_PUBLIC}
        secondsLeft={HOUR_SECONDS}
        active={0}
        complete={[false, false]}
        flagged={[false, false]}
        rejection={null}
        answersKept
        onJump={vi.fn()}
        onSubmit={vi.fn()}
      />
      <input aria-label={OUTSIDE} />
    </MemoryRouter>,
  );
  await userEvent.click(rulesButton());
  expect(await screen.findByRole("dialog", { name: RUNNER.rules })).toHaveTextContent(
    MOCK_EXAM_PUBLIC.rules[0],
  );
});

describe("Exam rules popover", () => {
  it("closes on Escape right after its button was clicked, and keeps the focus on it", async () => {
    expect(rulesButton()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await rulesClosed();
    expect(rulesButton()).toHaveFocus();
  });

  it("closes on Escape from inside the rules, and returns the focus to its button", async () => {
    act(() => screen.getByRole("dialog").focus());
    await userEvent.keyboard("{Escape}");
    await rulesClosed();
    expect(rulesButton()).toHaveFocus();
  });

  it("closes on Escape after the student tabbed on to an answer, and leaves the focus there", async () => {
    const outside = screen.getByRole("textbox", { name: OUTSIDE });
    act(() => outside.focus());
    await userEvent.keyboard("{Escape}");
    await rulesClosed();
    expect(outside).toHaveFocus();
  });

  it("closes on a second click of its button", async () => {
    await userEvent.click(rulesButton());
    await rulesClosed();
    expect(rulesButton()).toHaveFocus();
  });

  it("closes on a click outside and leaves the focus where the student clicked", async () => {
    const outside = screen.getByRole("textbox", { name: OUTSIDE });
    await userEvent.click(outside);
    await rulesClosed();
    expect(outside).toHaveFocus();
  });
});
