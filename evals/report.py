"""Printing a run report as a Markdown table, or as JSON for ``--json``."""

from pydantic import TypeAdapter

from evals.types import RunReport

REPORT = TypeAdapter(RunReport)
HEADER = (
    "| Suite | Cases | Metric | Value | Threshold | Result | Elapsed ms |",
    "|---|---|---|---|---|---|---|",
)
ROW = "| {suite} | {cases} | {metric} | {value} | {threshold:.2f} | {result} | {elapsed} |"
TITLE = "## Evals: {mode} mode, model {model}"
ERROR = "- {suite}/{course}/{case}: {error}"
ERRORS_TITLE = "Case errors:"
OVERALL = "Overall: {result}"
NOT_APPLICABLE = "n/a"
NO_MODEL = "not labelled"
PASSED = "pass"
FAILED = "FAIL"
JSON_INDENT = 2


def _verdict(passed: bool) -> str:
    """Return the word shown for a pass or a failure."""
    return PASSED if passed else FAILED


def to_markdown(report: RunReport) -> str:
    """Render the report: one table row per suite metric, then any case errors.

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
    if errors:
        lines.extend(["", ERRORS_TITLE, *errors])
    lines.extend(["", OVERALL.format(result=_verdict(report.passed))])
    return "\n".join(lines)


def to_json(report: RunReport) -> str:
    """Render the whole report, with every case's scores, as JSON."""
    return REPORT.dump_json(report, indent=JSON_INDENT).decode()
