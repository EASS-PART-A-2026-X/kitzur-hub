/**
 * The upload queue sends one item at a time, whoever asks: a first pass, a retry or both at once.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { UPLOAD_STATUS } from "../src/config/constants";
import { useUploadQueue } from "../src/hooks/useUploadQueue";

/** An item is its own name. @param item The item. */
const nameOf = (item: string) => item;

it("sends a retry and new files one after the other", async () => {
  const sent: string[] = [];
  const replies: { resolve: () => void; reject: (error: Error) => void }[] = [];
  /** Record an item and hold its reply. @param item The item. */
  const upload = (item: string) => {
    sent.push(item);
    return new Promise<void>((resolve, reject) => {
      replies.push({ resolve, reject });
    });
  };
  const { result } = renderHook(() => useUploadQueue(upload, nameOf));

  act(() => void result.current.add(["a"]));
  await waitFor(() => expect(sent).toEqual(["a"]));
  await act(async () => replies[0].reject(new Error("offline")));
  const [failed] = result.current.rows;
  expect(failed.status).toBe(UPLOAD_STATUS.ERROR);

  act(() => {
    void result.current.add(["b"]);
    void result.current.retry(failed.key);
    void result.current.retry(failed.key);
    void result.current.add(["c"]);
  });
  await waitFor(() => expect(sent).toEqual(["a", "b"]));
  await act(async () => replies[1].resolve());
  expect(sent).toEqual(["a", "b", "a"]);
  await act(async () => replies[2].resolve());
  expect(sent).toEqual(["a", "b", "a", "c"]);
  await act(async () => replies[3].resolve());
  expect(result.current.rows.map((row) => row.status)).toEqual(
    result.current.rows.map(() => UPLOAD_STATUS.DONE),
  );
});
