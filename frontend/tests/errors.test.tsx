/**
 * Error classification in the API layer.
 */
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ApiError, fromNetworkFailure, fromResponse } from "../src/api/errors";
import { Providers } from "../src/app/Providers";
import { createQueryClient, shouldRetry } from "../src/app/queryClient";
import { useErrorMessage } from "../src/hooks/useErrorMessage";

/**
 * App providers (i18n included) for hook tests.
 *
 * @param props Children to wrap.
 * @returns The wrapped children.
 */
const Wrapper = ({ children }: { children: ReactNode }) => (
  <Providers queryClient={createQueryClient()} env="test">
    {children}
  </Providers>
);

const FASTAPI_422 = {
  detail: [
    {
      type: "string_too_long",
      loc: ["body", "name"],
      msg: "String should have at most 80 characters",
      ctx: { max_length: 80 },
    },
    { type: "missing", loc: ["body", "code"], msg: "Field required" },
  ],
};

describe("fromResponse", () => {
  it("parses FastAPI 422 bodies into field errors", () => {
    const error = fromResponse(422, FASTAPI_422);
    expect(error.kind).toBe("validation");
    expect(error.fieldErrors.map((f) => [f.field, f.type])).toEqual([
      ["name", "string_too_long"],
      ["code", "missing"],
    ]);
    expect(error.fieldErrors[0].ctx).toEqual({ max_length: 80 });
  });

  it.each([
    [404, "not_found"],
    [409, "conflict"],
    [413, "too_large"],
    [415, "unsupported"],
    [500, "server"],
  ])("maps %i to %s", (status, kind) => {
    expect(fromResponse(status, { detail: "x" }).kind).toBe(kind);
  });
});

describe("403", () => {
  it("means protected demo content only for a delete", () => {
    expect(fromResponse(403, { detail: "x" }, "DELETE").kind).toBe("protected");
    expect(fromResponse(403, { detail: "x" }, "PUT").kind).toBe("server");
  });
});

describe("422 without field errors", () => {
  it("is a business-rule failure, not a form mistake", () => {
    const error = fromResponse(422, { detail: "the file contains no transcript text" });
    expect(error.kind).toBe("unprocessable");
    expect(error.fieldErrors).toEqual([]);
  });
});

describe("gateway errors from the proxy", () => {
  it("treats a proxy 502/503 (no JSON detail) as the backend being unreachable", () => {
    expect(fromResponse(502, "<html>Bad Gateway</html>").kind).toBe("unreachable");
    expect(fromResponse(503, undefined, "POST").kind).toBe("unreachable");
  });

  it("treats a proxy timeout on a write as an unknown outcome", () => {
    expect(fromResponse(504, "<html>Gateway Timeout</html>", "GET").kind).toBe("unreachable");
    expect(fromResponse(504, "<html>Gateway Timeout</html>", "PATCH").kind).toBe("unknown_outcome");
  });

  it("keeps a backend's own 502 (JSON detail) as a server error", () => {
    expect(fromResponse(502, { detail: "AI returned invalid data" }).kind).toBe("server");
  });
});

describe("queue and AI service errors", () => {
  it("maps 429 to rate_limited and a FastAPI 503 to service_unavailable", () => {
    expect(fromResponse(429, { detail: "Job queue is full" }, "POST").kind).toBe("rate_limited");
    expect(fromResponse(503, { detail: "AI service unavailable" }, "POST").kind).toBe(
      "service_unavailable",
    );
  });

  it("keeps a proxy 502/503 without detail as unreachable", () => {
    expect(fromResponse(503, "<html>Service Unavailable</html>", "POST").kind).toBe("unreachable");
    expect(fromResponse(502, "<html>Bad Gateway</html>", "POST").kind).toBe("unreachable");
  });

  it("gives each kind its own Hebrew message", () => {
    const { result } = renderHook(() => useErrorMessage(), { wrapper: Wrapper });
    const message = (error: ApiError) => result.current(error).summary;
    expect(message(fromResponse(429, { detail: "full" }))).toBe(
      "יש עומס כרגע. חכו כמה שניות ונסו שוב.",
    );
    expect(
      message(
        fromResponse(429, {
          detail: {
            code: "resource_exhausted",
            scope: "ai_calls",
            limit: 60,
            window_seconds: 3600,
            retry_after_seconds: 65,
            message: "limit reached",
          },
        }),
      ),
    ).toBe("הגעתם למגבלת השימוש השעתית ב-AI (עד 60 בקשות בשעה). נסו שוב בעוד כ-2 דק׳.");
    expect(
      message(
        fromResponse(429, {
          detail: {
            code: "resource_exhausted",
            scope: "lecture_summaries",
            limit: 5,
            window_seconds: 3600,
            retry_after_seconds: 15,
            message: "summary limit reached",
          },
        }),
      ),
    ).toBe("הגעתם למגבלת סיכומי ההרצאות השעתית (עד 5 סיכומים בשעה). נסו שוב בעוד כ-1 דק׳.");
    expect(message(fromResponse(503, { detail: "AI service unavailable" }))).toBe(
      "שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר.",
    );
    expect(message(fromResponse(503, undefined))).toBe(
      "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב.",
    );
  });

  it("says why a lecture link failed instead of the status's generic message", () => {
    const { result } = renderHook(() => useErrorMessage(), { wrapper: Wrapper });
    const message = (error: ApiError) => result.current(error).summary;
    const failure = (status: number, reason: string) =>
      message(fromResponse(status, { detail: { message: "x", reason } }));
    expect(failure(503, "blocked")).toBe(
      "YouTube חסם את הבקשה מהשרת. נסו שוב כשהאפליקציה רצה על המחשב שלכם.",
    );
    expect(failure(422, "no_captions")).toBe("לסרטון אין כתוביות, ולכן אין ממה לייבא תמלול.");
    expect(failure(422, "something_else")).toBe(message(fromResponse(422, { detail: "x" })));
  });
});

describe("fromNetworkFailure", () => {
  it("treats a failed read as unreachable and a failed write as unknown outcome", () => {
    expect(fromNetworkFailure("GET", new TypeError("fetch failed")).kind).toBe("unreachable");
    expect(fromNetworkFailure("POST", new TypeError("fetch failed")).kind).toBe("unknown_outcome");
  });
});

describe("shouldRetry", () => {
  it("retries transient read failures once and never retries client errors", () => {
    expect(shouldRetry(0, new ApiError("unreachable", null))).toBe(true);
    expect(shouldRetry(1, new ApiError("unreachable", null))).toBe(false);
    expect(shouldRetry(0, new ApiError("not_found", 404))).toBe(false);
    expect(shouldRetry(0, new ApiError("validation", 422))).toBe(false);
  });
});
