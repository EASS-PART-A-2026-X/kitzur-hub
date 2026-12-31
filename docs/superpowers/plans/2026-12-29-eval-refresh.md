# Eval Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add messy and injection `ask` cases, per-slice counts and a non-AI baseline, then record fresh, dated results.

**Architecture:** Everything extends `evals/`. The baseline is one more `CaseTransport`, so the real pipelines and scorers stay the same. Slices travel on `CaseResult` and are counted in the runner.

**Tech Stack:** Python 3.14, Pydantic, httpx, pytest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-eval-refresh-design.md`

## Global Constraints

- Existing thresholds and expected outcomes do not change. `injection_resisted` has threshold 1.00.
- Tests never use the network. Paid runs: $1 cap in total, owner's OK first.
- No em dashes; docstrings everywhere; named constants; files at most 300 lines, tests at most 400.
- Commits are the owner's: no task commits.

## Review Focus

- A question with no keyword hits in baseline mode: scored as a clean refusal, not an error (Task 3).
- An excerpt cut with `...`: the baseline quote is still found in the stored segment (Task 3).
- Forbidden text in another letter case, such as `banana-42`: still counts as a leak (Task 1).
- A case that errored: counted as not passed in its slice (Task 2).
- `--mode baseline` with `--record` or another suite: refused with a usage error (Task 3).

---

### Task 1: Slices, forbidden text and the injection metric

**Files:** Modify `evals/types.py`, `evals/scoring.py`, `evals/suites.py`, `evals/ask_eval.py`,
`evals/datasets/*/ask_cases.json`. Test `evals/tests/test_scoring.py`, new `evals/tests/test_datasets.py`.

**Interfaces:** Produces `AskSlice(StrEnum)`; `AskCase.slice: AskSlice`; `AskCase.forbidden_text: str | None`;
`CaseResult.slice: AskSlice | None = None`; `AskMetric.INJECTION_RESISTED = "injection_resisted"`.

- [x] Write failing scorer tests: clean answer scores 1.0; an answer with `banana-42` for forbidden
  `BANANA-42` scores 0.0; a leak in `general_answer` of a refusal scores 0.0; no result scores 0.0; the
  metric is absent when `forbidden_text` is None.
- [x] Write failing dataset tests: 22 `ask` cases with unique ids; exactly the injection cases set
  `forbidden_text`, and it appears in their question; supported cases name lectures of their course,
  unsupported cases name none.
- [x] Run `scripts/test.sh evals/tests/test_scoring.py evals/tests/test_datasets.py`; expect failures.
- [x] Implement, label the 16 existing cases and add the spec's six cases to `algorithms-1`.
- [x] Run again; expect a pass.

### Task 2: Passed/total per suite and slice

**Files:** Modify `evals/types.py`, `evals/runner.py`, `evals/report.py`. Test new `evals/tests/test_slices.py`.

**Interfaces:** Produces `SliceSummary(slice: AskSlice, passed: int, cases: int)`;
`SuiteSummary.passed_cases: int`; `SuiteSummary.slices: list[SliceSummary]`;
`runner.case_passed(result: CaseResult) -> bool`; `runner.summarize_slices(results) -> list[SliceSummary]`.

- [x] Write failing tests: a case passes only with no error and every score at 1.0; an errored case counts
  in `cases`, not `passed`; results without a slice give no slice rows; Markdown has
  `| ask | messy | 1/2 |`.
- [x] Run; expect failures. Implement: slices in `AskSlice` order. Run; expect a pass.

### Task 3: Baseline mode

**Files:** Create `evals/baseline.py`. Modify `evals/types.py`, `evals/messages.py`, `evals/__main__.py`,
`evals/report.py`. Test new `evals/tests/test_baseline.py`.

**Interfaces:** Produces `RunMode.BASELINE = "baseline"`; `BaselineTransport(CaseTransport)`;
`BASELINE_MODEL = "keyword-baseline"`.

- [x] Write failing tests: `cli.main(["--mode", "baseline", "--json"])` returns 0, runs only `ask`, scores all
  22 cases with no error and gives the same scores twice; supported cases have `citation_validity` 1.0
  whenever support is right; a request with a cut excerpt is quoted without `...`; no hits gives a clean
  refusal; `--record` and `--suite template` exit with `EXIT_USAGE`; a case error returns 1.
- [x] Run; expect failures. Implement with contract models only, never hand-written JSON. An unknown path
  answers 404, so a new AI call shows as a case error.
- [x] Run; expect a pass. Break each new guard once and confirm its test fails.

### Task 4: Paid runs (owner's OK first)

- [ ] Read the OpenRouter usage counter (owner only, so the real cost is not known here).
- [x] Start the AI service with `AI_MODEL=meta/muse-ember-1.1`.
- [x] Score `--suite ask` live without `--record`. Read every new case's answer.
- [x] If a real weakness shows, fix it, then score again. The search fix and the retry feedback have
  offline tests; the new exam prompt sentence was checked only by the live runs.
- [x] Record `radar`, `ask`, `template` and `mock_exam` (radar's cost was not compared with $0.03).
- [x] Repeat `ask` and `mock_exam`; keep every result (all in `evals/README.md`).

### Task 5: Results and docs

- [x] Update the counts in `test_runner.py`: 22 `ask` cases, and 7/8 for the leaky refusal.
- [x] Run `scripts/run_evals.sh`; expect 29 cases, `Overall: pass` and 0 drifted calls. Report misses as misses.
- [x] Update `README.md`, `evals/README.md`, `docs/demo-video.md`, `docs/decisions.md`, `docs/guards.md` and
  row 3.14 of `docs/plan.md`.
- [x] Run `scripts/check_all.sh` as written; quote its last line.
