/**
 * Materials page: upload with a kind, list, text preview, kind change.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Material } from "../src/api/types";
import { MATERIAL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/**
 * Serve the course and a mutable material list.
 *
 * @param materials Materials to list; tests mutate it to simulate uploads.
 */
function serveMaterials(materials: Material[]) {
  serveFrame();
  server.use(http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json(materials)));
}

/** The hidden file input inside the drop zone. */
const fileInput = () =>
  document.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;

describe("Materials page", () => {
  it("lists materials with their size", async () => {
    serveMaterials([MATERIAL]);
    renderRoute("/courses/1/materials");
    expect(await screen.findByText("syllabus.pdf")).toBeInTheDocument();
    expect(screen.getByText(/6 עמודים/)).toBeInTheDocument();
  });

  it("explains what materials are for when there are none", async () => {
    serveMaterials([]);
    renderRoute("/courses/1/materials");
    expect(await screen.findByText(/העלו סילבוס ומבחנים קודמים/)).toBeInTheDocument();
  });

  it("uploads with the chosen kind", async () => {
    const materials: Material[] = [];
    let kind: FormDataEntryValue | null = null;
    serveMaterials(materials);
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        kind = (await request.formData()).get("kind");
        const created = { ...MATERIAL, kind: "past_exam" as const, filename: "exam.pdf" };
        materials.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.click(screen.getByText("מבחן קודם"));
    expect(screen.getByText("גררו לכאן מבחנים קודמים")).toBeInTheDocument();
    await userEvent.upload(fileInput(), new File(["%PDF"], "exam.pdf"));
    expect(await screen.findByText("חולצו 10492 תווים מ-6 עמודים")).toBeInTheDocument();
    expect(kind).toBe("past_exam");
    // Once in the upload results and once in the refreshed list.
    expect(await screen.findAllByText("exam.pdf")).toHaveLength(2);
  });

  it("keeps the kind each file was dropped with while earlier uploads run", async () => {
    const kinds: (FormDataEntryValue | null)[] = [];
    let releaseFirst: () => void = () => {};
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    serveMaterials([]);
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        kinds.push((await request.formData()).get("kind"));
        if (kinds.length === 1) await firstHeld;
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), [new File(["%PDF"], "a.pdf"), new File(["%PDF"], "b.pdf")]);
    await waitFor(() => expect(kinds).toHaveLength(1));
    await userEvent.click(screen.getByText("מבחן קודם"));
    releaseFirst();
    await waitFor(() => expect(kinds).toEqual(["syllabus", "syllabus"]));
  });

  it("shows the server's reason for an unreadable PDF", async () => {
    serveMaterials([]);
    server.use(
      http.post(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json({ detail: "the PDF has no text layer" }, { status: 422 }),
      ),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), new File(["%PDF"], "scan.pdf"));
    expect(await screen.findByText(/לא הצלחנו לעבד את התוכן/)).toBeInTheDocument();
  });

  it("previews the extracted text", async () => {
    serveMaterials([MATERIAL]);
    server.use(
      http.get(apiUrl("/materials/3"), () =>
        HttpResponse.json({ ...MATERIAL, text: "שבוע 1: מבוא\nשבוע 2: רגרסיה" }),
      ),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("button", { name: /הצגת הטקסט שחולץ/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/שבוע 2: רגרסיה/)).toBeInTheDocument();
  });

  it("changes a material's kind inline", async () => {
    let patched: unknown = null;
    serveMaterials([MATERIAL]);
    server.use(
      http.patch(apiUrl("/materials/3"), async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ ...MATERIAL, kind: "past_exam" });
      }),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("combobox", { name: "סוג: syllabus.pdf" }));
    await userEvent.click(await screen.findByRole("option", { name: "מבחן קודם" }));
    await waitFor(() => expect(patched).toEqual({ kind: "past_exam" }));
  });

  it("uploads a past exam with its year and term", async () => {
    let form: FormData | null = null;
    serveMaterials([]);
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        form = await request.formData();
        return HttpResponse.json({ ...MATERIAL, kind: "past_exam" }, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    expect(screen.queryByLabelText("שנת המבחן")).toBeNull();
    await userEvent.click(screen.getByText("מבחן קודם"));
    await userEvent.type(screen.getByLabelText("שנת המבחן"), "2026");
    await userEvent.click(screen.getByRole("combobox", { name: "מועד" }));
    await userEvent.click(await screen.findByRole("option", { name: "סמסטר ב' · מועד א'" }));
    await userEvent.upload(fileInput(), new File(["%PDF"], "exam.pdf"));
    await waitFor(() => expect(form).not.toBeNull());
    const sent = form as unknown as FormData;
    expect(sent.get("kind")).toBe("past_exam");
    expect(sent.get("exam_year")).toBe("2026");
    expect(sent.get("exam_term")).toBe("sem_b_moed_a");
  });

  it("sends no exam date with a syllabus", async () => {
    let form: FormData | null = null;
    serveMaterials([]);
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        form = await request.formData();
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.click(screen.getByText("מבחן קודם"));
    await userEvent.type(screen.getByLabelText("שנת המבחן"), "2026");
    await userEvent.click(screen.getByText("סילבוס"));
    await userEvent.upload(fileInput(), new File(["%PDF"], "syllabus.pdf"));
    await waitFor(() => expect(form).not.toBeNull());
    expect((form as unknown as FormData).has("exam_year")).toBe(false);
  });

  it("tags a past exam with its date and notes the images in its PDF", async () => {
    serveMaterials([
      {
        ...MATERIAL,
        kind: "past_exam",
        filename: "exam.pdf",
        exam_year: 2026,
        exam_term: "sem_a_moed_b",
        image_count: 3,
      },
    ]);
    renderRoute("/courses/1/materials");
    expect(await screen.findByText("2026 · סמסטר א' · מועד ב'")).toBeInTheDocument();
    expect(screen.getByText(/זוהו 3 איורים ב-PDF/)).toBeInTheDocument();
  });

  it("shows no date tag or image notice on a syllabus, even one with images", async () => {
    serveMaterials([{ ...MATERIAL, image_count: 3 }]);
    renderRoute("/courses/1/materials");
    await screen.findByText("syllabus.pdf");
    expect(screen.queryByText(/איורים/)).toBeNull();
    expect(screen.queryByRole("button", { name: /עריכת מועד המבחן/ })).toBeNull();
  });

  it("edits a past exam's date", async () => {
    let patched: unknown = null;
    serveMaterials([{ ...MATERIAL, kind: "past_exam", filename: "exam.pdf" }]);
    server.use(
      http.patch(apiUrl("/materials/3"), async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ ...MATERIAL, kind: "past_exam", exam_year: 2025 });
      }),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(
      await screen.findByRole("button", { name: "עריכת מועד המבחן: exam.pdf" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("שנת המבחן"), "2025");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(patched).toEqual({ exam_year: 2025, exam_term: null }));
    expect(await screen.findByText("מועד המבחן נשמר.")).toBeInTheDocument();
  });

  it("shows a rejected exam year under its input", async () => {
    serveMaterials([{ ...MATERIAL, kind: "past_exam", filename: "exam.pdf" }]);
    server.use(
      http.patch(apiUrl("/materials/3"), () =>
        HttpResponse.json(
          {
            detail: [
              {
                type: "less_than_equal",
                loc: ["body", "exam_year"],
                msg: "Input should be less than or equal to 2100",
                ctx: { le: 2100 },
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(
      await screen.findByRole("button", { name: "עריכת מועד המבחן: exam.pdf" }),
    );
    const dialog = await screen.findByRole("dialog");
    const year = within(dialog).getByLabelText("שנת המבחן");
    await userEvent.type(year, "2025");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(year).toHaveAttribute("aria-invalid", "true"));
    expect(dialog).toBeInTheDocument();
  });
});
