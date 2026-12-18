# Shell and tasks page feedback (2026-12-17)

## Intent
The owner's live UI review found six problems in the course shell and the tasks page: the sidebar
cannot be collapsed, the app is dark only, Delete on a task is one click away on every row, the tasks
page stretches so "Add task" sits far from everything else, and the sidebar lists every lecture,
pushing the section links out of sight. Fix all six without changing what the app does.

## Goals
1. Desktop sidebar collapses to an icon rail and remembers the choice on this device.
2. Light and dark theme, toggled from the sidebar, light by default, choice remembered.
3. Task Edit and Delete move into a per-row overflow menu; the delete confirmation stays.
4. Tasks page is narrower and centered; "Add task" sits right after the status filter.
5. New Lectures page per course: rounded cards (number, title, date held) that open the lecture,
   plus the "Add lecture" button and the "Import from Zoom" link, moved from the sidebar.
6. The sidebar shows one "Lectures" link instead of the lecture list.
7. The owner's logo (`frontend/assets/kitzurhub_logo.png`, untracked in the main checkout) replaces
   the "Kitzur Hub" text at the top of the sidebar: the full logo when expanded, the magnifier mark
   alone in the rail.

## Non-goals
- No phone rail: below the wrap breakpoint the sidebar keeps its current fold-behind-a-toggle behavior.
- No change to the add-lecture dialog or the Zoom import page themselves (a parallel session edits them).
- No backend change.

## Approaches
- Collapse: icon rail (picked: navigation stays one click away) vs fully hidden (more width, two clicks).
- Delete: overflow menu (picked: calmer rows, two clicks plus confirm) vs Delete only inside the edit dialog.
- Lectures page: add and Zoom links move to the page (picked: sidebar gets short) vs stay in the sidebar.
- Theme: toggle in the sidebar footer, default light (owner's call) vs follow the OS setting.

## Design
- **Sidebar**: every link gets an icon plus a label. A collapse button at the top of the sidebar
  (desktop only) switches the `kh-side` to a narrow rail: labels, the course switcher text and section
  label hide, each link shows a tooltip with its label. Stored in localStorage through `lib/storage.ts`
  (new `STORAGE_KEYS` entry). Links: desk, Lectures, then the sections, status and the theme toggle in
  the footer. The course switcher and the new-course dialog move to their own component file to keep
  `CourseSidebar.tsx` under 200 lines.
- **Theme**: Mantine `localStorageColorSchemeManager` with `defaultColorScheme="light"` replaces
  `forceColorScheme="dark"`. `tokens.css` gets a light value for every colour token under
  `[data-mantine-color-scheme="light"]`; `theme.ts` gets a light gray palette mirroring them. The
  accent stays yellow for filled controls; where the accent is used as text or a focus ring on a light
  surface, the light value is a darker gold so it stays readable. The one stray `rgba` in
  `liquid-vessel.css` becomes a token.
- **Tasks rows**: one icon button ("Actions: <title>") opens a menu with Edit and Delete (red).
  Delete still opens the existing confirmation dialog.
- **Tasks page**: a narrower page width token, centered in the content panel; filter and "Add task"
  in one start-aligned row that wraps on phones.
- **Lectures page**: route `/courses/:id/lectures` (`ROUTES.lectures`, `ROUTE_PATTERNS.lectures`, not a
  course section). Header with title, "Add lecture" and "Import from Zoom". Cards in a responsive grid,
  rounded corners (existing 12px card radius token), number, title (`dirOf`), date held when known;
  the whole card is a link. Renders through `QueryState` with an empty state whose action adds a
  lecture. The sidebar "Lectures" link stays active on a lecture's own page too.

- **Logo**: the source is 2048x2048 and 5 MB with a transparent background and the logo in a band in
  the middle. Committed assets are cropped to the logo and scaled to 3x display size. The dark navy
  part ("Kitzur" and the magnifier) is unreadable on the dark surface, so a dark-theme variant
  recolours it to the text token colour and keeps the blue; CSS shows the variant that matches the
  theme. The image keeps the app name as its alt text.

## Left to the builder
Exact light colour values, icon choices, the narrow width value, and e2e updates for specs that used
to click lecture links in the sidebar.
