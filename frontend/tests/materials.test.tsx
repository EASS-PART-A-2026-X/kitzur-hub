/**
 * Materials page: stepped upload (drop, kind, date, upload), list, text preview, kind change.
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

/**
 * The hidden file input inside the drop zone.
 *
 * @returns The input.
 */
function fileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  return input;
}

/**
 * Drop files on the form, pick their kind and wait until they are held.
 *
 * @param files Files to drop.
 * @param kind The kind button label.
 */
async function holdAs(files: File[], kind: string) {
  await userEvent.upload(fileInput(), files);
  await userEvent.click(await screen.findByRole("button", { name: kind }));
}

/** Click the form's final "upload" button. */
const clickUpload = () => userEvent.click(screen.getByRole("button", { name: "העלאה" }));

/**
 * Serve an upload endpoint that records each request's form data.
 *
 * @param forms Receives each upload's form data.
 * @param created The material returned for every upload.
 */
function recordUploads(forms: FormData[], created: Material = MATERIAL) {
  server.use(
    http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
      forms.push(await request.formData());
      return HttpResponse.json(created, { status: 201 });
    }),
  );
}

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
    expect(await screen.findByText(/העלו סילבוס ומבחני עבר/)).toBeInTheDocument();
  });

  it("holds dropped files and uploads them with the chosen kind only on the final click", async () => {
    const materials: Material[] = [];
    const forms: FormData[] = [];
    serveMaterials(materials);
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        forms.push(await request.formData());
        const created = { ...MATERIAL, kind: "past_exam" as const, filename: "exam.pdf" };
        materials.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    expect(screen.queryByText("מה סוג הקובץ?")).toBeNull();
    await userEvent.upload(fileInput(), new File(["%PDF"], "exam.pdf"));
    const held = await screen.findByRole("list", { name: "קבצים שמוכנים להעלאה" });
    expect(within(held).getByText("exam.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "העלאה" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    expect(screen.getByRole("button", { name: "מבחן עבר" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(forms).toHaveLength(0);
    await clickUpload();
    expect(await screen.findByText("חולצו 10492 תווים מ-6 עמודים")).toBeInTheDocument();
    expect(forms.map((form) => form.get("kind"))).toEqual(["past_exam"]);
    // Once in the upload results and once in the refreshed list; the form is back at its first step.
    expect(await screen.findAllByText("exam.pdf")).toHaveLength(2);
    expect(screen.queryByText("מה סוג הקובץ?")).toBeNull();
  });

  it("clears the held files without uploading", async () => {
    const forms: FormData[] = [];
    serveMaterials([]);
    recordUploads(forms);
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), [new File(["%PDF"], "a.pdf"), new File(["%PDF"], "b.pdf")]);
    expect(await screen.findByText("שני קבצים מוכנים להעלאה")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "ניקוי הרשימה" }));
    expect(screen.queryByText("a.pdf")).toBeNull();
    expect(forms).toHaveLength(0);
  });

  it("keeps the kind bound at the upload click while earlier uploads run", async () => {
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
    await holdAs([new File(["%PDF"], "a.pdf"), new File(["%PDF"], "b.pdf")], "סילבוס");
    await clickUpload();
    await waitFor(() => expect(kinds).toHaveLength(1));
    await holdAs([new File(["%PDF"], "c.pdf")], "מבחן עבר");
    await clickUpload();
    releaseFirst();
    // Each click starts its own sequential run, so the second batch may overtake the held file.
    await waitFor(() => expect([...kinds].sort()).toEqual(["past_exam", "syllabus", "syllabus"]));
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
    await holdAs([new File(["%PDF"], "scan.pdf")], "סילבוס");
    await clickUpload();
    expect(await screen.findByText(/לא הצלחנו לקרוא את התוכן/)).toBeInTheDocument();
  });

  it("previews the extracted text", async () => {
    serveMaterials([MATERIAL]);
    server.use(
      http.get(apiUrl("/materials/3"), () =>
        HttpResponse.json({ ...MATERIAL, text: "שבוע 1: מבוא\nשבוע 2: רגרסיה" }),
      ),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("button", { name: /הטקסט שחולץ/ }));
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
    await userEvent.click(await screen.findByRole("option", { name: "מבחן עבר" }));
    await waitFor(() => expect(patched).toEqual({ kind: "past_exam" }));
  });

  it("uploads a past exam with its year and term", async () => {
    const forms: FormData[] = [];
    serveMaterials([]);
    recordUploads(forms, { ...MATERIAL, kind: "past_exam" });
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), new File(["%PDF"], "exam.pdf"));
    await screen.findByText("מה סוג הקובץ?");
    expect(screen.queryByLabelText("שנת המבחן")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    await userEvent.type(screen.getByLabelText("שנת המבחן"), "2026");
    await userEvent.click(screen.getByRole("combobox", { name: "מועד" }));
    await userEvent.click(await screen.findByRole("option", { name: "סמסטר ב' · מועד א'" }));
    expect(forms).toHaveLength(0);
    await clickUpload();
    await waitFor(() => expect(forms).toHaveLength(1));
    expect(forms[0]?.get("kind")).toBe("past_exam");
    expect(forms[0]?.get("exam_year")).toBe("2026");
    expect(forms[0]?.get("exam_term")).toBe("sem_b_moed_a");
    expect(screen.queryByLabelText("שנת המבחן")).toBeNull();
  });

  it("sends no exam date with a syllabus", async () => {
    const forms: FormData[] = [];
    serveMaterials([]);
    recordUploads(forms);
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await holdAs([new File(["%PDF"], "syllabus.pdf")], "מבחן עבר");
    await userEvent.type(screen.getByLabelText("שנת המבחן"), "2026");
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await clickUpload();
    await waitFor(() => expect(forms).toHaveLength(1));
    expect(forms[0]?.get("kind")).toBe("syllabus");
    expect(forms[0]?.has("exam_year")).toBe(false);
  });

  it("keeps the typed year on a repeated kind click and empties it after a kind switch", async () => {
    serveMaterials([]);
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await holdAs([new File(["%PDF"], "exam.pdf")], "מבחן עבר");
    expect(screen.getByRole("group", { name: "מה סוג הקובץ?" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("שנת המבחן"), "2026");
    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    expect(screen.getByLabelText("שנת המבחן")).toHaveValue("2026");
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    expect(screen.getByLabelText("שנת המבחן")).toHaveValue("");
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
    expect(screen.getByText(/ב-PDF יש 3 איורים/)).toBeInTheDocument();
  });

  it("shows no date tag or image notice on a syllabus, even one with images", async () => {
    serveMaterials([{ ...MATERIAL, image_count: 3 }]);
    renderRoute("/courses/1/materials");
    await screen.findByText("syllabus.pdf");
    expect(screen.queryByText(/איורים/)).toBeNull();
    expect(screen.queryByRole("button", { name: /עריכת המועד/ })).toBeNull();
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
    await userEvent.click(await screen.findByRole("button", { name: "עריכת המועד: exam.pdf" }));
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
    await userEvent.click(await screen.findByRole("button", { name: "עריכת המועד: exam.pdf" }));
    const dialog = await screen.findByRole("dialog");
    const year = within(dialog).getByLabelText("שנת המבחן");
    await userEvent.type(year, "2025");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(year).toHaveAttribute("aria-invalid", "true"));
    expect(dialog).toBeInTheDocument();
  });
});
