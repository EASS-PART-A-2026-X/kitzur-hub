# Frontend

Hebrew RTL web app built with React 19, TypeScript, Mantine, TanStack Query, React Router, and i18next. In Docker, `nginx` serves the built static files and proxies `/api` to `backend`.

## Where things live

Each folder has one job so UI components stay clean and easy to test:

- `src/config/constants.ts`: route patterns, upload limits, and constants. Values shared with the backend come from the generated `src/api/generated.ts`.
- `src/api/`: the only code that does HTTP (`client.ts`), error classification (`errors.ts`), query keys (`keys.ts`), friendly types (`types.ts`), and `schema.d.ts` (generated from `openapi.json`, never edit by hand).
- `src/hooks/`: all TanStack Query reads/writes and shared UI logic. Components never call `api/` directly.
- `src/pages/`: one route or tab per file, wired from hooks and components.
- `src/components/`: reusable UI with no data fetching.
- `src/i18n/`: all Hebrew UI strings (`locales/he.ts`), type-checked so missing keys fail compilation.
- `src/lib/`: pure helpers (`dates.ts` for Israel time, `format.ts`, `text.ts` for RTL text direction).
- `src/app/`: providers, theme, router, and query client retry policy.

## Why we built it this way

- **Generated API types (`openapi-typescript`):** Keeps frontend and backend contracts in lockstep; CI fails if `openapi.json` or `schema.d.ts` falls behind the backend.
- **Honest error handling (`api/errors.ts` + `useErrorMessage`):** If a `POST`/`PATCH`/`DELETE` loses the connection with no response, the server may already have saved the change. We classify that as `unknown_outcome` ("maybe saved, refresh first") and never auto-retry writes. Every write refetches its lists when it settles, even on error.
- **One `<QueryState>` wrapper:** Every data view handles loading, error with retry, empty state with next step, and content the same way.
- **`dirOf(text)` instead of `dir="auto"`:** Mixed Hebrew/English strings that start with an English word (like "BFS אלגוריתם") render backwards under `dir="auto"`. `lib/text.ts` picks RTL whenever the text contains Hebrew.
- **Same-origin `/api` behind nginx:** No CORS setup needed, and tests can verify real proxy failures (like a 502 when the backend stops).
- **Queue and AI errors get their own messages:** `429` becomes `rate_limited` ("busy right now, wait a few seconds"), and a `503` with FastAPI's JSON `detail` becomes `service_unavailable` (AI service down). A `502`/`503`/`504` without `detail` came from nginx, so it stays `unreachable` (or `unknown_outcome` for a write that timed out).

## Ask the lecture

- **Ask page (`pages/AskPage.tsx`, "יש לי שאלה"):** The student asks across all lectures or one (`?lectureId=` prefills it). Submit stays disabled while a course question is queued or running, so impatient clicks never start a second paid AI job.
- **Live progress (`useJobEvents` in `hooks/useJobEvents.ts`):** Opens an `EventSource` on `/api/jobs/{id}/events`. The backend sends named events, so each type has its own listener (`onmessage` would see nothing). Only measured facts are shown (segments found, characters received), never a fake percentage. A new `attempt_started` clears the failed attempt's steps, and contiguous `chars_received` events update in place.
- **Reload reconnect:** The running job is read from `GET /jobs`, not kept in local state, so a reload or a second tab reconnects and the stream replays every stored event. If the browser gives up on the stream (nginx `502` during a restart), the hook refetches and reopens it after a short wait.
- **Transcript deep links:** Citation chips (`▶ MM:SS`) open `/lectures/:id?seg=<index>`; `?t=<seconds>` picks the block at that time. `LecturePage` renders enough blocks to reach the target (even past the first 200), clears the search, scrolls to it and highlights it (`data-highlighted="true"`).

## Practice

- **Session (`components/practice/PracticeSession.tsx`):** one question at a time. A question's choice and final answers go in one request; the result reveals the keys, and for rubric parts the model solution and rubric, which the student ticks and saves in a second request (`useSaveRubric`). Nothing about a solution reaches the browser before "בדיקה".
- **Grading errors on the part:** a 422 from grading names the part and a code (`gradingProblemOf` in `api/errors.ts`); `PartCard.tsx` shows its Hebrew text under that part, and any edit clears it.
- **Stimuli:** graphs are SVG from `lib/graphLayout.ts` (stored 0 to 100 coordinates are inset so no node is clipped), formulas are KaTeX with Hebrew allowed and the error colour read from the `--kh-error` token, strings are a ribbon of indexed cells.
- **Deep link:** `?lectureId=` (used by "what to study next" in the exam results) opens practice on one lecture; the page starts a session only when the lecture belongs to the course, then drops the param, so a reload returns to the setup.

## Exams

- **Exam templates (`pages/ExamsPage.tsx`, `components/exams/README.md`):** Extracts a course template from past exams over live SSE (`useExamTemplate.ts`), lets the student review/edit questions, parts, sub-parts, `choose_k`, shared stimuli, and solver tags (`lib/templateEditor.ts`, `lib/templatePoints.ts`, `lib/templateValidation.ts`), and confirms it before mock exam generation.

## Local commands

```bash
npm ci
npm run dev                  # http://localhost:5173 (proxies /api to :8000)
npm run gen:api              # regenerate src/api/schema.d.ts from openapi.json
npm test                     # Vitest + Testing Library + MSW mocks
npm run lint && npm run typecheck && npm run build
npm run e2e                  # Playwright: production build against a fresh real backend
```
