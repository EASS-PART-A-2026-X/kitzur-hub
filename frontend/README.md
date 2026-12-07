# Frontend

Hebrew RTL web app built with React 19, TypeScript, Mantine, TanStack Query, React Router, and i18next. In Docker, `nginx` serves the built static files and proxies `/api` to `backend`.

## Where things live

Each folder has one job so UI components stay clean and easy to test:

- `src/config/constants.ts`: route patterns, upload limits, and constants (values mirrored from the backend are noted here).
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

## Local commands

```bash
npm ci
npm run dev                  # http://localhost:5173 (proxies /api to :8000)
npm run gen:api              # regenerate src/api/schema.d.ts from openapi.json
npm test                     # Vitest + Testing Library + MSW mocks
npm run lint && npm run typecheck && npm run build
npm run e2e                  # Playwright against a fresh real backend
```
