# Kitzur-grade lecture summary and a live analysis loader

Date: 2026-12-19. Owner: Gitam. Two PRs, summary first.

## Why

Owner live review of lecture 1:

- The summary cannot be studied from. Next to the original Kitzur extension's HTML output
  (two reference files on the owner's Desktop, Java file I/O lectures) it is bland, collapsed,
  low contrast and written as narrative ("the lecturer said...") instead of teaching.
- The analysis loader does not feel alive: vessels hold still then fill at once, the radar
  is a static circle when no hits arrive, tasks appear with no sign of work.

Success: a student who missed the lecture can learn it from the summary page alone, and a
user watching the loader always sees which parts are still working.

## Goals

1. Summary page matches the original Kitzur document structure and teaching style.
2. Every running loader lane moves continuously; fill levels still move only on real events.

## Non-goals

- No model-written HTML (typed data stays the contract).
- No new backend progress events or token heartbeats for the loader.
- No change to radar, tasks or flashcard generation logic.

## Anti-goals

- A loader that fakes progress numbers.
- A summary that is long but still hides content behind chips or folds.
- Red "working" states that read as errors.

## Approaches considered

Summary:
- **A, picked:** new layout matching the original, tighter prompt, new typed fields
  (admin, class Q&A, lecturer notes), self-check built from existing flashcards.
- B, rejected: view-only redesign; the prose-heavy content and missing sections remain.
- C, rejected: model writes HTML; breaks Code standard 4, needs sanitizing, loses transcript links.

Loader:
- **1, picked:** ambient motion on running lanes, real events still drive levels, summary lane centered.
- 2, rejected for now: per-chunk heartbeat from the backend; more work, partly reverses decision 152.

## Owner decisions (2026-12-19)

- Old-format summaries are deleted by a migration (like 0009); the lecture shows the existing
  "summary format changed" note with an Analyze button.
- Admin box appears in the summary, at the top, like the original. Tasks keep extracting
  deadlines separately; overlap is accepted.
- All topic cards are fully open; a topic map with timestamps sits at the top.
- Working-lane moving border uses the brand gold accent from `tokens.css`, never red.

## PR 1: summary

Page order (mirrors the original):
1. Header: lecture title, duration.
2. Admin box (warm tonal panel): short bullets of course logistics. Hidden when empty.
3. Overview card (existing `overview`).
4. Topic map: numbered list, timestamp plus title, clicking scrolls to the card.
5. One card per section, all open: number badge plus title, timestamp jump, `lead`
   (one sentence), "למה צריך" line (`why`), bullet list (`how`), example block
   (problem, solution, takeaway, labelled) and flow steps when present.
6. Glossary as a two-column table.
7. Class questions (question bold, answer muted). Hidden when empty.
8. Lecturer notes, grouped under short headings. Hidden when empty.
9. Self-check: the lecture's existing flashcards as click-to-reveal items.

Data and prompt:
- `what` becomes a one-sentence lead (lower max length); detail moves into `how` bullets.
  Prompt forbids narrative voice and asks for real values from the lecture.
- New typed fields on the summary: `admin: list[str]`, `class_qa: list[{question, answer}]`,
  `lecturer_notes: list[{heading, items: list[str]}]`, each with named max-length limits in
  `contracts/kitzur_contracts/limits.py`.
- Logistics are no longer dropped by the chunk prompt; they go to `admin` instead of sections.
- Migration 0010 deletes old summaries (keeps radar hits, cards, tasks), as 0009 did.
- `scripts/sync_api.sh` after the schema change; offline model texts updated for the new fields.

Builder's calls (owner may correct):
- Each chunk call returns its own admin, Q&A and notes; the overview call receives the merged
  lists and returns a deduplicated admin list and notes grouped under headings.
- Visual language follows the app's tokens (brand gold accent, existing hairline cards), not the
  reference file's purple.
- Self-check reuses lecture flashcards; if none exist the section is hidden.

## PR 2: loader

- Summary lane moves to the center of the loader.
- Radar: a continuous sweep arm while the radar lane runs; blips still come from real marks;
  settles to a still scope with a clear "no hints found" state on completion.
- Summary vessels: a rolling wave surface on every running vessel; level changes only on
  `chunk_started` and chunk completion events.
- Tasks lane and any lane waiting on its result: a gold border that runs around the lane until
  the result event; then a calm settled state ("no tasks found" or the count).
- `prefers-reduced-motion` turns motion into a slow opacity pulse.
- New visible states get tests in `e2e/ui-states.spec.ts`.

## Done when

- `scripts/check_all.sh` and `scripts/check_all.sh e2e` pass for each PR.
- `scripts/visual_check.sh` captures desktop and phone for the summary page and the loader.
- Owner compares a real-model summary of the same lecture side by side with the reference HTML.
- `docs/decisions.md` gets one row per PR.
