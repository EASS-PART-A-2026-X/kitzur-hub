/**
 * One look for the same thing on every screen: the lecture buttons, and facts that mix Hebrew
 * words with numbers.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { renderRoute } from "./render";

/** Read one stylesheet of the app. */
function stylesheet(name: string): string {
  return readFileSync(resolve(__dirname, "../src/app", name), "utf8");
}

describe("Shared look", () => {
  it.each([
    { screenName: "the Desk", path: ROUTES.course(COURSE.id) },
    { screenName: "Lectures", path: ROUTES.lectures(COURSE.id) },
  ])(
    "gives add lecture and Zoom import the same outlined button on $screenName",
    async ({ path }) => {
      serveFrame();
      renderRoute(path);
      const main = await screen.findByRole("main");
      const [add] = await within(main).findAllByRole("button", { name: "הוספת הרצאה" });
      const zoom = within(main).getByRole("link", { name: "ייבוא מ-Zoom" });
      for (const action of [add, zoom]) {
        expect(action).toHaveAttribute("data-variant", "default");
        expect(action.querySelector("svg")).toBeInTheDocument();
      }
    },
  );

  it("keeps the code font to digits in facts that mix words and numbers", () => {
    expect(stylesheet("screens.css")).toMatch(
      /\.kh-figures \{[^}]*font-family: var\(--kh-font-figures\)/,
    );
    const ranges = stylesheet("figures.css").match(/unicode-range: [^;]+/g);
    expect(new Set(ranges)).toEqual(new Set(["unicode-range: U+30-39"]));
  });
});
