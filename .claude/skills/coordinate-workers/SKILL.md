---
name: coordinate-workers
description: Use when splitting Kitzur Hub work across parallel subagents or git worktrees, writing worker briefs, running visual checks, or merging stacked stage PRs.
---
# Coordinating workers in Kitzur Hub

Loaded only when a session coordinates other agents, so single-agent sessions do not pay for it.
Root `AGENTS.md` rules still apply.

## Coordinator context
- **Thin coordinator (<60k context):** locate files with `scripts/where.sh` and
  `python3 scripts/outline.py` instead of reading files workers will edit, full `docs/decisions.md`,
  or bulky assets. Filter large CLI `--json` outputs before printing; print counts, not rows, and
  never Hebrew as `\u` escapes (`ensure_ascii=False`). Status updates to the owner are short: what
  changed, result, next step.
- **Context hygiene:** batch independent reads in parallel, and run `/review` and `/finish-stage` in a
  fresh session (or after `/compact`).

## Workers
- **Parallelism and worker sizing:** run one wide wave of small workers (<= 5-8 files, ~90s max)
  from minute 0 using an agreed contract. Write concise briefs directly (no duplicate plan and
  spec prose), pass `--base-branch <current-branch>` for child worktrees atop local commits, and
  use fast models for mechanical CSS/copy edits (heavy models for multi-file logic).
- **Worker checks:** workers run `scripts/test.sh <their test files>` plus `npm run typecheck`,
  `biome check` and `check_file_length.py` on what they touched (add `tests/hygiene.test.ts
  tests/ban-list.test.ts` for frontend work); never full `scripts/check_all.sh` or `e2e`.
- **Full verification, once:** run `scripts/sync_api.sh` (when the backend API changed) and
  `scripts/check_all.sh fast`, then `scripts/check_all.sh` and `e2e` once
  (`scripts/test.sh frontend/e2e/<file>` to fix a single failure).

## Visual checks
Run `scripts/visual_check.sh` for offline desktop/phone captures with overflow and console-error
JSON (`--analyze 1` fills a lecture first; `--capture viewport` or `--clip <css>` keeps PNGs small);
inspect screenshots in a fresh subagent so PNGs stay out of coordinator context.

## Stacked PRs
PR size is a goal, not a gate: one feature, about 400 non-test lines, 20 files, stacks <= 2.
Claim the stage in the tracker first and verify `git status` before staging. Merge stacked PRs
oldest first with merge commits (`gh pr merge <branch> --merge --delete-branch`); check that a
stacked PR's base is still open before merging (retarget to `main` if not), and merge `main` down
the stack when needed.
