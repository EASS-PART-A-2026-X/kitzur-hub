/**
 * A number out of range stays as typed and is explained; it is never changed or sent.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { MATERIAL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const YEAR_ERROR = "הזינו שנה בין 2000 ל-2100.";

describe("numbers out of range", () => {
  it("keeps a weight of 150 and asks for 0 to 100", async () => {
    const bodies: unknown[] = [];
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])),
      http.post(apiUrl("/courses/1/tasks"), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    await userEvent.type(screen.getByLabelText(/כותרת/), "EX3");
    const weight = screen.getByLabelText(/משקל/);
    await userEvent.type(weight, "150");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await screen.findByText("הזינו מספר בין 0 ל-100.")).toBeInTheDocument();
    expect(weight).toHaveValue("150");
    expect(bodies).toEqual([]);

    await userEvent.clear(weight);
    await userEvent.type(weight, "100");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    await waitFor(() => expect(bodies).toEqual([expect.objectContaining({ weight_pct: 100 })]));
  });

  it("keeps an exam year of 26, explains it after leaving the field and does not upload", async () => {
    let uploads = 0;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json([])),
      http.post(apiUrl("/courses/1/materials"), () => {
        uploads += 1;
        return HttpResponse.json(MATERIAL, { status: 201 });
      }),
    );
    renderRoute("/courses/1/materials");
    await screen.findByText("גררו לכאן סילבוס או מבחני עבר");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input");
    await userEvent.upload(input, new File(["x"], "exam.pdf"));
    await userEvent.click(await screen.findByRole("button", { name: "מבחן עבר" }));
    const year = screen.getByLabelText("שנת המבחן");
    await userEvent.type(year, "26");
    expect(screen.queryByText(YEAR_ERROR)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    expect(await screen.findByText(YEAR_ERROR)).toBeInTheDocument();
    expect(year).toHaveValue("26");
    expect(uploads).toBe(0);

    await userEvent.clear(year);
    await userEvent.type(year, "2026");
    await userEvent.click(screen.getByRole("button", { name: "העלאה" }));
    await waitFor(() => expect(uploads).toBe(1));
  });

  it("keeps an exam year of 26 in the date dialog and does not save it", async () => {
    let saves = 0;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json([{ ...MATERIAL, kind: "past_exam", filename: "exam.pdf" }]),
      ),
      http.patch(apiUrl("/materials/3"), () => {
        saves += 1;
        return HttpResponse.json(MATERIAL);
      }),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("button", { name: "עריכת המועד: exam.pdf" }));
    const dialog = await screen.findByRole("dialog");
    const year = within(dialog).getByLabelText("שנת המבחן");
    await userEvent.type(year, "26");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    expect(await within(dialog).findByText(YEAR_ERROR)).toBeInTheDocument();
    expect(year).toHaveValue("26");
    expect(saves).toBe(0);
  });
});
