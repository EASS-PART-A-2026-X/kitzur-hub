/**
 * Component tests for the KitzurHub brand loader and static mark.
 */
import { describe, expect, it } from "vitest";
import { BRAND_LOADER_SIZE, BrandLoader } from "../src/components/BrandLoader";
import { BrandMark } from "../src/components/BrandMark";
import { renderWithProviders } from "./render";

describe("BrandLoader", () => {
  it("gives every instance its own clip path id", () => {
    const { container } = renderWithProviders(
      <>
        <BrandLoader />
        <BrandLoader />
      </>,
    );
    const ids = Array.from(container.querySelectorAll("clipPath"), (clip) => clip.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const svg of container.querySelectorAll("svg.kh-loader")) {
      const clip = svg.querySelector("clipPath");
      expect(svg.querySelector("[clip-path]")?.getAttribute("clip-path")).toBe(`url(#${clip?.id})`);
    }
  });

  it("is a labelled status when given a label and hidden otherwise", () => {
    const { container } = renderWithProviders(
      <>
        <BrandLoader label="loading" />
        <BrandLoader />
      </>,
    );
    const [labelled, hidden] = Array.from(container.querySelectorAll("svg.kh-loader"));
    expect(labelled?.getAttribute("role")).toBe("status");
    expect(labelled?.getAttribute("aria-label")).toBe("loading");
    expect(labelled?.hasAttribute("aria-hidden")).toBe(false);
    expect(hidden?.getAttribute("aria-hidden")).toBe("true");
    expect(hidden?.hasAttribute("role")).toBe(false);
  });

  it("applies the size class", () => {
    const { container } = renderWithProviders(<BrandLoader size={BRAND_LOADER_SIZE.LG} />);
    expect(container.querySelector("svg.kh-loader")?.classList.contains("kh-loader-lg")).toBe(true);
  });
});

describe("BrandMark", () => {
  it("renders a decorative mark", () => {
    const { container } = renderWithProviders(<BrandMark />);
    expect(container.querySelector("svg.kh-brand-mark")?.getAttribute("aria-hidden")).toBe("true");
  });
});
