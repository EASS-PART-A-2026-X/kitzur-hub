/**
 * Component tests for the KitzurHub brand loader, static mark, sidebar logo and README banners.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { BRAND_LOADER_SIZE, BrandLoader } from "../src/components/BrandLoader";
import { BrandMark } from "../src/components/BrandMark";
import { SidebarLogo } from "../src/components/sidebar/SidebarLogo";
import he from "../src/i18n/locales/he";
import { renderWithProviders } from "./render";

const REPO_ROOT = join(import.meta.dirname, "..", "..");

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

  it("is decorative", () => {
    const { container } = renderWithProviders(<BrandLoader />);
    expect(container.querySelector("svg.kh-loader")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("applies the size class", () => {
    const { container } = renderWithProviders(<BrandLoader size={BRAND_LOADER_SIZE.LG} />);
    expect(container.querySelector("svg.kh-loader")?.classList.contains("kh-loader-lg")).toBe(true);
  });
});

describe("BrandMark", () => {
  it("renders a decorative mark and forwards optional classes", () => {
    const { container } = renderWithProviders(<BrandMark className="kh-logo-mark" />);
    const svg = container.querySelector("svg.kh-brand-mark");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.classList.contains("kh-logo-mark")).toBe(true);
  });
});

describe("SidebarLogo", () => {
  it("renders a single themed SVG lockup with no raster images", () => {
    const { container } = renderWithProviders(
      <MemoryRouter>
        <SidebarLogo />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelector("svg.kh-brand-mark.kh-logo-mark")).toBeInTheDocument();
    expect(container.querySelector(".kh-logo-wordmark")?.textContent).toBe(he.app.name);
    expect(`${he.app.brandPrefix}${he.app.brandSuffix}`).toBe(he.app.name);
  });
});

describe("README banners", () => {
  it.each(["docs/media/kitzurhub-banner.svg", "docs/media/kitzurhub-banner-dark.svg"])(
    "%s keeps a static settled lens transform and gates animation behind reduced motion",
    (relativePath) => {
      const svg = readFileSync(join(REPO_ROOT, relativePath), "utf8");
      expect(svg).toContain('class="gh-lens-group" transform="translate(');
      expect(svg).toContain("@media (prefers-reduced-motion: no-preference)");
      expect(svg).toContain("KitzurHub: Your lecturer, searchable.");
    },
  );
});
