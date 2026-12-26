/**
 * The guard of form dialogs: a form that closed clean never asks to discard afterwards.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useUnsavedChanges } from "../src/hooks/useUnsavedChanges";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it("drops a question that was about to open when the form closes clean", () => {
  const { result } = renderHook(() => useUnsavedChanges(true, () => {}, true));
  act(() => {
    result.current.requestClose();
    result.current.closeClean();
  });
  act(() => vi.runAllTimers());
  expect(result.current.confirmOpen).toBe(false);
});

it("forgets where the user was going once they keep editing", () => {
  const leave = vi.fn();
  const { result } = renderHook(() => useUnsavedChanges(true, () => {}, true));
  act(() => result.current.requestLeave(leave));
  act(() => vi.runAllTimers());
  expect(result.current.confirmOpen).toBe(true);
  act(() => result.current.cancelDiscard());
  act(() => result.current.confirmDiscard());
  expect(leave).not.toHaveBeenCalled();
});
