/**
 * The multi-select behind the hint filters, for the case no page test reaches: the options change.
 */
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useChoices } from "../src/hooks/useChoices";

it("ignores a choice whose option left the list", () => {
  const { result, rerender } = renderHook(({ options }) => useChoices(options), {
    initialProps: { options: ["א", "ב"] },
  });
  act(() => result.current.toggle("ב"));
  expect(result.current.chosen).toEqual(["ב"]);
  rerender({ options: ["א"] });
  expect(result.current.chosen).toEqual([]);
});
