/**
 * A formula stimulus: invalid LaTeX shows its source in the theme's error colour, and Hebrew
 * inside `\text{}` renders without console warnings.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { StimulusMath } from "../src/components/practice/StimulusMath";
import { KATEX } from "../src/config/constants";
import { renderWithProviders } from "./render";

/** A colour the test sets as the error token, written the way the browser reports it. */
const TOKEN_COLOR = "rgb(1, 2, 3)";

afterEach(() => {
  document.documentElement.style.removeProperty(KATEX.ERROR_COLOR_TOKEN);
  vi.restoreAllMocks();
});

/**
 * Render one formula stimulus.
 *
 * @param latex The LaTeX source.
 * @returns The rendered container.
 */
function renderMath(latex: string) {
  return renderWithProviders(
    <StimulusMath stimulus={{ kind: "math", id: "m", title: "נוסחה", latex, display: true }} />,
  ).container;
}

describe("StimulusMath", () => {
  it("shows a formula it cannot parse in the error token's colour, without throwing", () => {
    document.documentElement.style.setProperty(KATEX.ERROR_COLOR_TOKEN, TOKEN_COLOR);
    const error = renderMath(String.raw`\frac{a`).querySelector(".katex-error");
    expect(error).toBeInstanceOf(HTMLElement);
    expect(error).toHaveTextContent(String.raw`\frac{a`);
    expect(error).toHaveStyle({ color: TOKEN_COLOR });
  });

  it("allows Hebrew inside text without warnings", () => {
    const warn = vi.spyOn(console, "warn");
    const math = renderMath(String.raw`\text{משקל} = 7`).querySelector(".katex");
    expect(math).toBeInstanceOf(HTMLElement);
    expect(warn).not.toHaveBeenCalled();
  });
});
