/**
 * Materials page: a kind and remove button per waiting file, undo of an erased date, duplicates.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { Material, MaterialUpdate } from "../src/api/types";
import { MATERIAL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const EXAM: Material = {
  ...MATERIAL,
  kind: "past_exam",
  filename: "exam.pdf",
  exam_year: 2026,
  exam_term: "sem_a_moed_a",
};

let stored: Material = EXAM;
let patches: MaterialUpdate[] = [];

/** Choose files in the drop zone. */
async function hold(...names: string[]) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  await userEvent.upload(
    input,
    names.map((name) => new File(["%PDF"], name)),
  );
}

/** Pick an option of a select. */
async function pick(select: string, option: string) {
  await userEvent.click(await screen.findByRole("combobox", { name: select }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

beforeEach(() => {
  stored = EXAM;
  patches = [];
  serveFrame();
  server.use(
    http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json([stored])),
    http.patch(apiUrl("/materials/3"), async ({ request }) => {
      const changes = (await request.json()) as MaterialUpdate;
      patches.push(changes);
      stored = { ...stored, ...changes } as Material;
      if (stored.kind === "syllabus") stored = { ...stored, exam_year: null, exam_term: null };
      return HttpResponse.json(stored);
    }),
  );
});

describe("Materials page changes", () => {
  it("uploads each file with its own kind and date, without the removed one", async () => {
    const sent: FormData[] = [];
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        sent.push(await request.formData());
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText("exam.pdf");
    await hold("a.pdf", "b.pdf", "c.pdf");
    expect(await screen.findByText(/הקבצים עוד לא הועלו/)).toBeInTheDocument();
    const removeB = screen.getByRole("button", { name: /הסרה מהרשימה: .*b\.pdf/ });
    await userEvent.click(removeB);
    expect(screen.queryByText("b.pdf")).toBeNull();
    expect(screen.getByRole("button", { name: /הסרה מהרשימה: .*c\.pdf/ })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    const date = screen.getByRole("group", { name: /מועד המבחן: .*c\.pdf/ });
    await userEvent.type(within(date).getByLabelText("שנת המבחן"), "2025");
    await userEvent.click(screen.getByRole("combobox", { name: /סוג הקובץ להעלאה: .*a\.pdf/ }));
    await userEvent.click(await screen.findByRole("option", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((form) => [form.get("kind"), form.get("exam_year")])).toEqual([
      ["syllabus", null],
      ["past_exam", "2025"],
    ]);
  });

  it("asks before leaving the page with files that were not uploaded", async () => {
    const { router } = renderRoute("/courses/1/materials");
    await screen.findByText("exam.pdf");
    await hold("a.pdf");
    await screen.findByText("a.pdf");
    await act(() => router.navigate("/courses/1/tasks"));
    await userEvent.click(await screen.findByRole("button", { name: "להישאר בדף" }));
    expect(router.state.location.pathname).toBe("/courses/1/materials");
    expect(screen.getByText("a.pdf")).toBeInTheDocument();
    await act(() => router.navigate("/courses/1/tasks"));
    await userEvent.click(await screen.findByRole("button", { name: "לעזוב בלי להעלות" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1/tasks"));
  });

  it("says how many files still need a kind before it offers to upload", async () => {
    renderRoute("/courses/1/materials");
    await screen.findByText("exam.pdf");
    await hold("a.pdf", "b.pdf");
    await userEvent.click(await screen.findByRole("combobox", { name: /להעלאה: .*a\.pdf/ }));
    await userEvent.click(await screen.findByRole("option", { name: "סילבוס" }));
    expect(screen.getByText("נשאר לבחור סוג לקובץ אחד.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "העלאה" })).toBeNull();
  });

  it("undoes a kind change that erased the exam date", async () => {
    renderRoute("/courses/1/materials");
    await pick("סוג: exam.pdf", "סילבוס");
    expect(await screen.findByText(/ומועד המבחן נמחק/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "ביטול הפעולה" }));
    expect(await screen.findByText("2026 · סמסטר א' · מועד א'")).toBeInTheDocument();
    expect(patches.at(-1)).toEqual({
      kind: "past_exam",
      exam_year: 2026,
      exam_term: "sem_a_moed_a",
    });
  });

  it("names the stored copy of a duplicate and applies the new kind to it", async () => {
    server.use(
      http.post(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json({ detail: { message: "duplicate", material_id: 3 } }, { status: 409 }),
      ),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText("exam.pdf");
    await hold("again.pdf");
    await userEvent.click(await screen.findByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    expect(await screen.findByText(/כבר הועלה.*exam\.pdf.*"מבחן עבר"/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: 'שינוי הסוג ל"סילבוס"' }));
    expect(await screen.findByText(/כבר הועלה.*"סילבוס"/)).toBeInTheDocument();
    expect(patches).toEqual([{ kind: "syllabus" }]);
    expect(screen.queryByRole("button", { name: /שינוי הסוג/ })).toBeNull();
  });
});
