# Stage 3.3c Night Studio Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the stock Mantine look with the Night Studio system: dark tokens, bundled fonts, a course side column, the Desk as each course's home, and every existing screen restyled.

**Architecture:** Mantine 9 stays. Colours live once as CSS variables in `app/tokens.css` and are mapped into `createTheme` (forced dark scheme, custom accent palette, 4px radius). A new frame (`Layout`) renders a course side column next to routed content; course tabs and the course card grid go away. The Desk's next step is a pure function over existing data; "opened lectures" and "last course" are browser-local (no backend change).

**Tech Stack:** React 19, TypeScript 5.9, Mantine 9, TanStack Query, react-router 8, i18next, Vitest + Testing Library + MSW, Playwright, `@fontsource/*`.

**Spec:** `docs/superpowers/specs/2026-12-10-night-studio-redesign-design.md`. Visual reference: the canvas https://claude.ai/artifact/Vrj9zQuS3HSmjpM5fg6fH9 (artboards "Lecture page · Night Studio", "Desk"). Generation, Exam and Results artboards belong to stages 3.7/3.8 and are not built here.

## Global Constraints
- Colours, exactly: ground `#131416`, surface `#1B1C1F`, raised `#2A2B2F`, line strong `#3A3B40`, text `#ECE8E1`, text muted `#A3A09A`, accent `#F2D94E` (dark text `#131416` on it), error `#FF7A6B`.
- Fonts: Frank Ruhl Libre 900 only for lecturer quotes; IBM Plex Sans Hebrew 400/500/600/700 for all UI; IBM Plex Mono 400/500 for timestamps, counts, points, dates. Self-hosted via `@fontsource`, no Google Fonts link.
- Radius 4px on panels, inputs, buttons. No pill buttons, shadows, glow, gradients or blur.
- Yellow means "current" or "on the exam" and the one primary button per screen. Red only for errors, wrong, overdue.
- Dark only, no theme toggle.
- Body text at least 14px; contrast at least 4.5:1.
- `AGENTS.md` frontend rules apply: layers, JSDoc on everything, no `any`, every string in `i18n/locales/he.ts`, `dirOf` for displayed user text, `QueryState` for every data view, CSS logical properties only.
- No em dashes anywhere.
- No dead links: the "Mock exam" side-column link is not added until stage 3.8 ships its route.

## Review Focus
1. A course with no `exam_date`: the Desk shows "no exam date yet" with an edit link, never `NaN` or an empty number. Test in Task 4.
2. Zero courses on a fresh database: `/` shows the "create your first course" start, not a redirect loop. Test in Task 3.
3. The stored last course was deleted: `/` falls through to the first course and clears the stored id. Test in Task 3.
4. `localStorage` throws (private mode, blocked storage): the app renders; nothing counts as opened. Test in Task 2.
5. A long mixed Hebrew/English course or lecture title in the side column: one line, ellipsis, correct direction, no horizontal scroll at 375px. Test in Task 3 (truncation class and `dir`), checked in the browser in Task 6.

---

### Task 1: Tokens, fonts and theme

**Files:**
- Create: `frontend/src/app/tokens.css`
- Modify: `frontend/src/app/theme.ts`, `frontend/src/app/Providers.tsx`, `frontend/src/main.tsx`, `frontend/package.json`
- Test: `frontend/tests/theme.test.tsx`, `frontend/tests/ban-list.test.ts`

**Interfaces:**
- Produces: CSS variables `--kh-ground`, `--kh-surface`, `--kh-raised`, `--kh-line`, `--kh-text`, `--kh-muted`, `--kh-accent`, `--kh-on-accent`, `--kh-error`, `--kh-font-quote`, `--kh-font-ui`, `--kh-font-mono`, `--kh-radius` (4px). Mantine `theme.primaryColor = "accent"`, `theme.defaultRadius = "xs"` mapped to 4px. `<MantineProvider forceColorScheme="dark">`.

- [ ] **Step 1:** Read `node_modules/@mantine/core/lib/core/MantineProvider/*.d.ts` and `create-theme` types to confirm `forceColorScheme`, `colors.dark` (10 shades) and custom palette tuples exist in the installed Mantine 9 (lesson: read the `.d.ts` before using an API).
- [ ] **Step 2: Write the failing tests.**
  `theme.test.tsx`: `it("forces the dark scheme")` renders `<Providers>` and expects `document.documentElement` to have `data-mantine-color-scheme="dark"`; `it("uses the accent palette, never indigo")` expects `theme.primaryColor === "accent"` and `theme.colors.accent[6] === "#F2D94E"`.
  `ban-list.test.ts`: reads every file under `src/` (excluding `api/schema.d.ts`) and asserts none contains, case-insensitive: `indigo`, `violet`, `gradient`, `box-shadow`, `boxShadow`, `backdrop-filter`, `blur(`, and no font family `Inter`, `Heebo`, `Rubik`, `Assistant` (match only inside font-family strings).
- [ ] **Step 3:** Run `npm test -- theme ban-list`. Expected: FAIL (indigo in `theme.ts`, no accent palette).
- [ ] **Step 4:** `npm i @fontsource/ibm-plex-sans-hebrew @fontsource/ibm-plex-mono @fontsource/frank-ruhl-libre`; import only the weights listed in Global Constraints from `main.tsx`. Write `tokens.css` with the variables above on `:root` and `body { background: var(--kh-ground); color: var(--kh-text); font-family: var(--kh-font-ui); }`. Rewrite `theme.ts`: `accent` palette (10 shades, index 6 = `#F2D94E`), `colors.dark` mapped so Mantine's dark backgrounds resolve to ground/surface/raised, `primaryShade: 6`, `autoContrast: true` (dark text on yellow), `fontFamily`, `fontFamilyMonospace`, `headings.fontFamily` from the tokens, `radius` scale with `xs: "4px"` and `defaultRadius: "xs"`, `components` defaults that remove shadows (`Paper`, `Card`, `Modal`, `Menu`, `Popover`: `shadow: undefined`). Add `forceColorScheme="dark"` in `Providers.tsx`.
- [ ] **Step 5:** Run `npm test`. Expected: the two new files PASS; existing tests still PASS.
- [ ] **Step 6: Break it on purpose:** put `"indigo"` back in `theme.ts`, run `npm test -- ban-list`, expect FAIL, revert. Add the guard to the README "break it" table.
- [ ] **Step 7:** `npm run lint && npm run typecheck`, then commit `feat(ui): night studio tokens, fonts and dark theme`.

### Task 2: Browser-local memory (last course, opened lectures)

**Files:**
- Create: `frontend/src/lib/storage.ts`, `frontend/src/hooks/useLocalMemory.ts`
- Modify: `frontend/src/config/constants.ts`
- Test: `frontend/tests/storage.test.ts`

**Interfaces:**
- Produces: `readJson<T>(key: string, fallback: T): T` and `writeJson(key: string, value: unknown): void` in `lib/storage.ts` (never throw). `STORAGE_KEYS = { lastCourse: "kh.lastCourse", openedLectures: "kh.openedLectures" }` in constants. Hooks: `useLastCourse(): { lastCourseId: number | null; remember: (id: number) => void; forget: () => void }` and `useOpenedLectures(): { opened: ReadonlySet<number>; markOpened: (lectureId: number) => void }`.

- [ ] **Step 1: Failing tests:** `it("round-trips a value")`; `it("returns the fallback when storage throws")` (stub `localStorage.getItem` and `setItem` to throw, expect `readJson("x", 7) === 7` and `writeJson` not to throw); `it("returns the fallback for malformed JSON")`; `it("markOpened adds the id once")` via `renderHook`.
- [ ] **Step 2:** Run `npm test -- storage`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. Developer note in `storage.ts`: storage can throw in private mode, so every access is wrapped; this is a convenience, not a rule the server needs.
- [ ] **Step 4:** Run `npm test -- storage`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ui): browser-local last course and opened lectures`.

### Task 3: Frame, side column and routes

**Files:**
- Create: `frontend/src/components/CourseSidebar.tsx`, `frontend/src/pages/HomeRedirect.tsx`
- Modify: `frontend/src/app/Layout.tsx`, `frontend/src/app/routes.tsx`, `frontend/src/config/constants.ts`, `frontend/src/pages/CourseLayout.tsx`, `frontend/src/pages/LecturePage.tsx`, `frontend/src/i18n/locales/he.ts`, `frontend/e2e/study-flow.spec.ts`
- Delete: `frontend/src/pages/CoursesPage.tsx`, `frontend/src/components/CourseCard.tsx`, `frontend/src/pages/LecturesTab.tsx` (its import drop zone moves into an "add lecture" modal opened from the side column, Task 3)
- Test: `frontend/tests/frame.test.tsx` (replaces `courses-page.test.tsx`)

**Interfaces:**
- Consumes: `useLastCourse` (Task 2), `useCourses`, `useLectures`.
- Produces: routes and `ROUTES`:
  - `/` to `HomeRedirect`
  - `/courses/:courseId` (index) to `DeskPage` (Task 4)
  - `/courses/:courseId/tasks` to `TasksPage`, `/courses/:courseId/materials` to `MaterialsPage`, `/courses/:courseId/practice` to `PracticePage` (renamed from `*Tab`)
  - `/courses/:courseId/lectures/:lectureId` to `LecturePage`
  - `ROUTES.course(id)`, `ROUTES.section(id, section)`, `ROUTES.lecture(courseId, lectureId)`; `COURSE_SECTIONS = ["tasks", "materials", "practice"] as const` replaces `COURSE_TABS`.
  - `CourseLayout` renders `<CourseSidebar course lectures />` plus `<Outlet />` and calls `remember(courseId)`.
  - `CourseSidebar` props: `{ course: Course; courses: Course[]; lectures: Lecture[]; activeLectureId: number | null }`. Contents in order: app name, course switcher (Mantine `Menu`: other courses, "new course"), "course desk" link, "lectures" label, numbered lecture links (`aria-current="page"` on the active one, title truncated with `dir={dirOf(title)}`), an "add lecture" text button that opens a modal holding the existing `FileDropZone` and `UploadResults`, then section links.

- [ ] **Step 1: Failing tests in `frame.test.tsx`:**
  `it("opens the last visited course")`: storage holds course 2, MSW returns courses 1 and 2, expect redirect to `/courses/2`.
  `it("falls back to the first course when the stored one is gone")`: storage holds 9, expect `/courses/1` and storage cleared.
  `it("shows the first-course start when there are no courses")`: expect the `courses.empty` text and a "new course" button, and no navigation.
  `it("lists lectures in the side column and marks the current one")`: on `/courses/1/lectures/7`, the link for lecture 7 has `aria-current="page"`.
  `it("sets dir on lecture titles and truncates them")`: an English-first title gets `dir="ltr"` and the truncation class.
  `it("imports a lecture from the side column")`: click "add lecture", drop a `.md` file, expect the new lecture in the list (port the assertion from `lectures.test.tsx`).
- [ ] **Step 2:** Run `npm test -- frame`. Expected: FAIL.
- [ ] **Step 3:** Implement routes, `HomeRedirect`, `CourseSidebar`, `Layout` (flex wrap frame per the canvas: 8px outer padding and gap; side column `flex: 1 1 240px; max-inline-size: 280px`; content `flex: 999 1 560px; min-inline-size: 0`; panels on `--kh-surface`), and move `LecturePage` under the course route. Course create/edit/delete move from `CoursesPage`/`CourseLayout` header to the switcher ("new course") and the Desk (edit, delete as text links, Task 4). New i18n keys under `nav.*` (`desk`, `lectures`, `switchCourse`, `newCourse`, `sections.tasks|materials|practice`).
- [ ] **Step 4:** Run `npm test`. Expected: PASS, after updating tests that used the old tab routes.
- [ ] **Step 5:** Update `e2e/study-flow.spec.ts` to the new routes; run `npm run e2e`. Expected: PASS.
- [ ] **Step 6:** Lint, typecheck, commit `feat(ui): course side column and course-first routes`.

### Task 4: The Desk

**Files:**
- Create: `frontend/src/lib/nextStep.ts`, `frontend/src/pages/DeskPage.tsx`, `frontend/src/components/ExamCountdown.tsx`, `frontend/src/components/Schedule.tsx`
- Modify: `frontend/src/i18n/locales/he.ts`, `frontend/src/pages/LecturePage.tsx` (calls `markOpened` on load)
- Test: `frontend/tests/next-step.test.ts`, `frontend/tests/desk.test.tsx`

**Interfaces:**
- Consumes: `useOpenedLectures` (Task 2), `useTasks(courseId, null)`, `useLectures`, `useCurrentCourse`, `DEADLINE_SOON_DAYS` (3), `lib/dates.ts`.
- Produces: `type NextStep = { kind: "task"; task: Task } | { kind: "lecture"; lecture: Lecture } | { kind: "mockExam" }` and `pickNextStep(tasks: Task[], lectures: Lecture[], opened: ReadonlySet<number>, now: Date): NextStep`.

- [ ] **Step 1: Failing tests in `next-step.test.ts`** (now = 2026-12-10T12:00 Israel time):
  - an open task due 2026-12-12 wins over an unopened lecture: `kind === "task"`;
  - an overdue open task (due 2026-12-08) wins: `kind === "task"`;
  - of two qualifying tasks, the earlier due one is chosen;
  - a `done` task due tomorrow is ignored;
  - a task due 2026-12-14 (4 days) does not qualify, so the newest unopened lecture is chosen (newest by `held_on`, then `created_at`);
  - all lectures opened and no qualifying task: `kind === "mockExam"`;
  - no lectures and no tasks: `kind === "mockExam"`.
- [ ] **Step 2:** Run `npm test -- next-step`. Expected: FAIL.
- [ ] **Step 3:** Implement `pickNextStep` (pure; "within 3 days" compares Israel calendar days via `lib/dates.ts`, the same rule `DaysLeftBadge` uses).
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5: Failing tests in `desk.test.tsx`:** `it("shows days to the exam")` (exam 2026-12-22, expect `12` in mono); `it("says when there is no exam date")` (no `exam_date`, expect `desk.noExamDate` text and an edit link, and no digits in the countdown slot); `it("renders the next step with one primary button")` (exactly one element with the accent primary style); `it("lists open tasks by due date in the schedule table")`.
- [ ] **Step 6:** Implement `DeskPage` per the Desk artboard minus the Ask panel (3.4 adds it): header (course name, semester), `ExamCountdown` (88px mono number, label, date), next-step row (title, one line of facts, one accent button), `Schedule` table (due date in mono, relative days, title, weight, status; overdue in error colour), course edit and delete as text links. The mock exam next step links to practice until 3.8 exists (my call: no dead link).
- [ ] **Step 7:** Run `npm test`. Expected: PASS. Commit `feat(ui): course desk with next step and schedule`.

### Task 5: Restyle every remaining screen

**Files:**
- Modify: `frontend/src/pages/LecturePage.tsx`, `TasksPage.tsx`, `MaterialsPage.tsx`, `PracticePage.tsx`, `frontend/src/components/QueryState.tsx`, `TaskRow.tsx`, `FileDropZone.tsx`, `UploadResults.tsx`, `DaysLeftBadge.tsx`, `practice/QuestionCard.tsx`, `practice/PracticeSetup.tsx`, the form modals, `frontend/src/i18n/locales/he.ts`
- Test: existing tests updated; `frontend/tests/practice.test.tsx` gains one assertion

**Interfaces:**
- Consumes: tokens (Task 1), frame (Task 3).

- [ ] **Step 1:** Lecture page per the Night Studio lecture artboard, without the parts later stages own (Ask answer, timeline radar marks, now-playing quote): title block in the content panel, transcript as rows (`grid-template-columns: 70px minmax(0, 1fr)`, timestamp in mono muted, text with `dir={dirOf(text)}`). Search keeps its current behaviour.
- [ ] **Step 2:** Practice: replace the four stat tiles with one sentence that compares and leads somewhere (`practice.summary`: "X of Y questions practised, Z% correct" plus a "start" button). Add to `practice.test.tsx`: `it("has no stat tile grid")` expects the summary sentence and no element with role `group` labelled by the old stat labels.
- [ ] **Step 3:** Tasks: rows as a table like the Desk schedule; status as text with colour (no badges). Materials: list rows with mono page and character counts.
- [ ] **Step 4:** `QueryState`: empty state is start-aligned text plus one text action; error keeps retry; loading uses the existing skeleton rows recoloured to `--kh-raised` with no shimmer animation (`animate={false}`).
- [ ] **Step 5:** Run `npm test && npm run lint && npm run typecheck && npm run build`. Expected: all PASS.
- [ ] **Step 6:** Commit `feat(ui): restyle lecture, tasks, materials and practice screens`.

### Task 6: Browser check, docs and stage record

**Files:**
- Modify: `README.md` (screenshots or description of the new UI, break-it row from Task 1), `docs/plan.md` (3.3c status), `docs/progress.json` via the script

- [ ] **Step 1:** `docker compose up --build --wait`, open http://localhost:8501. At 1440px and 375px check: Desk, each section, a lecture, the switcher, a long mixed-direction title, the no-exam-date course, and every ban-list item. Fix what you find.
- [ ] **Step 2:** Stop the backend container and reload through nginx; the error state reads correctly in the new style (lesson: test failure paths through the proxy).
- [ ] **Step 3:** `python scripts/check_no_em_dash.py`. Expected: exit 0.
- [ ] **Step 4:** `python3 scripts/progress.py 3.3c done --note "..."`, stage summary lists what was not verified. Commit `docs: record stage 3.3c`.

## Calls made in this plan (not in the spec)
- "Opened lectures" and "last course" live in `localStorage`, not the database: no schema migration exists in this project (`create_all` only), and these are conveniences, not server-enforced rules.
- The lecture route moves under the course: `/courses/:courseId/lectures/:lectureId`.
- The "Mock exam" side link and the Ask panel are left out until their stages ship (no dead UI).
- A source-scanning ban-list test guards the anti-AI rules.
