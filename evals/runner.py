"""Running the chosen suites over the chosen courses and summarizing them against thresholds."""

import time

from evals.harness import EvalEnv
from evals.scoring import PASS
from evals.suites import Suite
from evals.types import (
    AskSlice,
    CaseResult,
    CourseSpec,
    MetricSummary,
    RunMode,
    RunReport,
    SliceSummary,
    SuiteSummary,
)

MS_PER_SECOND = 1000


def summarize_metric(name: str, threshold: float, results: list[CaseResult]) -> MetricSummary:
    """Average one metric over the cases it applies to and compare it with its threshold."""
    values = [result.scores[name] for result in results if name in result.scores]
    value = sum(values) / len(values) if values else None
    passed = value is None or value >= threshold
    return MetricSummary(name, threshold, len(values), value, passed)


def case_passed(result: CaseResult) -> bool:
    """Return True when a case ran without an error and got full marks on every metric."""
    return result.error is None and all(value >= PASS for value in result.scores.values())


def summarize_slices(results: list[CaseResult]) -> list[SliceSummary]:
    """Count passed cases per slice, in ``AskSlice`` order, leaving out slices with no case."""
    groups = [(kind, [r for r in results if r.slice is kind]) for kind in AskSlice]
    return [
        SliceSummary(kind, sum(map(case_passed, group)), len(group))
        for kind, group in groups
        if group
    ]


def run_suite(suite: Suite, env: EvalEnv, courses: list[CourseSpec]) -> SuiteSummary:
    """Run one suite over every course and summarize it.

    Args:
        suite: The suite.
        env: How to reach the AI service.
        courses: The courses to run.

    Returns:
        The suite's metrics, cases and elapsed time.
    """
    start = time.perf_counter()
    results = [result for course in courses for result in suite.run(env, course)]
    elapsed = round((time.perf_counter() - start) * MS_PER_SECOND)
    metrics = [
        summarize_metric(name, threshold, results) for name, threshold in suite.thresholds.items()
    ]
    # A case that errored fails its suite even when the other cases lift the averages.
    passed = all(metric.passed for metric in metrics) and all(r.error is None for r in results)
    passed_cases = sum(map(case_passed, results))
    slices = summarize_slices(results)
    return SuiteSummary(suite.name, metrics, results, elapsed, passed, passed_cases, slices)


def run_all(
    suites: list[Suite], env: EvalEnv, courses: list[CourseSpec], mode: RunMode, model: str | None
) -> RunReport:
    """Run every chosen suite and build the report.

    Args:
        suites: The suites, in report order.
        env: How to reach the AI service.
        courses: The courses to run.
        mode: Offline replay or live.
        model: The model label to show, if given.

    Returns:
        The run report.
    """
    summaries = [run_suite(suite, env, courses) for suite in suites]
    passed = all(summary.passed for summary in summaries)
    return RunReport(mode, model, summaries, passed, env.replayed)
