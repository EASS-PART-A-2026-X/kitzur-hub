/**
 * Night Studio theme: light by default, a remembered dark/light switch, the yellow accent palette.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { theme } from "../src/app/theme";
import { ThemeToggle } from "../src/components/sidebar/ThemeToggle";
import { STORAGE_KEYS } from "../src/config/storage";
import { renderWithProviders } from "./render";

describe("theme", () => {
  it("starts in the light scheme", () => {
    renderWithProviders(<p>content</p>);
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");
  });

  it("switches to dark and back, and remembers the choice", async () => {
    renderWithProviders(<ThemeToggle collapsed={false} />);
    await userEvent.click(screen.getByRole("button", { name: "מצב כהה" }));
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "dark");
    expect(localStorage.getItem(STORAGE_KEYS.colorScheme)).toBe("dark");
    await userEvent.click(screen.getByRole("button", { name: "מצב בהיר" }));
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");
  });

  it("stops Mantine's own transitions for users who ask for less motion", () => {
    expect(theme.respectReducedMotion).toBe(true);
  });

  it("uses the accent palette, never indigo", () => {
    expect(theme.primaryColor).toBe("accent");
    expect(theme.colors?.accent?.[6]).toBe("#F2D94E");
  });
});
