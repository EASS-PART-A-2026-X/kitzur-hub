"""Printing a run report as a Markdown table, or as JSON for ``--json``."""

from pydantic import TypeAdapter

from evals.types import JSON_INDENT, RunMode, RunReport

REPORT = TypeAdapter(RunReport)
HEADER = (
    "| Suite | Cases | Metric | Value | Threshold | Result | Elapsed ms |",
    "|---|---|---|---|---|---|---|",
)
ROW = "| {suite} | {cases} | {metric} | {value} | {threshold:.2f} | {result} | {elapsed} |"
CASES_HEADER = ("| Suite | Slice | Cases passed |", "|---|---|---|")
CASES_ROW = "| {suite} | {slice} | {passed}/{cases} |"
ALL_CASES = "all"
TITLE = "## Evals: {mode} mode, model {model}"
ERROR = "- {suite}/{course}/{case}: {error}"
ERRORS_TITLE = "Case errors:"
DRIFT_SUMMARY = "Replay drift: {drifted} of {calls} calls no longer match the recorded request."
DRIFT = "- {recording}: {drifted} of {calls}"
OVERALL = "Overall: {result}"
NOT_ENFORCED = "baseline, thresholds not enforced"
NOT_APPLICABLE = "n/a"
NO_MODEL = "not labelled"
PASSED = "pass"
FAILED = "FAIL"


def _verdict(passed: bool) -> str:
    """Return the word shown for a pass or a failure."""
    return PASSED if passed else FAILED


def _drift_lines(report: RunReport) -> list[str]:
    """Count the replayed calls whose request changed, in total and per recording that has any."""
    if not report.replayed:
        return []
    drifted = [item for item in report.replayed if item.drifted]
    total = DRIFT_SUMMARY.format(
        drifted=sum(item.drifted for item in drifted),
        calls=sum(item.calls for item in report.replayed),
    )
    rows = [
        DRIFT.format(recording=item.recording, drifted=item.drifted, calls=item.calls)
        for item in drifted
    ]
    return ["", total, *rows]


def _case_lines(report: RunReport) -> list[str]:
    """Count the cases that passed every metric, per suite and per slice."""
    lines = ["", *CASES_HEADER]
    for suite in report.suites:
        counts = [(ALL_CASES, suite.passed_cases, len(suite.cases))]
        counts += [(item.slice, item.passed, item.cases) for item in suite.slices]
        lines.extend(
            CASES_ROW.format(suite=suite.suite, slice=kind, passed=passed, cases=cases)
            for kind, passed, cases in counts
        )
    return lines


def to_markdown(report: RunReport) -> str:
    """Render the report: metrics, cases passed, any case errors, then the replay drift.

    Args:
        report: The run report.

    Returns:
        Markdown text.
    """
    lines = [TITLE.format(mode=report.mode, model=report.model or NO_MODEL), "", *HEADER]
    errors: list[str] = []
    for suite in report.suites:
        for metric in suite.metrics:
            value = NOT_APPLICABLE if metric.value is None else f"{metric.value:.2f}"
            lines.append(
                ROW.format(
                    suite=suite.suite,
                    cases=metric.cases,
                    metric=metric.name,
                    value=value,
                    threshold=metric.threshold,
                    result=_verdict(metric.passed),
                    elapsed=suite.elapsed_ms,
                )
            )
        errors.extend(
            ERROR.format(suite=suite.suite, course=case.course, case=case.case_id, error=case.error)
            for case in suite.cases
            if case.error is not None
        )
    lines.extend(_case_lines(report))
    if errors:
        lines.extend(["", ERRORS_TITLE, *errors])
    lines.extend(_drift_lines(report))
    overall = NOT_ENFORCED if report.mode is RunMode.BASELINE else _verdict(report.passed)
    lines.extend(["", OVERALL.format(result=overall)])
    return "\n".join(lines)


def to_json(report: RunReport) -> str:
    """Render the whole report, with every case's scores, as JSON."""
    return REPORT.dump_json(report, indent=JSON_INDENT).decode()
