"""Command line: ``uv run --project backend python -m evals [--mode offline|live|baseline]``.

Offline (the default) replays ``evals/recordings/`` and needs no key and no network. Live calls
the AI service at ``--ai-url``; ``--record`` also overwrites the recordings with its replies.
Baseline scores the ask suite with keyword search and no AI, free and offline.
"""

import argparse
import sys
from collections.abc import Callable

from app.ai_client import AIClient, AIServiceUnavailable
from kitzur_contracts.ai_mode import AIMode

from evals import messages
from evals.baseline import BASELINE_MODEL, BaselineTransport
from evals.datasets import RECORDINGS, UnknownCourse, load_courses
from evals.harness import open_env
from evals.recording_files import RecordingKey
from evals.replay import ReplayTransport
from evals.report import to_json, to_markdown
from evals.runner import run_all
from evals.suites import SUITES
from evals.transport import CaseTransport, RecordingTransport
from evals.types import RunMode, RunReport, SuiteName

DEFAULT_AI_URL = "http://127.0.0.1:8001"
ALL_SUITES = "all"
UNLABELLED_MODEL = "unlabelled"
EXIT_FAILED = 1
EXIT_USAGE = 2


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse the command line, refusing options the chosen mode cannot honour."""
    parser = argparse.ArgumentParser(prog="evals", description=__doc__)
    parser.add_argument("--mode", choices=list(RunMode), default=RunMode.OFFLINE, type=RunMode)
    parser.add_argument("--suite", choices=[ALL_SUITES, *SuiteName], default=ALL_SUITES)
    parser.add_argument("--course", default=None, help="one course slug, e.g. algorithms-1")
    parser.add_argument("--ai-url", default=DEFAULT_AI_URL, help="AI service URL (live mode)")
    parser.add_argument("--model", default=None, help="model label, e.g. meta/muse-ember-1.1")
    parser.add_argument("--record", action="store_true", help="overwrite evals/recordings")
    parser.add_argument("--json", action="store_true", help="print the report as JSON")
    parser.add_argument("--no-fail", action="store_true", help="exit 0 even below a threshold")
    args = parser.parse_args(argv)
    if args.record and args.mode is not RunMode.LIVE:
        parser.error(messages.RECORD_NEEDS_LIVE)
    if args.mode is RunMode.BASELINE:
        if args.suite not in (ALL_SUITES, SuiteName.ASK):
            parser.error(messages.BASELINE_ONLY_ASK)
        args.suite = SuiteName.ASK
        args.model = BASELINE_MODEL
    return args


def transports(args: argparse.Namespace) -> Callable[[RecordingKey], CaseTransport]:
    """Return the transport factory for the mode: replay, baseline, or forward and record."""
    if args.mode is RunMode.OFFLINE:

        def replay(key: RecordingKey) -> CaseTransport:
            """Replay the recording."""
            return ReplayTransport.load(key, RECORDINGS)

        return replay
    if args.mode is RunMode.BASELINE:
        return lambda _key: BaselineTransport()
    target = RECORDINGS if args.record else None
    label = args.model or UNLABELLED_MODEL

    def record(key: RecordingKey) -> CaseTransport:
        """Forward the calls to the AI service, keeping a copy."""
        return RecordingTransport(key, label, target)

    return record


def check_ai(url: str) -> str | None:
    """Return why the AI service at ``url`` is not ready, or None when it runs a real model."""
    client = AIClient(base_url=url)
    try:
        client.health()
        if client.get_mode().mode is AIMode.OFFLINE:
            return messages.AI_OFFLINE.format(url=url)
    except AIServiceUnavailable as exc:
        return messages.AI_NOT_READY.format(url=url, error=exc)
    finally:
        client.close()
    return None


def succeeded(report: RunReport) -> bool:
    """Return whether the run is good; a baseline may miss thresholds but never error."""
    if report.mode is RunMode.BASELINE:
        return all(case.error is None for suite in report.suites for case in suite.cases)
    return report.passed


def main(argv: list[str] | None = None) -> int:
    """Run the evals and print the report.

    Returns:
        0 when the run succeeded (or ``--no-fail``), 1 when it did not, 2 on bad input.
    """
    args = parse_args(argv)
    try:
        courses = load_courses(args.course)
    except UnknownCourse as exc:
        print(exc, file=sys.stderr)
        return EXIT_USAGE
    if args.mode is RunMode.LIVE:
        problem = check_ai(args.ai_url)
        if problem is not None:
            print(problem, file=sys.stderr)
            return EXIT_USAGE
    names = list(SuiteName) if args.suite == ALL_SUITES else [SuiteName(args.suite)]
    with open_env(transports(args), args.ai_url) as env:
        report = run_all([SUITES[name] for name in names], env, courses, args.mode, args.model)
    print(to_json(report) if args.json else to_markdown(report))
    return 0 if succeeded(report) or args.no_fail else EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main())
