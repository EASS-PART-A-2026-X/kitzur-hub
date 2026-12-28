/**
 * Drift tests for TypeScript constants mirrored inside CSS rules (Code standard 3).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FLASHCARD_OPTION_STATE } from "../src/config/practice";
import { RAIL_MEDIA_QUERY } from "../src/config/shell";
import { TOUCH_OR_PHONE_QUERY } from "../src/config/touch";

const APP_DIR = join(import.meta.dirname, "..", "src", "app");

/** Read a stylesheet under `src/app/`. @param name File name. @returns Raw CSS text. */
const readCss = (name: string) => readFileSync(join(APP_DIR, name), "utf8");

describe("CSS/TS mirror drift guards", () => {
  it("keeps shell and touch media queries aligned with the 52.5em CSS breakpoints", () => {
    const railMatch = RAIL_MEDIA_QUERY.match(/(\d+(?:\.\d+)?em)/);
    const touchMatch = TOUCH_OR_PHONE_QUERY.match(/(\d+(?:\.\d+)?em)/);
    expect(railMatch?.[1]).toBeDefined();
    expect(touchMatch?.[1]).toBe(railMatch?.[1]);
    const bp = railMatch?.[1] ?? "";
    expect(readCss("frame.css")).toContain(bp);
    expect(readCss("theme-shell.css")).toContain(bp);
    expect(readCss("sidebar-rail.css")).toContain(bp);
  });

  it("keeps FLASHCARD_OPTION_STATE values mirrored in practice-flashcard.css", () => {
    const css = readCss("practice-flashcard.css");
    for (const state of [
      FLASHCARD_OPTION_STATE.PICKED,
      FLASHCARD_OPTION_STATE.CORRECT,
      FLASHCARD_OPTION_STATE.WRONG,
    ]) {
      expect(css).toContain(`[data-state="${state}"]`);
    }
  });
});
