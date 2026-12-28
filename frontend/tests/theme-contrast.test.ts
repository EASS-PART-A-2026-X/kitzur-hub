/**
 * Contrast and design-token guards: WCAG ratios computed from `tokens.css`, Mantine theme
 * mappings (`theme.ts`), five-size headings, and removal of decorative gold.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THEME, defaultCssVariablesResolver, mergeMantineTheme } from "@mantine/core";
import { describe, expect, it } from "vitest";
import { cssVariablesResolver, theme } from "../src/app/theme";

const SRC_DIR = join(import.meta.dirname, "..", "src");
const APP_DIR = join(SRC_DIR, "app");
const ALLOWED_HEADING_SIZES = new Set([
  "var(--kh-font-14)",
  "var(--kh-font-16)",
  "var(--kh-font-20)",
  "var(--kh-font-28)",
  "var(--kh-font-44)",
]);
const HEX_PAIR = /(--kh-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
const RGBA_PAIR = /(--kh-[a-z0-9-]+)\s*:\s*rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\s*\)\s*;/g;

/** WCAG AA contrast for normal text. */
const AA_TEXT = 4.5;
const SCHEMES = ["light", "dark"] as const;

type Rgb = readonly [number, number, number];

/**
 * Parse a 6-digit hex colour into 0-255 RGB channels.
 *
 * @param hex Hex string such as "#ffffff".
 * @returns Red, green and blue channels.
 */
function hexToRgb(hex: string): Rgb {
  const raw = hex.slice(1);
  return [
    Number.parseInt(raw.slice(0, 2), 16),
    Number.parseInt(raw.slice(2, 4), 16),
    Number.parseInt(raw.slice(4, 6), 16),
  ];
}

/**
 * Composite a translucent colour over an opaque backdrop.
 *
 * @param fg Foreground RGB.
 * @param bg Background RGB.
 * @param alpha Opacity in [0, 1].
 * @returns Resulting opaque RGB.
 */
function composite(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

/**
 * Compute WCAG 2.1 relative luminance for an RGB triple.
 *
 * @param rgb 0-255 RGB channels.
 * @returns Relative luminance in [0, 1].
 */
function luminance([r, g, b]: Rgb): number {
  const linear = [r, g, b].map((channel) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/**
 * Compute WCAG 2.1 contrast ratio between two RGB colours.
 *
 * @param a First colour.
 * @param b Second colour.
 * @returns Contrast ratio in [1, 21].
 */
function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Extract hex and rgba token maps for the light or dark block of `tokens.css`.
 *
 * @param scheme Scheme name ("light" or "dark").
 * @returns Maps of token name to hex or RGBA tuple.
 */
function readSchemeTokens(scheme: "light" | "dark") {
  const css = readFileSync(join(APP_DIR, "tokens.css"), "utf8");
  const marker = `:root[data-mantine-color-scheme="${scheme}"]`;
  const start = css.indexOf(marker);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const block = css.slice(open + 1, close);

  const hex = new Map<string, string>();
  for (const match of block.matchAll(HEX_PAIR)) {
    hex.set(match[1], match[2]);
  }
  const rgba = new Map<string, readonly [Rgb, number]>();
  for (const match of block.matchAll(RGBA_PAIR)) {
    rgba.set(match[1], [[Number(match[2]), Number(match[3]), Number(match[4])], Number(match[5])]);
  }
  return { hex, rgba };
}

/**
 * Require a hex token from a parsed scheme map.
 *
 * @param map Parsed hex tokens.
 * @param name Token name.
 * @returns Hex value.
 */
function requireHex(map: Map<string, string>, name: string): string {
  const value = map.get(name);
  if (!value) throw new Error(`Missing token ${name}`);
  return value;
}

/**
 * Follow a Mantine colour variable to the hex value the browser paints in one scheme.
 *
 * @param scheme Scheme name.
 * @param name Mantine variable name.
 * @returns Hex colour.
 */
function mantineColour(scheme: "light" | "dark", name: string): string {
  const merged = mergeMantineTheme(DEFAULT_THEME, theme);
  const defaults = defaultCssVariablesResolver(merged);
  const own = cssVariablesResolver(merged);
  const values: Record<string, string> = {
    ...defaults.variables,
    ...defaults[scheme],
    ...own[scheme],
    ...Object.fromEntries(readSchemeTokens(scheme).hex),
  };
  let value = values[name];
  while (value?.startsWith("var(")) value = values[value.slice("var(".length, -1)];
  if (!value) throw new Error(`Cannot resolve ${name}`);
  return value;
}

/**
 * Read the declarations of one CSS rule.
 *
 * @param file File name in `src/app`.
 * @param selector The rule's last selector.
 * @returns The text between its braces.
 */
function ruleBody(file: string, selector: string): string {
  const css = readFileSync(join(APP_DIR, file), "utf8");
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing rule ${selector}`);
  return css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
}

describe("Token contrast ratios", () => {
  it.each(SCHEMES)("keeps dimmed text readable on every %s surface", (scheme) => {
    const { hex } = readSchemeTokens(scheme);
    const dimmed = hexToRgb(mantineColour(scheme, "--mantine-color-dimmed"));
    for (const name of ["--kh-surface", "--kh-ground", "--kh-raised"]) {
      expect(contrastRatio(dimmed, hexToRgb(requireHex(hex, name)))).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    }
  });

  it.each(SCHEMES)("keeps placeholders readable on %s fields and panels", (scheme) => {
    const { hex } = readSchemeTokens(scheme);
    const placeholder = hexToRgb(mantineColour(scheme, "--mantine-color-placeholder"));
    for (const name of ["--kh-surface", "--kh-ground"]) {
      expect(contrastRatio(placeholder, hexToRgb(requireHex(hex, name)))).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    }
  });

  it.each(SCHEMES)("keeps the loader's chunk times and check readable on the %s wave", (scheme) => {
    const { hex, rgba } = readSchemeTokens(scheme);
    const back = rgba.get("--kh-wave-back");
    const front = rgba.get("--kh-wave-front");
    if (!back || !front) throw new Error(`Missing wave tokens in ${scheme}`);
    const behind = composite(back[0], hexToRgb(requireHex(hex, "--kh-ground")), back[1]);
    const wave = composite(front[0], behind, front[1]);
    for (const selector of [
      ".kh-vessel-check",
      '.kh-vessel[data-status="done"] .kh-vessel-label',
    ]) {
      const token = ruleBody("liquid-vessel.css", selector).match(/\bcolor: var\((.+?)\)/)?.[1];
      const text = hexToRgb(requireHex(hex, token ?? selector));
      expect(contrastRatio(text, wave)).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it.each(SCHEMES)("keeps the green verdict readable on its soft %s background", (scheme) => {
    const { hex, rgba } = readSchemeTokens(scheme);
    const soft = rgba.get("--kh-ok-soft");
    if (!soft) throw new Error(`Missing --kh-ok-soft in ${scheme}`);
    const surface = hexToRgb(requireHex(hex, "--kh-surface"));
    const ok = hexToRgb(requireHex(hex, "--kh-ok"));
    expect(contrastRatio(ok, composite(soft[0], surface, soft[1]))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("gives light-mode field borders at least 3:1 contrast against surface and ground", () => {
    const { hex } = readSchemeTokens("light");
    const border = hexToRgb(requireHex(hex, "--kh-field-border"));
    const surface = hexToRgb(requireHex(hex, "--kh-surface"));
    const ground = hexToRgb(requireHex(hex, "--kh-ground"));

    expect(contrastRatio(border, surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(border, ground)).toBeGreaterThanOrEqual(3);
  });

  it("gives keyboard focus rings (--kh-accent) at least 3:1 contrast in both schemes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const { hex } = readSchemeTokens(scheme);
      const accent = hexToRgb(requireHex(hex, "--kh-accent"));
      const surface = hexToRgb(requireHex(hex, "--kh-surface"));
      const ground = hexToRgb(requireHex(hex, "--kh-ground"));
      const raised = hexToRgb(requireHex(hex, "--kh-raised"));

      expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(accent, ground)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(accent, raised)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(SCHEMES)("keeps --kh-brand-blue readable on the %s surface (>= 4.5:1)", (scheme) => {
    const { hex } = readSchemeTokens(scheme);
    const blue = hexToRgb(requireHex(hex, "--kh-brand-blue"));
    const surface = hexToRgb(requireHex(hex, "--kh-surface"));
    expect(contrastRatio(blue, surface)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(SCHEMES)(
    "checks numbered course (>= 6:1) and timeline (>= 3:1) tokens on %s surface",
    (scheme) => {
      const { hex } = readSchemeTokens(scheme);
      const surface = hexToRgb(requireHex(hex, "--kh-surface"));
      for (let i = 0; i < 6; i += 1) {
        expect(
          contrastRatio(hexToRgb(requireHex(hex, `--kh-course-${i}`)), surface),
        ).toBeGreaterThanOrEqual(6);
      }
      for (let i = 0; i < 4; i += 1) {
        expect(
          contrastRatio(hexToRgb(requireHex(hex, `--kh-timeline-${i}`)), surface),
        ).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it("gives --kh-error text at least 4.5:1 contrast across surfaces in both schemes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const { hex, rgba } = readSchemeTokens(scheme);
      const error = hexToRgb(requireHex(hex, "--kh-error"));
      const surface = hexToRgb(requireHex(hex, "--kh-surface"));
      const ground = hexToRgb(requireHex(hex, "--kh-ground"));
      const raised = hexToRgb(requireHex(hex, "--kh-raised"));
      const soft = rgba.get("--kh-error-soft");
      if (!soft) throw new Error(`Missing --kh-error-soft in ${scheme}`);

      expect(contrastRatio(error, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(error, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(error, raised)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(error, composite(soft[0], surface, soft[1]))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(error, composite(soft[0], ground, soft[1]))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("Mantine theme variables and headings", () => {
  it("uses pure white for light-mode fields without changing dark mode", () => {
    const resolved = cssVariablesResolver(theme as never);
    expect(resolved.light["--mantine-color-white"]).toBe("#FFFFFF");
    expect(resolved.dark["--mantine-color-white"]).toBeUndefined();
    expect(theme.white).toBe("#ECE8E1");
  });

  it("points Mantine error and red text variables at --kh-error in both schemes", () => {
    const resolved = cssVariablesResolver(theme as never);
    for (const bucket of [resolved.light, resolved.dark]) {
      expect(bucket["--mantine-color-error"]).toBe("var(--kh-error)");
      expect(bucket["--mantine-color-red-text"]).toBe("var(--kh-error)");
      expect(bucket["--mantine-color-red-6"]).toBe("var(--kh-error)");
      expect(bucket["--mantine-color-red-light-color"]).toBe("var(--kh-error)");
      expect(bucket["--mantine-color-red-outline"]).toBe("var(--kh-error)");
    }
  });

  it("maps every Mantine heading size (h1-h6) to one of the five text size tokens", () => {
    const sizes = theme.headings?.sizes;
    expect(sizes).toBeDefined();
    for (const level of ["h1", "h2", "h3", "h4", "h5", "h6"] as const) {
      expect(ALLOWED_HEADING_SIZES.has(sizes?.[level]?.fontSize ?? "")).toBe(true);
    }
  });
});

describe("Shell CSS rules", () => {
  it("defines every --kh- token the stylesheets use, and uses every token it defines", () => {
    const css = readdirSync(APP_DIR)
      .filter((name) => name.endsWith(".css"))
      .map((name) => readFileSync(join(APP_DIR, name), "utf8"))
      .join("\n");
    const defined = new Set([...css.matchAll(/(--kh-[a-z0-9-]+)\s*:/g)].map((match) => match[1]));
    const used = new Set([...css.matchAll(/var\((--kh-[a-z0-9-]+)/g)].map((match) => match[1]));
    const sources = readdirSync(SRC_DIR, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => readFileSync(join(SRC_DIR, name), "utf8"))
      .join("\n");
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
    expect(
      [...defined].filter((name) => !used.has(name) && !new RegExp(`${name}\\b`).test(sources)),
    ).toEqual([]);
  });

  it("defines each keyframe name once, since a later copy silently replaces the first", () => {
    const names = readdirSync(APP_DIR)
      .filter((name) => name.endsWith(".css"))
      .flatMap((name) => [
        ...readFileSync(join(APP_DIR, name), "utf8").matchAll(/@keyframes\s+([\w-]+)/g),
      ])
      .map((match) => match[1]);
    expect(names).toHaveLength(new Set(names).size);
  });

  it("stops a jump to a summary topic below the sticky phone bar", () => {
    const css = readFileSync(join(APP_DIR, "topic-map.css"), "utf8");
    expect(css).toMatch(
      /\.kh-sum-layout \.kh-sum-card,[^}]*scroll-margin-block-start:[^;]*--kh-map-bar-top/,
    );
    expect(css).toMatch(/max-width: 52\.5em\) \{[^}]*--kh-map-bar-top: var\(--kh-phone-bar-height/);
  });

  it("keeps closed incidents at full opacity, so their muted text stays readable", () => {
    const css = readFileSync(join(APP_DIR, "status.css"), "utf8");
    expect(css).not.toMatch(/\.kh-incident\[[^{]*\{[^}]*opacity/);
  });

  it("keeps decorative gold out of owned CSS files", () => {
    const calendarCss = readFileSync(join(APP_DIR, "calendar.css"), "utf8");
    const identityCss = readFileSync(join(APP_DIR, "course-identity.css"), "utf8");
    const homeCss = readFileSync(join(APP_DIR, "home.css"), "utf8");
    const frameCss = readFileSync(join(APP_DIR, "frame.css"), "utf8");
    const lecturesCss = readFileSync(join(APP_DIR, "lectures.css"), "utf8");
    const materialsCss = readFileSync(join(APP_DIR, "materials-form.css"), "utf8");

    expect(calendarCss).not.toMatch(/\.kh-cal-title\s+svg\s*\{[^}]*--kh-accent/);
    expect(calendarCss).not.toMatch(/\.kh-cal-today\s*\{[^}]*--kh-accent/);
    expect(identityCss).not.toMatch(/\.kh-course-pill\s*\{[^}]*--kh-accent/);
    expect(calendarCss).toContain(".kh-cal-bar .mantine-ActionIcon-root");
    expect(homeCss).not.toMatch(/\.kh-course-card:hover\s*\{[^}]*--kh-accent/);
    expect(homeCss).not.toMatch(/\.kh-course-new:hover\s*\{[^}]*--kh-accent/);
    expect(homeCss).not.toMatch(/data-mode="offline"\]\s*\.kh-ai-dot\s*\{[^}]*--kh-accent/);
    expect(frameCss).not.toMatch(/\.kh-side-home:hover,\s*\n\.kh-side\s+\.kh-side-home/);
    expect(lecturesCss).not.toMatch(/\.kh-lecture-card:hover\s*\{[^}]*--kh-accent/);
    expect(lecturesCss).not.toMatch(/\.kh-lecture-card-num\s*\{[^}]*--kh-accent/);
    expect(materialsCss).not.toMatch(/\.kh-dropzone-icon\s*\{[^}]*--kh-accent/);
  });

  it("defines 44px touch targets and focus ring overrides in theme-shell.css", () => {
    const shellCss = readFileSync(join(APP_DIR, "theme-shell.css"), "utf8");
    expect(shellCss).toContain("--kh-accent");
    expect(shellCss).toContain("outline-offset");
    expect(shellCss).toContain(".mantine-focus-auto:focus-visible");
    expect(shellCss).toContain("pointer: coarse");
    expect(shellCss).toContain("var(--kh-touch-min)");
    expect(shellCss).toContain("var(--kh-field-border)");
    expect(shellCss).toContain("var(--kh-phone-bar-height)");
  });
});
