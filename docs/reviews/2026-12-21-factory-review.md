# Factory review: verification, review process, tests and token spend (2026-12-21)

Written after PR #65 was reported as reviewed while its CI e2e job was red. Four read-only
analyses covered the gates and hooks, the review workflow and lessons log, test health, and token
spend over 90 sessions. The goal: implementation and review that are efficient, safe, verified
deterministically on a laptop, and cheap in tokens.

## Owner decisions

| Item | Decision |
|---|---|
| Seven "fix now" items | Approved. The clock is not frozen: seed deadlines are relative to the seed date instead, and vitest gets a fixed zone |
| Caveman and superpowers plugins | Stay on |
| claude.ai MCP connectors | Stay off (`disableClaudeAiConnectors` was already set in `.claude/settings.json`) |
| PR size limits and tests-first pipeline | PR size is a stated goal in `AGENTS.md`, not a hard check; the pipeline below is the target, not yet built |
| This report | Kept on record here |

## Findings

1. **Strong checks, a few bypasses.**
   - The e2e flake guard added on 2026-12-20 skipped itself in CI: CI checked out one commit, so
     `check_all.sh e2e` found no base branch.
   - The gate guard watched only Edit and Write, so a `sed -i` or heredoc into `biome.json`, or
     `git commit -n`, got through.
   - Commit-message rules (no em dash, no AI attribution) and the `[MAIN] - ` title prefix were
     checked only by a local hook, never in CI.
2. **Reviewer findings were predictable.** All six bugs reviewers found in PR #65 were the same
   kind: a component when its input changes (mount, data replaced, course switch, re-click,
   cleanup). A fixed state checklist in each brief, with tests written before the code, would have
   caught each one; the current pipeline finds them after the code exists, with three reviewers.
3. **Most past mistakes can be caught by a script.** The lessons log, the 2026-12-13 review and
   PR #65 group into: unrequested scope, missing state tests, timing races, rule violations, a
   stale base branch, skipped process steps, environment differences and real-data gaps. Only
   unrequested scope needs the owner's judgment, and even that a script can flag in part: a
   `decisions.md` row added in the same diff as the code it justifies (PR #65 did exactly this).
4. **A time bomb in the tests.** Seed deadlines were fixed dates (EX3 due 2027-01-11, the
   Algorithms exam 2027-02-15) that the app compares to the real clock, so e2e tests would start
   failing on their own after January 11. Unit tests had no fixed zone (Israel on a laptop, UTC in
   CI), and e2e specs share one database, so they depend on running in file order.
5. **Long conversations drive token spend, not the setup.**
   - An average API call carries 173K tokens of context; calls at 200K or more are 53% of all input.
   - Fixed setup is about 35K per call, down from about 100K in older sessions.
   - About 67% of the carried context is whole files dumped with `cat` or `sed` and re-read 1,271
     times within sessions; the shell skips the Read tool's "file unchanged" dedup.
   - 716 of 760 subagent calls ran on the largest model, including searches and screenshot checks.
   - A merged PR costs about 17.5M input tokens (2.6M weighted): the baseline to measure against.
6. **PRs are too big.** 17 of the last 40 PRs added more than 2,000 lines. #65 was +1,861 lines in
   43 files with three features. Small PRs (#46, #50, #59, #64) went through cleanly.

## Done in this round

| # | Change | Why |
|---|---|---|
| 1 | `fetch-depth: 0` in the CI e2e job; a missing base fails under `CI` | The flake guard runs where the flakes happen |
| 2 | Seed deadlines and the exam date relative to the seed date; vitest `TZ=Asia/Jerusalem` | No January breakage; laptops and CI agree on dates |
| 3 | Playwright `reducedMotion: "reduce"` | Removes the transition races behind PR #65's kind of flake |
| 4 | The guard hook asks on shell writes to gate files and blocks `commit -n` and hooks-path changes; CI fails a gate change without the `owner-approved-gates` label | Closes the hard rule 10 bypass, with CI as the backstop |
| 5 | `scripts/check_pr.py` in a `pr` workflow: commit messages, title prefix, PR body | Hard rules 2 and 9 enforced on the server |
| 6 | pytest-socket and a 60 s pytest-timeout in all Python projects; Playwright resolves only localhost | Makes hard rule 6 real |
| 7 | `frontend/.nvmrc` (Node 22) read by CI and matched by the Dockerfile; `check_all.sh` warns on another local Node and reinstalls stale `node_modules` | Removes a "passes locally, fails in CI" source |

## Target pipeline (not yet built)

1. **Spec file:** acceptance items as given/when/then, the state checklist (mount, data replaced,
   param or course change, re-click, unmount, loading/empty/error), and the files each worker may
   touch. Anything not in `plan.md` or `decisions.md` goes to the owner first.
2. **Branch script:** fetch, check the base PR state, require a clean tree, warm the worktree.
3. **Tests first:** workers commit failing tests for each acceptance item; a script confirms they
   fail on the base.
4. **Implement:** workers make the tests pass with targeted checks and stay inside their file list.
5. **Deterministic gates:** `check_all.sh fast`, the full `check_all.sh`, and e2e with changed
   specs repeated 10 times.
6. **One focused AI reviewer:** gets the diff and the spec only, and looks at what gates cannot
   see (lifecycle, cleanup, scope). Each finding is fixed with a test, or becomes a check if it can
   recur.
7. **Finish script:** commit, push, open the PR, wait on `gh pr checks --watch`, and print the PR
   link only when every check is green.

## Turning repeat findings into checks (later)

- TypeScript: JSDoc on exports, one component per file, layer import direction (`hygiene.test.ts`).
- Unused exports with `knip`; copy-paste with `jscpd`.
- Python AST checks: `os.getenv` outside settings, raw status integers, long literals outside the
  prompts module; Ruff `ASYNC` rules.
- Lint rules for patterns seen this week: `revokeObjectURL` in the same tick as `click()`,
  `waitForTimeout` in e2e, literal upload buffers.
- Coverage on changed lines (diff-cover) instead of global floors.
- A bundle size budget (1.27 MB in one chunk today), axe checks in the ui-states specs, gitleaks
  and a check that rejects committed `.pdf` and `.db` files.
- Hook output capped at about 20 lines, and pre-commit printing the head of each failing step.

## Cutting token spend (session habits)

| Change | Estimated saving |
|---|---|
| `/clear` for each stage; compact at about 150K instead of about 367K | ~25% |
| Never resume a session idle for more than an hour; start fresh with a short handoff | ~5% |
| Read code with `grep -n` then a line range, never a whole-file `cat` | ~4% |
| Keep the claude.ai connectors off for this project | ~50K per call where they loaded |
| Explicit subagent models: small for searches, medium for 1 to 3 file edits and screenshots | about half of subagent cost |
| Root `AGENTS.md` from 13K to about 6K characters; workflow text into the command files | ~2K per call |
| Briefs give subagents `file:line` pointers instead of re-reading `AGENTS.md` and the plan | 5 to 10K per spawn |

Shares are estimates weighted from 5,866 measured calls. `check_all.sh` output is already quiet
(78K tokens over 278 runs) and needs no change.
