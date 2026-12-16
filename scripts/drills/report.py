"""The drill runner's output: one aligned row per drill and a summary line."""

from collections.abc import Sequence

from drills.context import Outcome

GREEN = "\x1b[32m"
RED = "\x1b[31m"
DIM = "\x1b[2m"
RESET = "\x1b[0m"
PASS = "PASS"
FAIL = "FAIL"
NAME_WIDTH = 16
TIME_WIDTH = 7


def _paint(text: str, code: str, *, color: bool) -> str:
    """Wrap text in an ANSI color when color is on."""
    return f"{code}{text}{RESET}" if color else text


def row(name: str, prediction: str, outcome: Outcome, seconds: float, *, color: bool) -> str:
    """Format one drill result.

    Args:
        name: Drill name.
        prediction: What was expected.
        outcome: What was seen.
        seconds: How long the drill took.
        color: Use ANSI colors (only on a terminal).

    Returns:
        Two lines: verdict, name, time and observation; then the prediction, dimmed.
    """
    verdict = _paint(PASS, GREEN, color=color) if outcome.passed else _paint(FAIL, RED, color=color)
    head = f"{verdict}  {name:<{NAME_WIDTH}} {f'{seconds:.1f}s':>{TIME_WIDTH}}  {outcome.observed}"
    expected = _paint(f"expected: {prediction}", DIM, color=color)
    return f"{head}\n{' ' * (len(PASS) + 2)}{expected}"


def summary(passed: Sequence[bool]) -> str:
    """Count passed and failed drills.

    Args:
        passed: One flag per drill run.

    Returns:
        For example ``Drills: 6 passed, 0 failed``.
    """
    ok = sum(passed)
    return f"Drills: {ok} passed, {len(passed) - ok} failed"
