/**
 * Upload retry, backend-matched accept lists and plural/copy rules on Materials and AddLectureModal.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { MATERIAL_EXTENSIONS, ROUTES, TRANSCRIPT_EXTENSIONS } from "../src/config/constants";
import { COURSE, LECTURE, MATERIAL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/**
 * Find the hidden file input inside a container or the document.
 *
 * @param root Container to query, defaulting to document.
 * @returns The file input element.
 */
function fileInput(root: ParentNode = document): HTMLInputElement {
  const input = root.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  return input;
}

describe("Upload retries and file acceptance", () => {
  it("retries one failed material with its bound fields and never resends succeeded files", async () => {
    const sent: Array<{ name: string; kind: FormDataEntryValue | null }> = [];
    let failSecond = true;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        const form = await request.formData();
        const file = form.get("file") as File;
        sent.push({ name: file.name, kind: form.get("kind") });
        if (file.name === "b.pdf" && failSecond) {
          return HttpResponse.json({ detail: "boom" }, { status: 500 });
        }
        return HttpResponse.json({ ...MATERIAL, filename: file.name }, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), [
      new File(["%PDF-a"], "a.pdf", { type: "application/pdf" }),
      new File(["%PDF-b"], "b.pdf", { type: "application/pdf" }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "מבחן עבר" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));

    expect(await screen.findByRole("button", { name: "נסו שוב: b.pdf" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "נסו שוב: a.pdf" })).toBeNull();
    // Only one file failed, so "retry all failed" does not appear.
    expect(screen.queryByRole("button", { name: "נסו שוב את כל מה שנכשל" })).toBeNull();
    // Writes never retry automatically on their own.
    expect(sent).toHaveLength(2);

    failSecond = false;
    await userEvent.click(screen.getByRole("button", { name: "נסו שוב: b.pdf" }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toEqual({ name: "b.pdf", kind: "past_exam" });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "נסו שוב: b.pdf" })).toBeNull(),
    );
  });

  it("offers 'retry all failed' when several files fail and skips already succeeded files", async () => {
    const sent: string[] = [];
    let failOnFirstPass = true;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        const file = (await request.formData()).get("file") as File;
        sent.push(file.name);
        if (failOnFirstPass && file.name !== "ok.pdf") {
          return HttpResponse.json({ detail: "boom" }, { status: 500 });
        }
        return HttpResponse.json({ ...MATERIAL, filename: file.name }, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), [
      new File(["1"], "ok.pdf", { type: "application/pdf" }),
      new File(["2"], "bad1.pdf", { type: "application/pdf" }),
      new File(["3"], "bad2.pdf", { type: "application/pdf" }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));

    const retryAll = await screen.findByRole("button", { name: "נסו שוב את כל מה שנכשל" });
    expect(screen.getByRole("button", { name: "נסו שוב: bad1.pdf" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "נסו שוב: bad2.pdf" })).toBeInTheDocument();
    expect(sent).toEqual(["ok.pdf", "bad1.pdf", "bad2.pdf"]);

    failOnFirstPass = false;
    await userEvent.click(retryAll);
    await waitFor(() => expect(sent).toHaveLength(5));
    expect(sent.slice(3)).toEqual(["bad1.pdf", "bad2.pdf"]);
    expect(sent.filter((name) => name === "ok.pdf")).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "נסו שוב את כל מה שנכשל" })).toBeNull(),
    );
  });

  it("retries failed lecture uploads in AddLectureModal without resending succeeded ones", async () => {
    const sent: string[] = [];
    let failSecond = true;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), async ({ request }) => {
        const file = (await request.formData()).get("file") as File;
        sent.push(file.name);
        if (file.name === "lec2.md" && failSecond) {
          return HttpResponse.json({ detail: "boom" }, { status: 500 });
        }
        return HttpResponse.json({ ...LECTURE, title: file.name }, { status: 201 });
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog");
    await userEvent.upload(fileInput(dialog), [
      new File(["a"], "lec1.md", { type: "text/markdown" }),
      new File(["b"], "lec2.md", { type: "text/markdown" }),
    ]);

    const retry = await within(dialog).findByRole("button", { name: "נסו שוב: lec2.md" });
    expect(within(dialog).queryByRole("button", { name: "נסו שוב: lec1.md" })).toBeNull();
    failSecond = false;
    await userEvent.click(retry);
    await waitFor(() => expect(sent).toEqual(["lec1.md", "lec2.md", "lec2.md"]));
  });

  it("offers to check whether a file was saved when the connection drops", async () => {
    serveFrame();
    server.use(http.post(apiUrl("/courses/1/materials"), () => HttpResponse.error()));
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), new File(["a"], "a.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    await userEvent.click(await screen.findByRole("button", { name: "בדיקה אם נשמר" }));
    expect(await screen.findByText(/הנתונים בדף עודכנו/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "נסו שוב: a.pdf" })).toBeInTheDocument();
  });

  it("offers a retry only for errors that another try can fix", async () => {
    const statuses: Record<string, number> = {
      "a.pdf": 409,
      "b.pdf": 413,
      "c.pdf": 415,
      "e.pdf": 422,
    };
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/materials"), async ({ request }) => {
        const { name } = (await request.formData()).get("file") as File;
        return HttpResponse.json({ detail: "no" }, { status: statuses[name] ?? 500 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(
      fileInput(),
      ["a.pdf", "b.pdf", "c.pdf", "e.pdf", "d.pdf"].map(
        (name) => new File([name], name, { type: "application/pdf" }),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    expect(await screen.findByRole("button", { name: "נסו שוב: d.pdf" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^נסו שוב/ })).toHaveLength(1);
  });

  it("sends waiting materials to their own course after a course switch", async () => {
    serveFrame({ courses: [COURSE, { ...COURSE, id: 2 }] });
    let release = () => {};
    const firstReply = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sentTo: unknown[] = [];
    server.use(
      http.post(apiUrl("/courses/:courseId/materials"), async ({ params }) => {
        sentTo.push(params.courseId);
        await firstReply;
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    const { router } = renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), [
      new File(["1"], "a.pdf", { type: "application/pdf" }),
      new File(["2"], "b.pdf", { type: "application/pdf" }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    await waitFor(() => expect(sentTo).toHaveLength(1));
    await act(() => router.navigate("/courses/2/materials"));
    release();
    await waitFor(() => expect(sentTo).toEqual(["1", "1"]));
  });

  it("aligns the materials accept list with backend formats and rejects unsupported drops locally", async () => {
    let posted = 0;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/materials"), () => {
        posted += 1;
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    expect(fileInput()).toHaveAttribute("accept", MATERIAL_EXTENSIONS.join(","));

    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      fileInput(),
      new File(["fake"], "notes.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
    );
    expect(await screen.findByText("סוג הקובץ אינו נתמך.")).toBeInTheDocument();
    expect(screen.queryByText("הקובץ גדול מדי.")).toBeNull();
    expect(screen.queryByText("מה סוג הקובץ?")).toBeNull();
    expect(screen.queryByRole("button", { name: /נסו שוב/ })).toBeNull();
    expect(posted).toBe(0);
  });

  it("aligns AddLectureModal accept list and link label copy", async () => {
    let posted = 0;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () => {
        posted += 1;
        return HttpResponse.json(LECTURE, { status: 201 });
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog");

    expect(fileInput(dialog)).toHaveAttribute("accept", TRANSCRIPT_EXTENSIONS.join(","));
    expect(within(dialog).getByLabelText("קישור לסרטון ב-YouTube")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/^או קישור/)).toBeNull();

    const user = userEvent.setup({ applyAccept: false });
    await user.upload(fileInput(dialog), new File(["%PDF"], "slides.pdf", { type: "text/plain" }));
    expect(await within(dialog).findByText("סוג הקובץ אינו נתמך.")).toBeInTheDocument();
    expect(posted).toBe(0);
  });

  it("uses Hebrew plurals for one held file and for extracted page counts", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json({ ...MATERIAL, char_count: 100, page_count: 1 }, { status: 201 }),
      ),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText(/העלו סילבוס/);
    await userEvent.upload(fileInput(), new File(["%PDF"], "one.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("קובץ אחד מוכן להעלאה")).toBeInTheDocument();
    expect(screen.queryByText(/1 קבצים/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "סילבוס" }));
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    expect(await screen.findByText("חולצו 100 תווים מעמוד אחד")).toBeInTheDocument();
  });
});
