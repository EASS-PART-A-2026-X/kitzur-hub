/**
 * Motion helpers: a new form step glides into view, or jumps when the user prefers less motion.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { revealOnMount } from "../src/lib/motion";

/**
 * Make the reduced-motion media query report a given answer.
 *
 * @param matches Whether the user asked to minimize motion.
 */
function stubReducedMotion(matches: boolean) {
  const real = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ ...real(query), matches }));
}

afterEach(() => vi.restoreAllMocks());

describe("revealOnMount", () => {
  it("glides a mounted step into view", () => {
    stubReducedMotion(false);
    const element = document.createElement("section");
    const scroll = vi.spyOn(element, "scrollIntoView");
    revealOnMount(element);
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "nearest" });
  });

  it("jumps instead of gliding when the user prefers reduced motion", () => {
    stubReducedMotion(true);
    const element = document.createElement("section");
    const scroll = vi.spyOn(element, "scrollIntoView");
    revealOnMount(element);
    expect(scroll).toHaveBeenCalledWith({ behavior: "instant", block: "nearest" });
  });

  it("does nothing when the step unmounts", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    revealOnMount(null);
    expect(scroll).not.toHaveBeenCalled();
  });
});
