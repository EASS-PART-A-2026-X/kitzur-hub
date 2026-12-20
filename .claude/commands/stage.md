---
description: Start a stage from docs/plan.md (claim it, branch, plan the work)
argument-hint: <stage id, e.g. 3.2>
---
Start stage $ARGUMENTS.

1. Run `python3 scripts/progress.py` (never read `docs/progress.json` directly). If $ARGUMENTS is `in_progress` by another agent, stop and say so.
2. Read only the row for $ARGUMENTS in `docs/plan.md`, the folder `AGENTS.md` for services this stage touches, and the specific files to edit. Do not read `README.md`, `docs/lessons.md` or the whole repo.
3. If the goal or "done when" is unclear, or a choice is absent from `docs/decisions.md` (search with `grep`, skip reading it whole), ask the owner before coding.
4. Claim it: `python3 scripts/progress.py $ARGUMENTS in_progress --agent claude`.
5. Branch: `git switch -c ex<N>/$ARGUMENTS-<topic>` from the previous stage's branch (or `main` once merged). For a parallel session use `git worktree add`, then run `scripts/worktree_setup.sh`.
6. Give a short plan (files, tests), then implement following the rules. Run targeted tests while iterating (`scripts/test.sh <test files>`), then `scripts/check_all.sh` before finishing.
