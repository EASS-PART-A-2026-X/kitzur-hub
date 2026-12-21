---
description: Verify, record and summarize the current stage
argument-hint: <stage id>
---
Finish stage $ARGUMENTS. Report only failures in detail.

1. If backend API schemas changed, run `scripts/sync_api.sh` first. Then run `scripts/check_all.sh` (and `scripts/check_all.sh e2e` if `frontend/` changed). Quote its last
   line in the summary. If it fails, fix the code; if a rule seems wrong, ask the owner (hard rule 10).
   Never substitute another command.
2. If the UI changed, run `scripts/visual_check.sh` and inspect the PNGs in a fresh subagent (desktop and phone width).
3. New decision made? Append one line to `docs/decisions.md`. A new mistake worth a rule? Prefer a check (lint, test or `scripts/check_*.py`) over prose; a rule that stays prose goes in the right `AGENTS.md` with an `enforced-by` line, and the story goes in `docs/lessons.md`.
4. If the stage changed what is left, update `docs/plan.md`. Update `README.md` only if behavior or commands changed.
5. `python3 scripts/progress.py $ARGUMENTS done --agent claude --note "<one line>"`.
6. Commit (no AI attribution), push the stage branch, and open its PR (one stage = one PR; base = the
   previous stage's branch while it is unmerged, else `main`; title starts with `[MAIN] - `).
7. Wait for `gh pr checks <pr> --watch`. If a check fails, fix it, rerun step 1 and push again;
   never report the PR while a check is red or pending. A local pass is no proof of a flake fix: name
   the root cause, add a unit test that fails on the old code, and let the e2e flake guard repeat the spec.
8. Reply with: what was done, how, what to understand, what was not verified, and the PR link.
