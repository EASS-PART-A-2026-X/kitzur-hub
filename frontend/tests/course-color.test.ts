/**
 * Tests for deterministic course colour slot mapping.
 */
import { describe, expect, it } from "vitest";
import { courseTone } from "../src/lib/courseColor";

describe("courseTone", () => {
  it("maps seeded course ids deterministically into slots 0..5", () => {
    expect(courseTone(1)).toBe(1);
    expect(courseTone(2)).toBe(2);
    expect(courseTone(6)).toBe(0);
    expect(courseTone(7)).toBe(1);
  });

  it("handles zero and negative values without returning negative indices", () => {
    expect(courseTone(0)).toBe(0);
    expect(courseTone(-1)).toBe(5);
  });
});
