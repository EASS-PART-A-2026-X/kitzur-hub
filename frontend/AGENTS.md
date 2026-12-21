# Frontend rules (`frontend/`)

Applies when editing `frontend/`. Root rules and Code standards in `../AGENTS.md` still apply.

## Code and layers

1. TypeScript strict, no `any`. JSDoc on every function and component. Keep TypeScript pinned to 5.9
   (`openapi-typescript` needs the TS 5 compiler API).
2. Read installed `.d.ts` files before using APIs of major-version libraries (Mantine 9, MSW 3, etc.).
3. Layers, each with one job:
   - `config/constants.ts`: every magic value and route path. Values that mirror the backend say so.
   - `api/`: the only code that does HTTP (`client.ts`), the error model (`errors.ts`), query keys
     (`keys.ts`), friendly type names (`types.ts`). `schema.d.ts` is generated: never edit it.
   - `hooks/`: all data access and shared logic. Components never call `api` directly.
   - `components/` (and `components/practice/`): reusable UI with no data fetching.
   - `pages/`: one route each, composed from hooks and components.
   - `lib/`: pure helpers (`dates.ts` Israel time, `format.ts`, `text.ts` direction).
   - `app/`: providers, theme, router, query client policy. `i18n/`: setup and locale files.
4. Every data view renders through `<QueryState>` (loading, error with retry, empty with a next step, content).
   Active forms keep rendering loaded `query.data` across background refetch blips.
5. Errors become text only through `useErrorMessage`. Writes never retry automatically, and every
   write refetches or invalidates all affected list and nested query keys when it settles.
6. No hard-coded UI text: every string is a key in `i18n/locales/he.ts`. Keys are type-checked.
7. RTL: CSS logical properties only. Displayed user text gets `dir={dirOf(text)}` (`lib/text.ts`),
   not `dir="auto"`, because mixed Hebrew/English strings starting with English render backwards.
   Inputs keep `dir="auto"`. Timestamps and directional icons get explicit `dir="ltr"`.
8. User text is rendered as text. `dangerouslySetInnerHTML` is a lint error.
9. Do not name a variable `describe`: Biome's Playwright rules flag it as a test block.
10. Stages that change routes or the app frame merge before other UI stages branch; if another UI
    branch is open, port it onto the new routes and click every link in a browser.

## Tests and UI checks

- Component tests: Vitest + Testing Library, backend mocked with MSW (`tests/msw/server.ts`). Render
  through `tests/render.tsx` (Mantine test env, setup polyfills; let mocks tell uploaded files apart by content).
- Run targeted tests while iterating (`scripts/test.sh frontend/tests/<file>` from the repo root).
- End to end: Playwright (`frontend/e2e`) against a fresh real backend. Any visible state change adds
  a test in `e2e/ui-states.spec.ts`.
- Look at every UI change in a real browser (desktop and phone width) once before finishing.
- Test failure paths through the nginx proxy, not only the Vite dev server (behind nginx, a stopped
  backend returns 502, not a network error).

## Commands (from `frontend/`)

`npm ci`, `npm run dev` (http://localhost:5173, proxies `/api` to :8000), `npm test`, `npm run lint`,
`npm run typecheck`, `npm run build`, `npm run e2e` (first time: `npx playwright install chromium`).
In a Linux VM against a macOS checkout, keep `node_modules` in a separate copy (different native binaries).
