"""Cases passed per suite and per slice, so a good average cannot hide a weak kind."""

from evals.harness import EvalEnv
from evals.report import to_markdown
from evals.runner import case_passed, run_suite, summarize_slices
from evals.scoring import AskMetric
from evals.suites import Suite
from evals.types import (
    AskSlice,
    CaseResult,
    ReplayedRecording,
    RunMode,
    RunReport,
    SliceSummary,
    SuiteName,
)

COURSE = "algorithms-1"
RIGHT = CaseResult("right", COURSE, {AskMetric.SUPPORT_ACCURACY: 1.0}, None, AskSlice.MESSY)
WRONG = CaseResult(
    "wrong",
    COURSE,
    {AskMetric.SUPPORT_ACCURACY: 1.0, AskMetric.HEBREW_RATE: 0.0},
    None,
    AskSlice.MESSY,
)
ERRORED = CaseResult(
    "errored", COURSE, {AskMetric.SUPPORT_ACCURACY: 1.0}, "crash", AskSlice.ORDINARY
)
UNSLICED = CaseResult("plain", COURSE, {AskMetric.SUPPORT_ACCURACY: 1.0})


def test_a_case_passes_only_with_every_score_full_and_no_error() -> None:
    """One missed metric or an error is enough to fail a case."""
    assert [case_passed(result) for result in (RIGHT, WRONG, ERRORED)] == [True, False, False]


def test_slices_count_errored_cases_and_skip_unsliced_ones() -> None:
    """An errored case stays in the total; suites without slices add no rows."""
    assert summarize_slices([RIGHT, WRONG, ERRORED, UNSLICED]) == [
        SliceSummary(AskSlice.ORDINARY, 0, 1),
        SliceSummary(AskSlice.MESSY, 1, 2),
    ]
    assert summarize_slices([UNSLICED]) == []


def test_report_shows_passed_cases_per_suite_and_slice(offline_env: EvalEnv) -> None:
    """The Markdown report prints passed/total for the suite and each of its slices."""
    suite = Suite(SuiteName.ASK, lambda _env, _course: [RIGHT, WRONG], {})
    summary = run_suite(suite, offline_env, [None])
    replayed: list[ReplayedRecording] = []

    out = to_markdown(RunReport(RunMode.OFFLINE, None, [summary], summary.passed, replayed))

    assert summary.passed_cases == 1
    assert "| ask | all | 1/2 |" in out
    assert "| ask | messy | 1/2 |" in out
