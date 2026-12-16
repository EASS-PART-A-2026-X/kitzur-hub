"""Run drills against the drill stack, always restoring, and print a result table."""

import argparse
import sys
import time
from collections.abc import Callable, Sequence

from drills.catalog import DRILLS
from drills.compose import Compose, ComposeError
from drills.config import FRONTEND, SESSION_ENV
from drills.context import Ctx, Drill, Outcome
from drills.probe import UrllibHttp
from drills.report import row, summary

EXIT_OK = 0
EXIT_FAILED = 1
EXIT_USAGE = 2


def _attempt(drill: Drill, ctx: Ctx) -> Outcome:
    """Run one drill and its restore; an error in either is the drill's failed result.

    Developer note: the restore runs even when the drill raised or was interrupted, and its
    own error is caught too, so one broken drill never stops the others or skips the teardown.

    Args:
        drill: The drill.
        ctx: Drill context.

    Returns:
        What the drill saw, or the first error.
    """
    outcome = Outcome(passed=False, observed="interrupted")
    try:
        outcome = drill.run(ctx)
    except Exception as error:
        outcome = Outcome(passed=False, observed=f"error: {error}")
    finally:
        # Ctrl+C skips the except above but not this restore, so no fault outlives the run.
        try:
            drill.restore(ctx)
        except Exception as error:
            outcome = Outcome(passed=False, observed=f"{outcome.observed}; restore error: {error}")
    return outcome


def run_drills(
    drills: Sequence[Drill],
    ctx: Ctx,
    *,
    keep: bool,
    write: Callable[[str], None],
    color: bool,
) -> int:
    """Start the stack, run each drill, restore after each one, and tear down at the end.

    Developer note: the teardown sits in a ``finally`` block, so a failing drill, an
    exception or Ctrl+C never leaves the stack running.

    Args:
        drills: Drills to run, in order.
        ctx: Drill context.
        keep: Leave the stack running at the end (to keep the status page open).
        write: Output line sink.
        color: Use ANSI colors.

    Returns:
        ``0`` when every drill passed, ``1`` otherwise.
    """
    results: list[bool] = []
    try:
        write(f"Starting the drill stack ({FRONTEND}/status shows it live)...")
        try:
            ctx.stack.up()
        except ComposeError as error:
            write(f"The drill stack did not start: {error}")
            return EXIT_FAILED
        for drill in drills:
            started = ctx.clock()
            outcome = _attempt(drill, ctx)
            results.append(outcome.passed)
            write(row(drill.name, drill.prediction, outcome, ctx.clock() - started, color=color))
    finally:
        if not keep:
            ctx.stack.down(volumes=True)
    write(summary(results))
    return EXIT_OK if results and all(results) else EXIT_FAILED


def _real_ctx(hold: float) -> Ctx:
    """Build the context that drives the real drill stack."""
    return Ctx(
        stack=Compose(SESSION_ENV),
        http=UrllibHttp(),
        sleep=time.sleep,
        clock=time.monotonic,
        hold_seconds=hold,
    )


def main(
    argv: Sequence[str],
    make_ctx: Callable[[float], Ctx] = _real_ctx,
    write: Callable[[str], None] = print,
) -> int:
    """Parse arguments and run the chosen drills.

    Args:
        argv: Command-line arguments.
        make_ctx: Builds the context from the hold seconds (tests pass fakes).
        write: Output line sink.

    Returns:
        The exit code.
    """
    parser = argparse.ArgumentParser(description="Failure drills on a throwaway Compose stack.")
    parser.add_argument("--only", help="run one drill by name")
    parser.add_argument("--hold", type=float, default=0.0, help="keep each fault N seconds")
    parser.add_argument("--keep", action="store_true", help="leave the stack running at the end")
    args = parser.parse_args(argv)
    names = [drill.name for drill in DRILLS]
    if args.only is not None and args.only not in names:
        write(f"Unknown drill {args.only!r}. Drills: {', '.join(names)}")
        return EXIT_USAGE
    chosen = [drill for drill in DRILLS if args.only in (None, drill.name)]
    return run_drills(
        chosen, make_ctx(args.hold), keep=args.keep, write=write, color=sys.stdout.isatty()
    )
