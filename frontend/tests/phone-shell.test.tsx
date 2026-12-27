/**
 * Phone header bar and start-side navigation Drawer for both course pages and the home page.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Course } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { renderRoute } from "./render";

const OTHER: Course = { ...COURSE, id: 2, name: "אלגוריתמים 1", code: "ALG1" };

describe("Phone header and navigation drawer", () => {
  it("shows the course name in the sticky bar and opens all course navigation in a drawer", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/courses/1");

    const menuButton = await screen.findByRole("button", { name: "תפריט הקורס" });
    const bar = menuButton.closest("header");
    if (!bar) throw new Error("phone header bar missing");
    expect(await within(bar).findByText(COURSE.name)).toBeInTheDocument();
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");

    const dialog = await screen.findByRole("dialog", { name: "תפריט הקורס" });
    expect(within(dialog).getByRole("button", { name: /החלפת קורס/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "ראשי" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "הרצאות" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "יש לי שאלה" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "תרגול" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "הכנה למבחן" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "המשימות שלי" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "חומרי הקורס" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "ייבוא מ-Zoom" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "מצב המערכת" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "מצב כהה" })).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("link", { name: "הרצאות" }));
    expect(router.state.location.pathname).toBe(ROUTES.lectures(COURSE.id));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
  });

  it("closes the course drawer on Escape and returns focus to the menu button", async () => {
    serveFrame({ courses: [COURSE] });
    renderRoute("/courses/1");

    const menuButton = await screen.findByRole("button", { name: "תפריט הקורס" });
    await userEvent.click(menuButton);
    expect(await screen.findByRole("dialog", { name: "תפריט הקורס" })).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(menuButton).toHaveFocus());
  });

  it("shows the product name outside a course and opens the home navigation in a drawer", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/");

    const menuButton = await screen.findByRole("button", { name: "ניווט ראשי" });
    const bar = menuButton.closest("header");
    if (!bar) throw new Error("phone header bar missing");
    expect(within(bar).getByRole("link", { name: "KitzurHub" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
    expect(bar.querySelector("svg.kh-brand-mark")).toBeInTheDocument();
    await userEvent.click(menuButton);

    const dialog = await screen.findByRole("dialog", { name: "ניווט ראשי" });
    expect(within(dialog).getByRole("link", { name: "הקורסים שלי" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /החלפת קורס/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "ייבוא מ-Zoom" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "מצב המערכת" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "מצב כהה" })).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(menuButton).toHaveFocus());

    await userEvent.click(menuButton);
    const reopened = await screen.findByRole("dialog", { name: "ניווט ראשי" });
    await userEvent.click(within(reopened).getByRole("link", { name: "הקורסים שלי" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(menuButton);
    const secondOpen = await screen.findByRole("dialog", { name: "ניווט ראשי" });
    await userEvent.click(within(secondOpen).getByRole("link", { name: "מצב המערכת" }));
    expect(router.state.location.pathname).toBe(ROUTES.status);
  });

  it("closes only the course menu on Escape, and the drawer on the next one", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    renderRoute("/courses/1");
    await userEvent.click(await screen.findByRole("button", { name: "תפריט הקורס" }));
    const drawer = await screen.findByRole("dialog", { name: "תפריט הקורס" });
    await userEvent.click(within(drawer).getByRole("button", { name: /החלפת קורס/ }));
    await screen.findByRole("menu");

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(drawer).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
  });

  it.each([
    { route: "/courses/1", menu: "תפריט הקורס" },
    { route: "/", menu: "ניווט ראשי" },
  ])(
    "asks before dropping a new course typed over the drawer of $route",
    async ({ route, menu }) => {
      serveFrame({ courses: [COURSE, OTHER] });
      renderRoute(route);
      await userEvent.click(await screen.findByRole("button", { name: menu }));
      const drawer = await screen.findByRole("dialog", { name: menu });
      await userEvent.click(within(drawer).getByRole("button", { name: /החלפת קורס/ }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "קורס חדש" }));
      const form = await screen.findByRole("dialog", { name: "קורס חדש" });
      await userEvent.type(within(form).getByLabelText(/שם הקורס/), "לוגיקה");

      await userEvent.keyboard("{Escape}");
      const question = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
      await userEvent.click(within(question).getByRole("button", { name: "המשך עריכה" }));
      expect(within(form).getByLabelText(/שם הקורס/)).toHaveValue("לוגיקה");
      expect(drawer).toBeInTheDocument();
    },
  );

  it("gives task checkboxes touch size at every width that uses the phone shell", () => {
    const css = (name: string) =>
      readFileSync(resolve(import.meta.dirname, `../src/app/${name}.css`), "utf8");
    const phone = css("frame").match(/@media \((max-width: [\d.]+em)\)/)?.[1];
    const [, taskCheck] = css("forms").match(/@media ([^{]+)\{\s*\.kh-task-check \{/) ?? [];
    expect(phone).toBeDefined();
    expect(taskCheck).toContain(phone);
  });
});
