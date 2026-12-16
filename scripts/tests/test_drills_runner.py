"""Tests for the drill runner: selection, demo hold, restore on failure, teardown and report."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from drill_fakes import make_ctx

from drills.catalog import DRILLS, DrillName
from drills.compose import ComposeError
from drills.config import Service
from drills.context import Drill, Outcome
from drills.probe import Probe
from drills.report import row, summary
from drills.runner import main, run_drills

ESC = "\x1b["


def failing_drill(log: list[tuple[str, object]]) -> Drill:
    """A drill whose run raises, recording its restore."""

    def run(_ctx: object) -> Outcome:
        raise RuntimeError("boom")

    return Drill(
        name=DrillName.AI_DOWN,
        prediction="never reached",
        run=run,
        restore=lambda _ctx: log.append(("restore-step", None)),
    )


def test_row_shows_every_column_without_color() -> None:
    """A row names the drill, its prediction, what was seen, the time and PASS."""
    text = row(
        "ai-down", "503 fast", Outcome(passed=True, observed="503 in 0.2s"), 1.25, color=False
    )
    for part in ("ai-down", "503 fast", "503 in 0.2s", "1.2s", "PASS"):
        assert part in text
    assert ESC not in text


def test_row_colors_only_when_asked() -> None:
    """A terminal gets colored PASS/FAIL."""
    assert ESC in row("x", "y", Outcome(passed=False, observed="z"), 0.0, color=True)


def test_summary_counts_both() -> None:
    """The summary line counts passed and failed drills."""
    assert summary([True, False, True]) == "Drills: 2 passed, 1 failed"


def test_a_raising_drill_still_restores_and_tears_down() -> None:
    """A drill that raises is restored, reported as FAIL with the error, and the stack removed."""
    log: list[tuple[str, object]] = []
    lines: list[str] = []
    code = run_drills(
        [failing_drill(log)], make_ctx(log), keep=False, write=lines.append, color=False
    )
    assert code == 1
    assert ("restore-step", None) in log
    assert log[-1] == ("down", True)
    assert any("FAIL" in line and "boom" in line for line in lines)


def test_keep_leaves_the_stack_up() -> None:
    """With keep, the stack is not removed at the end."""
    log: list[tuple[str, object]] = []
    run_drills(
        [failing_drill(log)], make_ctx(log), keep=True, write=lambda _line: None, color=False
    )
    assert ("down", True) not in log


def test_only_runs_the_named_drill() -> None:
    """--only picks exactly one drill."""
    log: list[tuple[str, object]] = []
    code = main(
        ["--only", DrillName.AI_DOWN],
        make_ctx=lambda hold: make_ctx(log, hold),
        write=lambda _l: None,
    )
    assert code == 0
    assert ("stop", Service.AI) in log
    assert ("stop", Service.BACKEND) not in log


def test_unknown_drill_name_lists_the_names() -> None:
    """An unknown name exits 2 and prints every drill name."""
    lines: list[str] = []
    code = main(["--only", "nope"], make_ctx=lambda hold: make_ctx([], hold), write=lines.append)
    assert code == 2
    assert all(drill.name in lines[-1] for drill in DRILLS)


def test_hold_keeps_the_fault_before_restoring() -> None:
    """--hold 3 sleeps 3 seconds after breaking the AI service and before starting it again."""
    log: list[tuple[str, object]] = []
    main(
        ["--only", DrillName.AI_DOWN, "--hold", "3"],
        make_ctx=lambda hold: make_ctx(log, hold),
        write=lambda _l: None,
    )
    stop = log.index(("stop", Service.AI))
    start = log.index(("start", Service.AI))
    assert ("sleep", 3.0) in log[stop:start]


def test_drills_run_in_the_documented_order() -> None:
    """The catalog lists the six drills in the order the runbook shows them."""
    assert [drill.name for drill in DRILLS] == list(DrillName)


@pytest.mark.parametrize("name", list(DrillName))
def test_every_drill_has_a_prediction(name: DrillName) -> None:
    """Each drill states what it expects before it runs."""
    drill = next(drill for drill in DRILLS if drill.name == name)
    assert drill.prediction


def test_a_failing_restore_is_a_failed_drill_and_the_rest_still_run() -> None:
    """A raising restore fails its drill; the next drill still runs and the stack is removed."""
    log: list[tuple[str, object]] = []
    lines: list[str] = []

    def broken_restore(_ctx: object) -> None:
        raise RuntimeError("restore broke")

    first = Drill(
        name=DrillName.AI_DOWN,
        prediction="p",
        run=lambda _ctx: Outcome(passed=True, observed="ok"),
        restore=broken_restore,
    )
    second = Drill(
        name=DrillName.BACKEND_DOWN,
        prediction="p",
        run=lambda _ctx: Outcome(passed=True, observed="second ran"),
        restore=lambda _ctx: None,
    )
    code = run_drills([first, second], make_ctx(log), keep=False, write=lines.append, color=False)
    assert code == 1
    assert any("FAIL" in line and "restore broke" in line for line in lines)
    assert any("second ran" in line for line in lines)
    assert log[-1] == ("down", True)


def test_job_drills_restore_by_waiting_for_an_idle_queue() -> None:
    """Job drills leave no job behind: their restore waits until nothing runs or waits."""
    log: list[tuple[str, object]] = []
    ctx = make_ctx(log)
    busy = iter([1, 1, 0])
    ctx.http.get = lambda _url: Probe(200, 0.0, {"running": next(busy), "queued": 0})
    for name in (DrillName.BACKEND_CRASH, DrillName.QUEUE_FULL, DrillName.SLOW_AI):
        busy = iter([1, 1, 0])
        drill = next(drill for drill in DRILLS if drill.name == name)
        drill.restore(ctx)
        assert next(busy, "spent") == "spent"


def test_a_stack_that_will_not_start_is_one_clear_line() -> None:
    """If Docker cannot start the stack, the run fails with its error, not a traceback."""
    log: list[tuple[str, object]] = []
    lines: list[str] = []
    ctx = make_ctx(log)

    def broken_up(extra: dict[str, str] | None = None) -> None:
        raise ComposeError("build failed")

    ctx.stack.up = broken_up
    code = run_drills(DRILLS, ctx, keep=False, write=lines.append, color=False)
    assert code == 1
    assert "build failed" in lines[-1]
    assert log[-1] == ("down", True)


def test_ctrl_c_still_restores_the_drill_and_tears_down() -> None:
    """Ctrl+C during a drill restores it before the run stops, and the stack is removed."""
    log: list[tuple[str, object]] = []

    def interrupted(_ctx: object) -> Outcome:
        raise KeyboardInterrupt

    drill = Drill(
        name=DrillName.AI_DOWN,
        prediction="p",
        run=interrupted,
        restore=lambda _ctx: log.append(("restore-step", None)),
    )
    with pytest.raises(KeyboardInterrupt):
        run_drills([drill], make_ctx(log), keep=False, write=lambda _l: None, color=False)
    assert ("restore-step", None) in log
    assert log[-1] == ("down", True)


def test_a_queue_that_never_empties_fails_the_restore() -> None:
    """If jobs are still running after the wait, the restore raises instead of passing quietly."""
    ctx = make_ctx([])
    ctx.http.get = lambda _url: Probe(200, 0.0, {"running": 1, "queued": 0})
    drill = next(drill for drill in DRILLS if drill.name == DrillName.SLOW_AI)
    with pytest.raises(RuntimeError):
        drill.restore(ctx)
