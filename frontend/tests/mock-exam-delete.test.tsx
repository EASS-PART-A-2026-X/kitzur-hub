/**
 * Deleting a mock exam that has attempts: its attempts are gone with it, so nothing may ask the
 * server for them again (that request answers 404).
 */
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { queryKeys } from "../src/api/keys";
import { Providers } from "../src/app/Providers";
import { createQueryClient } from "../src/app/queryClient";
import { useDeleteMockExam, useMockExamAttempts, useMockExams } from "../src/hooks/useMockExams";
import {
  MOCK_EXAM_SUMMARY,
  PARTIAL_EXAM_SUMMARY,
  SUBMITTED_ATTEMPT_SUMMARY,
} from "./mockExamFixtures";
import { serveMockExamHub } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const COURSE_ID = 1;
const EXAM_ID = PARTIAL_EXAM_SUMMARY.id;
const ATTEMPTS = { [EXAM_ID]: [SUBMITTED_ATTEMPT_SUMMARY] };

/**
 * Mount the exam list, one exam's attempts and the delete mutation as separate subscribers.
 *
 * @returns The shared query client and the mutation's rendered hook.
 */
async function mountSubscribers() {
  const client = createQueryClient();
  /** Share one query client between the hooks. */
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers queryClient={client} env="test">
      {children}
    </Providers>
  );
  const exams = renderHook(() => useMockExams(COURSE_ID), { wrapper });
  const attempts = renderHook(() => useMockExamAttempts(EXAM_ID, true), { wrapper });
  const destroy = renderHook(() => useDeleteMockExam(COURSE_ID), { wrapper });
  await waitFor(() => expect(exams.result.current.isSuccess).toBe(true));
  await waitFor(() => expect(attempts.result.current.isSuccess).toBe(true));
  return { client, destroy: destroy.result };
}

describe("Deleting a mock exam with attempts", () => {
  it("drops the cached attempts without refetching them and refreshes the exam list", async () => {
    const calls = serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY }], [], ATTEMPTS);
    const { client, destroy } = await mountSubscribers();
    expect(calls).toMatchObject({ examReads: 1, attemptReads: [EXAM_ID] });

    await act(() => destroy.current.mutateAsync(EXAM_ID));

    expect(calls).toMatchObject({ deletes: [EXAM_ID], examReads: 2, attemptReads: [EXAM_ID] });
    expect(client.getQueryState(queryKeys.mockExams.attempts(EXAM_ID))).toBeUndefined();
    expect(client.getQueryData(queryKeys.mockExams.byCourse(COURSE_ID))).toEqual([]);
  });

  it("keeps the cached attempts and refreshes the exam list when the delete fails", async () => {
    const calls = serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY }], [], ATTEMPTS);
    server.use(
      http.delete(apiUrl(`/mock-exams/${EXAM_ID}`), () => new HttpResponse(null, { status: 500 })),
    );
    const { client, destroy } = await mountSubscribers();

    await act(() => expect(destroy.current.mutateAsync(EXAM_ID)).rejects.toThrow());

    expect(calls.examReads).toBe(2);
    expect(client.getQueryData(queryKeys.mockExams.attempts(EXAM_ID))).toEqual(ATTEMPTS[EXAM_ID]);
    expect(client.getQueryData(queryKeys.mockExams.byCourse(COURSE_ID))).toHaveLength(1);
  });

  it("takes the card off the page before the list answers, so it cannot ask again", async () => {
    const calls = serveMockExamHub(
      [{ ...MOCK_EXAM_SUMMARY }, { ...PARTIAL_EXAM_SUMMARY }],
      [],
      ATTEMPTS,
    );
    renderRoute("/courses/1/exams");
    const { title } = PARTIAL_EXAM_SUMMARY;
    const card = await screen.findByRole("article", { name: title });
    await within(card).findByRole("link", { name: "התוצאה האחרונה" });
    server.use(http.get(apiUrl("/courses/1/mock-exams"), () => delay("infinite")));

    await userEvent.click(within(card).getByRole("button", { name: `פעולות על ${title}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));

    await waitFor(() => expect(card).not.toBeInTheDocument());
    expect(calls).toMatchObject({ deletes: [EXAM_ID], attemptReads: [EXAM_ID] });
  });
});
