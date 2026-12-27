/**
 * Steps shared by the practice tests.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { renderRoute } from "./render";

/** Leave the builder for the setup of the course's existing questions. */
export async function openSetup() {
  await userEvent.click(await screen.findByRole("button", { name: "תרגול שאלות קיימות" }));
}

/** Open the practice page and start a session from the setup screen. @returns The rendered page. */
export async function startSession() {
  const page = renderRoute("/courses/1/practice");
  await openSetup();
  await userEvent.click(screen.getByRole("button", { name: "התחלת תרגול" }));
  return page;
}

/**
 * Click a button of the session's bottom bar once it accepts clicks.
 *
 * @param name The button's text.
 */
export async function clickBar(name: string) {
  await waitFor(() => expect(screen.getByRole("button", { name })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name }));
}
