# Lessons learned

History of mistakes that cost time once. Active rules live in `AGENTS.md`, `backend/AGENTS.md`,
`frontend/AGENTS.md` and `ai-service/AGENTS.md`; append new stories here when adding a rule.

| What happened | Rule |
|---|---|
| Real PDFs had mirrored brackets; Kitzur wrote English dates the importer could not read | Test parsers on real files (kept in `private/`) before calling them done |
| A first bracket-fix rule broke the real syllabus | Check a heuristic on every real sample, not only the one that motivated it |
| Screenshots showed a truncated badge, backwards titles and a misleading 422 message that all tests missed | Look at every UI stage in a browser before marking it done |
| Behind nginx a stopped backend returns a 502 page, not a network error | Test failure paths through the production path (the proxy), not only the dev server |
| A README manual check claimed a message the app did not show | Run every documented check before writing it down |
| New major versions (TypeScript 7, MSW 3, Mantine 9) changed APIs | Read the installed `.d.ts` before using an API; pin tools that need an older compiler (TypeScript 5.9 for openapi-typescript) |
| jsdom: Mantine modals animate, `scrollIntoView` is missing, uploaded files lose their names | Use `tests/render.tsx` (Mantine test env), the setup polyfills, and let mocks tell files apart by content |
| The owner's computer went to sleep mid-stage | Commit at the end of every stage and keep work reproducible from a clean clone |
| Commits carried an AI co-author line against the owner's rule | The `commit-msg` hook blocks it; tool defaults are never trusted for this |
| Uncommitted work from another task (merged separately) rode along when switching stage branches | One worktree per task; before staging, check `git status` holds only this stage's files |
| Stacked stage branches missed a PR merged into `main`, and a scripted commit sealed a merge with conflict markers | Merge `main` into the oldest unmerged stage branch, then down the stack; never auto-commit while `git status` shows a conflict |
| PR #19 (3.4) merged into the 3.3c branch after 3.3c was already in `main`, so 3.4 never reached `main` | Before merging a stacked PR, check its base is still open; if not, retarget it to `main` first |
| Owner review (2026-12-13) found magic strings, 600-line modules and a contract copied by hand between services, all with green tests | Follow "Code standards" above; run `/review` against them before every PR |
| The 3.3c redesign and 3.4 both branched from `main` and both rewrote routes and the lecture page; 3.4's citation links would 404 after a naive merge | A stage that changes routes or the app frame merges before other UI stages branch; when one is already open, port it onto the new routes and click every link in a browser |
| Manual Docker verification of R1 sent two questions to the paid model because the local `.env` sets `OPENROUTER_API_KEY` | Run verification stacks with `AI_MODEL=test` unless the owner asks for the real model |
| R1's adoption of pre-Alembic databases passed on a full-schema copy but broke an EX1-era `app.db` that lacked later tables | Test a migration against the oldest real database shape, not only the newest |
| A rename with `sed 's/\bname\b/...'` silently did nothing on macOS (BSD `sed` has no `\b`) | Do word-boundary renames with `perl -pi`, then grep that the old name is gone |
| An agent called a stage done after `tsc -p .` (CI runs `tsc -b`) and ruled that local unions may stay literals | One entry point (`scripts/check_all.sh`), a Stop hook that runs it, and hard rule 10: relaxing a standard is the owner's call |
| R3 moved texts by Ruff's EM rules, which miss a text passed through a helper; review still found 11 | A gate is proven on the old code it should have caught (`scripts/check_python_standards.py` found them all) |
| `max(0.0, float("nan"))` returns `0.0` and float64 `> 3.4e38` overflows float32 to `inf` | Reject `NaN`/`Inf` on Pydantic float fields (`allow_inf_nan=False`, enforced by `scripts/check_python_standards.py`) and check `math.isfinite` after float32 narrowing |
| Calling `session.commit()` inside a read helper or holding ORM rows across network I/O causes `StaleDataError` and N+1 reloads | Snapshot plain tuples before I/O and write via Core `UPDATE` in a dedicated short-lived session |
| Stale nested TanStack Query caches (`attempts(examId)`), unmounted active editors on refetch blips, and RTL BiDi flipping timestamps slipped past unit tests | Every write invalidates all affected list keys, active forms keep rendering loaded `query.data`, and timestamps/icons get explicit `dir="ltr"` |
| Multilingual MoE models (`qwen/qwen4-35b-a3b`, `xiaomi/mimo-v2.6-flash`) leaked Arabic and CJK characters into Hebrew answers while still passing the 40% Hebrew letter-share threshold | Check Hebrew outputs for foreign scripts (`has_foreign_script` in `evals/scoring.py`) and read real Hebrew samples during every model benchmark |
| Branching from a stale base behind `origin/main`, bundling 4 UI features into one sequential worker, and running full `check_all.sh` + `e2e` 4+ times turned a 5-minute task into 56 minutes | Sync `origin/main` before coding, fan out small parallel workers with an agreed API contract, keep workers on fast targeted checks, and run full `check_all.sh` + `e2e` once after staging |
| A 4-worker polish task burned 28.95M coordinator input tokens (20m 23s active): full reads of `decisions.md` and large assets/JSON, double-writing plans into worker specs, 15 PNGs loaded into a 430k+ context (8.1M tokens), cold worktrees running `npm ci` 3 times, missing `--base-branch`, stale `frame.test.tsx`, unstaged API exports, and an ad-hoc Playwright script | Keep coordinator thin (<60k context, `grep` instead of full reads), pass `--base-branch` and pre-warm worktrees via `orca.yaml` + `scripts/worktree_setup.sh`, sync/stage API outputs via `scripts/sync_api.sh`, grep tests/e2e in workers, and isolate `scripts/visual_check.sh` PNG review in a fresh subagent |
