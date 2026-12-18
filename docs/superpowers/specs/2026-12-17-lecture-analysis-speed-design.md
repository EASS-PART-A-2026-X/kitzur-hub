# Lecture analysis: faster runs and Kitzur-style summaries

Date: 2026-12-17. Owner: Gitam. Status: draft for owner approval. Stage 3.10d, one branch, one PR (owner).

## Why

In a live UI review the owner rejected lecture analysis: "Summarize lecture takes too long and the
result is bad. Original Kitzur summaries are a lot better. The user just waits very long."
The goal is a shorter wait and a summary that reads like the original Kitzur extension's
(`/Users/gitam/Documents/Gitam/kitzur`, read-only reference), plus more flashcards and a calmer
loader.

## Goals

- Wall time of one analysis drops sharply: independent steps run at the same time, and summary
  chunks run in parallel. Target (proposed, owner may change): a 90-minute lecture under about
  1 minute on the configured model.
- Summary sections follow Kitzur's shape: title, what, why, how (list), optional example
  (problem, solution, takeaway), optional flow (label and 2 to 8 steps), plus the transcript moment
  where the section starts.
- 6 to 10 practice cards per lecture.
- The loader no longer shows the "characters written" counter or its gray box.

## Non-goals

- No Kitzur admin list (lecture tasks already cover it), no Kitzur Q&A or flashcards inside the
  summary (practice cards cover them), no side notes.
- No change to radar, tasks or card logic beyond running them concurrently and the card count.
- No change to the YouTube import, sidebar, theme, routes, TasksPage or AddLectureModal (sibling
  sessions own those).
- The 1-minute figure is a goal, not a gate (owner): measure before and after and report.

## Anti-goals

- A faster run that is still a thin bullet list.
- Invented content: the prompt still forbids adding what the lecturer did not say.
- Breaking offline mode: `AI_MODEL=test` must produce a full Kitzur-shaped summary with no network.

## Approaches considered (owner picked A)

- **A. Parallel sections (picked).** Split the transcript into chunks (existing budgets); up to 3
  chunk calls run at once, each writing finished sections for its chunk. One short final call
  writes the overview and a glossary from those sections and may fix a title repeated at a chunk
  edge. Fastest; chunk edges can split a topic into two neighbouring sections.
- **B. Kitzur thorough mode.** Chunks produce rough notes in parallel, then one call writes the
  whole document. Most coherent, but the single writing call adds about 1 to 2 minutes.
- **C. One call** on the whole transcript (Kitzur quick mode). Simplest; one long output is the
  slowest path and can run out of tokens on a reasoning model.

## Design

### Summary contract (`contracts/kitzur_contracts/lecture_analysis.py`)

- `SummarySectionDraft`: `title`, `what`, `why`, `how: list[str]` (1 to `SUMMARY_HOW_MAX`),
  `example: SummaryExample | None` (`problem`, `solution`, `takeaway`, at least one non-empty),
  `flow: SummaryFlow | None` (`label`, `steps` of 2 to `SUMMARY_FLOW_STEPS_MAX` short labels),
  `segment_index`. `bullets` and `quote` are removed. Limits are named constants in `limits.py`,
  starting from Kitzur's (`what`/`why` 800, how item 400, up to 12 how items, flow step 60).
- `LectureSummaryDraft`: `overview`, `sections` (raise `SUMMARY_SECTIONS_MAX` from 12 to about 30,
  since every chunk now writes its own sections), `glossary: list[GlossaryTerm]` (`term`,
  `definition`, up to 40).
- `SummarySection` keeps `start_sec`, resolved by the backend from `segment_index`.
- Chunk calls and the final call need different outputs; the final call returns an
  `overview`, `glossary` and an optional list of title fixes (which section titles to rename or
  which adjacent sections to merge). Exact shape is left to the builder.

### Grounding

- No verbatim-quote check on summary sections and no `ModelRetry` for quotes. The only check is
  that `segment_index` is one of the segments sent in that request; an unknown index is clamped to
  the chunk's first segment instead of a retry (builder may choose drop instead, but never a
  whole-call retry).
- Radar, cards and tasks keep their existing quote grounding.

### Pipeline (`backend/app/pipelines/lecture_analysis/`)

- `analyze_lecture` runs radar, summary and tasks concurrently in a thread pool; cards start when
  both summary and radar finish. Any failure cancels the rest and maps to the same `JobError`s as
  today.
- Speed (owner: "be smart and improve the speed"): cards do not wait for the overview call. They
  start as soon as radar and all chunk sections are in, and run alongside the overview call.
  At most 4 chunk calls in flight (named constant, `SUMMARY_PARALLEL_CALLS`), since OpenRouter
  handles that easily and it cuts a 6-chunk lecture to 2 waves.
- Cards receive a compact summary view (each section's title, what and segment index), not the
  full sections, so the cards call stays small and fast.
- `summarize` runs chunk calls in parallel, keeps chunk order in the
  result, then the final overview call. One chunk means a single call that returns the whole draft
  (no final call).
- `Context.event` is not safe across threads (each call renews the lease and appends an event);
  worker threads go through one lock so events stay ordered and the timeout check still applies.
- Each AI call uses its own `AIClient` (an `httpx.Client` per thread) or one shared client if the
  builder confirms `httpx.Client` is thread-safe for streaming; either is fine.

### Progress events and loader

- Streamed-character events stay in the job log (other pipelines use them), but the lecture loader
  no longer shows a character count, and the `kh-ll-live-chars` badge, its CSS and the
  `charsCount`/`charsShort` i18n keys go.
- Layout (owner pick, mockup `loader-v2`): one lane per step, stacked, with a 64 px icon, name,
  measured state line and a wide lane body. Radar: a small rotating radar scope (conic sweep,
  blips for confirmed hints) and a lecture strip with grey ticks for regex candidates and gold
  ticks for confirmed hints. Summary: one liquid-wave vessel per chunk (reuse `LiquidVessel`),
  labelled with the chunk's start time, full and gold when written. Tasks: a page icon with a
  reading line; found tasks appear as chips with their time when the tasks call finishes. Cards:
  a dealing deck; while waiting it names the steps it waits for. Motion stops under
  `prefers-reduced-motion`. Not AI-slop: one accent, hairlines, no glow or gradient decoration
  beyond the radar sweep and waves.
- Stages can now be active at the same time. `lib/lectureLoader.ts` stops assuming a fixed order:
  a stage turns active on its own start event and done on its own done event. Chunk vessels fill
  on `chunk_summarized`; if a per-chunk live fill is kept, each `chars_received` must name its
  chunk, otherwise vessels fill only on completion. Builder's call, as long as nothing shows a
  fake percentage (decision of 2026-12-16 stands).
- Every event needed to tell stages apart already exists (`radar_scanned`, `radar_classified`,
  `summary_plan_built`, `chunk_summarized`, `ai_request_sent` with its mode); add an event only if
  one is missing, for example a tasks-done event.

### Cards

- `LECTURE_CARDS_MIN = 6`, `LECTURE_CARDS_MAX = 10`. The quality gate's retry threshold follows
  `LECTURE_CARDS_MIN`. `LECTURE_CARDS_MAX_TOKENS` grows to fit 10 cards.

### Prompts (`ai-service/app/lecture_prompts.py`)

- Rewrite `SUMMARY_INSTRUCTIONS` after Kitzur's system prompt and map rules (`lib/transcript.js`,
  `lib/strong/prompts.js`): student who missed the lecture must be able to learn from it; keep
  numbers, formulas and names exact with context; real examples from the lecture go into
  `example`; restore English spelling of transliterated technical terms; ignore filler and small
  talk; the chunk may start or end mid-topic. A separate final-call prompt writes the overview and
  glossary. Prompts stay in the prompts module.

### Storage and existing data

- New Alembic migration: summaries saved in the old shape cannot be read as the new one. The
  migration deletes existing `lecture_summary` rows; radar, cards and tasks rows stay. The lecture
  page still shows the radar, cards and tasks of such a lecture, with a short note that the
  summary format changed and an Analyze button to rebuild it. Fresh seed data (`alg-lecture-01.analysis.json`) is rewritten in the
  new shape.

### Frontend summary view

- Layout (owner pick, mockup option B): overview paragraph, then one card per section. Closed, a
  card shows the timestamp jump, the title, the "what" and small badges for what is inside
  (example, steps). Open, it adds why (accent rule), how as a numbered list, the example as a
  problem / solution / takeaway block, and the flow as numbered step chips. A glossary list
  follows the sections. Night Studio tokens only, one component per file, files under
  the size limits (split into `SummarySectionView`, `SummaryFlow`, `SummaryGlossary` as needed).
  Labels in `he.lectureAnalysis.ts`.

### Offline model and evals

- `ai-service/app/offline_lecture.py` produces the new shape deterministically from the segments.
- Eval replay (`evals/transport.py`) matches calls in order today; with concurrent calls the order
  is not fixed, so replay matches each request to the next unused recording with the same method,
  path and body.
- The radar recordings include summary calls in the old shape and must be re-recorded with a live
  key (one is configured in the main checkout's `.env`); the summary replies are never hand-edited.

## Verification

- Unit tests: concurrent pipeline order and failure handling, chunk parallelism bound, event lock,
  segment index clamp, new contract limits, card count, migration on an old-shape row.
- `scripts/check_all.sh` and `scripts/check_all.sh e2e` pass; a visible state change in the loader
  or summary adds a case to `e2e/ui-states.spec.ts`.
- Browser check at desktop and phone width.
- One real-model run on the same lecture timed before and after; if no key works, say so.

## Left to the builder

- Thread pool details, the exact final-call output shape, whether per-chunk live fill stays, file
  splits, and test layout.
