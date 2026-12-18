# Shell and Tasks Page Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collapsible sidebar with logo, light/dark theme, a Lectures page, calmer task rows and a centered tasks page.

**Architecture:** Frontend only. Theme through Mantine's colour scheme manager plus per-scheme CSS tokens. The sidebar keeps one DOM for both widths; a `data-collapsed` attribute turns it into an icon rail on desktop. Lectures get their own route under the course.

**Tech Stack:** React 19, Mantine 9, react-router, TanStack Query, i18next, Vitest + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-shell-ui-feedback-design.md`

## Global Constraints
- Root `AGENTS.md` Hard rules and Code standards; `frontend/AGENTS.md`.
- No magic strings or numbers; CSS sizes and colours only through `tokens.css`; no inline styles.
- Component files at most 200 lines, one exported component per file, JSDoc on everything.
- Every label in `src/i18n/locales/he.ts`. RTL: logical properties only.
- Do not edit `AddLectureModal.tsx`, `ZoomImportPage.tsx`, `LectureAnalysisLoader*` (parallel sessions).
- No commits unless the owner asks.

## Review Focus
1. Stored collapse or theme value that is garbage (`"yes"`, `{}`): falls back to expanded and light.
2. Phone width with the rail stored as collapsed: phones ignore it and show the normal folding sidebar.
3. Lecture page opened directly: sidebar "Lectures" link is marked current.
4. Lecture with no `held_on`: the card shows the `lectures.noDate` text, not an empty line.
5. Light theme on screens that used `--kh-accent` as text (numbers, quotes): readable dark gold.

---

### Task 1: Light and dark theme

**Files:**
- Modify: `src/app/tokens.css`, `src/app/theme.ts`, `src/app/Providers.tsx`, `src/app/liquid-vessel.css`, `src/config/constants.ts`, `src/i18n/locales/he.ts`
- Create: `src/components/ThemeToggle.tsx`
- Test: `tests/theme.test.tsx`

**Interfaces:**
- Produces: `<ThemeToggle />` (icon button, label `theme.toLight` / `theme.toDark`); `STORAGE_KEYS.colorScheme = "kh.colorScheme"`.

- [ ] Test: `it("starts light")` expects `data-mantine-color-scheme="light"`; `it("switches to dark and remembers it")` clicks the toggle, expects `dark` and `localStorage["kh.colorScheme"] === "dark"`.
- [ ] Providers: `localStorageColorSchemeManager({ key: STORAGE_KEYS.colorScheme })`, `defaultColorScheme="light"`; drop `forceColorScheme`.
- [ ] tokens.css: current values move under `:root[data-mantine-color-scheme="dark"]`; light values under `:root, :root[data-mantine-color-scheme="light"]` for ground, surface, raised, line, text, muted, accent (dark gold for text use), accent-fill (yellow, used where yellow is a background), error, ok, soft tints, wave and loader tints, new `--kh-scrim` for the liquid-vessel `rgba`.
- [ ] theme.ts: `primaryShade: { light: 6, dark: 6 }`, `gray` palette mirroring light tokens; update the header comment ("dark only" no longer true).
- [ ] Run `npx vitest run tests/theme.test.tsx`: PASS.

### Task 2: Logo assets

**Files:**
- Create: `src/assets/logo-light.png`, `src/assets/logo-dark.png`, `src/assets/mark-light.png`, `src/assets/mark-dark.png`, `src/components/SidebarLogo.tsx`

**Interfaces:**
- Produces: `<SidebarLogo />`: a `Link` home with two `<img>` (light/dark), `alt={t("app.name")}`, classes `kh-logo-full` and `kh-logo-mark`.

- [ ] Script in the scratchpad (Pillow via `uv run --with pillow`): crop to alpha bbox, split the mark at the first all-transparent column gap, scale to 3x display height (token `--kh-logo-height`), dark variants recolour pixels whose blue channel is not dominant to the dark `--kh-text`.
- [ ] Look at the four files; CSS shows the variant matching `data-mantine-color-scheme`, the full logo when expanded, the mark in the rail.

### Task 3: Sidebar: Lectures link, icons, collapse rail

**Files:**
- Modify: `src/components/CourseSidebar.tsx`, `src/pages/CourseLayout.tsx` (no lecture query passed), `src/app/frame.css`, `src/app/tokens.css`, `src/config/constants.ts`, `src/i18n/locales/he.ts`, `src/hooks/useLocalMemory.ts`
- Create: `src/components/CourseSwitcher.tsx`, `src/components/SideLink.tsx`
- Test: `tests/frame.test.tsx`

**Interfaces:**
- Consumes: `ThemeToggle`, `SidebarLogo`, `ROUTES.lectures` (defined here).
- Produces: `ROUTES.lectures(courseId) => /courses/:id/lectures`, `ROUTE_PATTERNS.lectures = "lectures"`; `useSidebarCollapsed(): { collapsed: boolean; toggle: () => void }` (key `STORAGE_KEYS.sidebarCollapsed`, non-boolean reads as false); `<SideLink to icon label end? />` NavLink with icon, label span and a Tooltip shown only when collapsed.
- [ ] Tests: replace the lecture-list tests with `it("links to the lectures page and marks it on a lecture's page")`; `it("collapses to an icon rail and remembers it")` (toggle, `data-collapsed`, storage, labels still accessible names); `it("ignores a stored collapse value that is not a boolean")`; keep the narrow-screen fold test; move add-lecture tests to Task 4's page.
- [ ] Build; `npx vitest run tests/frame.test.tsx`: PASS.

### Task 4: Lectures page

**Files:**
- Create: `src/pages/LecturesPage.tsx`, `src/components/LectureCard.tsx`, `src/app/lectures.css`
- Modify: `src/app/routes.tsx`, `src/i18n/locales/he.ts`
- Test: `tests/lectures-page.test.tsx` (moves the add-lecture tests from `frame.test.tsx`)

- [ ] Tests: cards in order with `01`, title (`dir`), date or `lectures.noDate`; card link goes to `ROUTES.lecture`; empty state action opens the add dialog; "Import from Zoom" links to `ROUTES.zoomImport`; the upload/duplicate tests moved from frame.
- [ ] Page through `QueryState`, grid of cards (`--kh-flashcard-radius`), header with title and actions.
- [ ] `npx vitest run tests/lectures-page.test.tsx`: PASS.

### Task 5: Task rows and tasks page width

**Files:**
- Modify: `src/components/TaskRow.tsx`, `src/pages/TasksPage.tsx`, `src/app/screens.css`, `src/app/tokens.css`, `src/i18n/locales/he.ts`
- Test: `tests/tasks-tab.test.tsx`

- [ ] Tests: `it("hides edit and delete behind the row menu")` (no visible Delete button; menu "פעולות: <title>" holds both); `it("asks before deleting from the row menu")`.
- [ ] TaskRow: `ActionIcon` + `Menu` (Edit, Delete with `color="red"`). TasksPage: class `kh-page kh-page-narrow` (`--kh-page-narrow`, centered), filter and button in one start-aligned wrapping row.
- [ ] `npx vitest run tests/tasks-tab.test.tsx`: PASS.

### Task 6: E2E, browser check, docs

- [ ] Update specs that clicked sidebar lecture links or the sidebar add-lecture button to go through the Lectures page.
- [ ] `e2e/ui-states.spec.ts`: rail collapse persists across reload; theme toggle persists across reload; tasks row menu.
- [ ] Browser: desktop and phone width, both themes, every sidebar link clicked.
- [ ] `docs/decisions.md` entry (light mode now, default light; sidebar rail; lectures page), `docs/plan.md` backlog drops "light mode".
- [ ] `scripts/check_all.sh` and `scripts/check_all.sh e2e` pass; quote last lines.
