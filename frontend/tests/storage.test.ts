/**
 * Browser-local memory: safe storage helpers and the hooks built on them.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../src/config/constants";
import { useLastCourse, useOpenedLectures } from "../src/hooks/useLocalMemory";
import { readJson, writeJson } from "../src/lib/storage";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("storage helpers", () => {
  it("round-trips a value", () => {
    writeJson("x", { a: [1, 2] });
    expect(readJson("x", null)).toEqual({ a: [1, 2] });
  });

  it("returns the fallback when nothing is stored", () => {
    expect(readJson("missing", 3)).toBe(3);
  });

  it("returns the fallback when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readJson("x", 7)).toBe(7);
    expect(() => writeJson("x", 1)).not.toThrow();
  });

  it("returns the fallback for malformed JSON", () => {
    window.localStorage.setItem("x", "{not json");
    expect(readJson("x", 7)).toBe(7);
  });
});

describe("useOpenedLectures", () => {
  it("markOpened adds the id once", () => {
    const { result } = renderHook(() => useOpenedLectures());
    act(() => result.current.markOpened(5));
    act(() => result.current.markOpened(5));
    expect([...result.current.opened]).toEqual([5]);
    expect(readJson(STORAGE_KEYS.openedLectures, [])).toEqual([5]);
  });

  it("counts nothing as opened when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useOpenedLectures());
    expect(result.current.opened.size).toBe(0);
  });

  it("ignores a stored value that is not a list of ids", () => {
    writeJson(STORAGE_KEYS.openedLectures, { 5: true });
    const { result } = renderHook(() => useOpenedLectures());
    expect(result.current.opened.size).toBe(0);
  });
});

describe("useLastCourse", () => {
  it("remembers and forgets the last course", () => {
    const { result } = renderHook(() => useLastCourse());
    expect(result.current.lastCourseId).toBeNull();
    act(() => result.current.remember(4));
    expect(result.current.lastCourseId).toBe(4);
    expect(renderHook(() => useLastCourse()).result.current.lastCourseId).toBe(4);
    act(() => result.current.forget());
    expect(result.current.lastCourseId).toBeNull();
    expect(readJson(STORAGE_KEYS.lastCourse, 0)).toBeNull();
  });
});
