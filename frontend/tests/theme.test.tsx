/**
 * Night Studio theme: forced dark scheme and the yellow accent palette.
 */
import { describe, expect, it } from "vitest";
import { theme } from "../src/app/theme";
import { renderWithProviders } from "./render";

describe("theme", () => {
  it("forces the dark scheme", () => {
    renderWithProviders(<p>content</p>);
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "dark");
  });

  it("uses the accent palette, never indigo", () => {
    expect(theme.primaryColor).toBe("accent");
    expect(theme.colors?.accent?.[6]).toBe("#F2D94E");
  });
});
