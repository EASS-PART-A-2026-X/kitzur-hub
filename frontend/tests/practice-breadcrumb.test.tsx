/**
 * The practice breadcrumb names the open screen, and its section leads back to the hub.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const SETUP = "בחירת שאלות לתרגול";
const ROUND = "התרגול הנוכחי";
const EXISTING = "תרגול שאלות קיימות";

/** The breadcrumb's queries. */
const trail = async () => within(await screen.findByRole("navigation", { name: "נתיב ניווט" }));

beforeEach(() => {
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 1,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.get(apiUrl("/courses/1/practice/counts"), () =>
      HttpResponse.json([
        {
          lecture_id: LECTURE.id,
          questions: 1,
          answer_types: { choice: 1, final: 0, rubric: 0 },
        },
      ]),
    ),
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json([CHOICE_Q])),
  );
  renderRoute(ROUTES.section(COURSE.id, "practice"));
});

describe("Practice breadcrumb", () => {
  it("ends at the section on the hub", async () => {
    await screen.findByRole("button", { name: EXISTING });
    expect((await trail()).getByText("תרגול")).toHaveAttribute("aria-current", "page");
  });

  it("names the setup and leads back to the hub", async () => {
    await userEvent.click(await screen.findByRole("button", { name: EXISTING }));
    expect((await trail()).getByText(SETUP)).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1, name: SETUP })).toBeInTheDocument();
    await userEvent.click((await trail()).getByRole("button", { name: "תרגול" }));
    expect(screen.getByRole("button", { name: EXISTING })).toBeInTheDocument();
    expect((await trail()).queryByText(SETUP)).toBeNull();
  });

  it("names an open round, and offers it again after leaving through the trail", async () => {
    await userEvent.click(await screen.findByRole("button", { name: EXISTING }));
    await userEvent.click(screen.getByRole("button", { name: "התחלת תרגול" }));
    await screen.findByText(CHOICE_Q.prompt);
    // Only a round with an answer in it is kept.
    const options = within(screen.getByRole("group", { name: "אפשרויות תשובה" }));
    await userEvent.click(options.getAllByRole("button")[0]);
    expect((await trail()).getByText(ROUND)).toHaveAttribute("aria-current", "page");
    await userEvent.click((await trail()).getByRole("button", { name: "תרגול" }));
    expect(await screen.findByText("יש לכם תרגול פתוח")).toBeInTheDocument();
  });
});
