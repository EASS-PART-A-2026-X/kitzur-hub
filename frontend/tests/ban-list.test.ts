/**
 * Source scan that guards the Night Studio rules: no stock palettes, shadows, glow or blur,
 * and no generic UI font families.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const SKIP = new Set(["api/schema.d.ts"]);
const BANNED = [
  "indigo",
  "violet",
  "gradient",
  "box-shadow",
  "boxshadow",
  "backdrop-filter",
  "blur(",
];
const BANNED_FONTS = /\b(Inter|Heebo|Rubik|Assistant)\b/i;
// A font family value: a CSS `font-family:` declaration, a JS `fontFamily:` key or a font token.
const FONT_FAMILY_VALUE = /(font-?family|--kh-font-[a-z]+)\s*:[^;\n]*/gi;

/**
 * List every file under a directory.
 *
 * @param dir Directory to walk.
 * @returns Absolute file paths.
 */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const files = walk(SRC)
  .map((path) => ({ name: relative(SRC, path), path }))
  .filter(({ name }) => !SKIP.has(name));

describe("ban list", () => {
  it.each(files)("$name uses no banned colour or effect", ({ path }) => {
    const text = readFileSync(path, "utf8").toLowerCase();
    expect(BANNED.filter((word) => text.includes(word))).toEqual([]);
  });

  it.each(files)("$name uses no banned font family", ({ path }) => {
    const values = readFileSync(path, "utf8").match(FONT_FAMILY_VALUE) ?? [];
    expect(values.filter((value) => BANNED_FONTS.test(value))).toEqual([]);
  });
});
