"""The command line end to end, offline: real pipelines, committed recordings, thresholds."""

import json
import shutil
from pathlib import Path

import pytest

import evals.__main__ as cli
from evals.datasets import RECORDINGS
from evals.types import SuiteName

LEAKY_CASE = "alg_untaught_p_np"
SUPPORTED_CASE = "alg_knapsack_recurrence"
LEAKY_RESULT = {
    "type": "result",
    "supported": True,
    "answer": "P ו-NP נלמדו בשיעור 2.",
    "citations": [{"segment_ref": "S1", "quote": "ומה ההבדל בין BFS ל-DFS בשימוש?"}],
    "general_answer": None,
}


@pytest.fixture
def recordings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A private copy of the committed recordings that the command line replays."""
    copy = tmp_path / "recordings"
    shutil.copytree(RECORDINGS, copy)
    monkeypatch.setattr(cli, "RECORDINGS", copy)
    return copy


def _report(capsys: pytest.CaptureFixture[str], *argv: str) -> tuple[int, dict]:
    """Run the command line with ``--json`` and return its exit code and report."""
    code = cli.main([*argv, "--json"])
    return code, json.loads(capsys.readouterr().out)


def test_offline_run_passes_every_suite(capsys: pytest.CaptureFixture[str]) -> None:
    """All 23 committed cases replay through the real pipelines and meet every threshold."""
    code, report = _report(capsys)

    assert code == 0 and report["passed"] is True
    cases = {suite["suite"]: len(suite["cases"]) for suite in report["suites"]}
    assert cases == {
        SuiteName.ASK: 16,
        SuiteName.TEMPLATE: 2,
        SuiteName.MOCK_EXAM: 1,
        SuiteName.RADAR: 4,
    }
    assert all(case["error"] is None for s in report["suites"] for case in s["cases"])


def test_markdown_report_has_a_row_per_metric(capsys: pytest.CaptureFixture[str]) -> None:
    """The default output is a Markdown table that ends with the overall verdict."""
    assert cli.main(["--suite", "template"]) == 0
    out = capsys.readouterr().out
    assert "| template | 2 | choose_k_match | 1.00 | 1.00 | pass |" in out
    assert out.rstrip().endswith("Overall: pass")


def test_course_and_suite_filters(capsys: pytest.CaptureFixture[str]) -> None:
    """``--course`` and ``--suite`` narrow the run; a course without a suite's cases is n/a."""
    code, report = _report(capsys, "--course", "eass", "--suite", "ask")
    [suite] = report["suites"]
    assert code == 0 and {case["course"] for case in suite["cases"]} == {"eass"}
    assert len(suite["cases"]) == 6

    code, report = _report(capsys, "--course", "eass", "--suite", "mock_exam")
    assert code == 0 and all(m["value"] is None for m in report["suites"][0]["metrics"])


def test_leaky_refusal_fails_the_run(recordings: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Break it on purpose: a recorded answer that cites lectures for an untaught topic."""
    path = recordings / SuiteName.ASK / f"{LEAKY_CASE}.json"
    recording = json.loads(path.read_text("utf-8"))
    recording["calls"][-1]["body_lines"][-2] = json.dumps(LEAKY_RESULT, ensure_ascii=False)
    path.write_text(json.dumps(recording, ensure_ascii=False), "utf-8")

    code, report = _report(capsys, "--suite", "ask")

    assert code == 1 and report["passed"] is False
    metrics = {m["name"]: m for m in report["suites"][0]["metrics"]}
    assert metrics["refusal_cleanliness"]["passed"] is False
    assert metrics["refusal_cleanliness"]["value"] == pytest.approx(5 / 6)
    assert cli.main(["--suite", "ask", "--no-fail"]) == 0


def test_missing_recording_is_a_case_error(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A deleted recording fails its case loudly and names the fix in the report."""
    (recordings / SuiteName.MOCK_EXAM / "alg_full_exam.json").unlink()

    assert cli.main(["--suite", "mock_exam"]) == 1
    out = capsys.readouterr().out
    assert "mock_exam/algorithms-1/alg_full_exam: No recording" in out
    assert "| mock_exam | 1 | completion_rate | 0.00 | 0.75 | FAIL |" in out


def test_stale_recording_is_a_case_error(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A recording whose calls no longer match the pipeline fails instead of degrading."""
    path = recordings / SuiteName.TEMPLATE / "alg_2026_single.json"
    recording = json.loads(path.read_text("utf-8"))
    recording["calls"][0]["path"] = "/templates/other"
    path.write_text(json.dumps(recording, ensure_ascii=False), "utf-8")

    code, report = _report(capsys, "--suite", "template")

    [failed] = [c for c in report["suites"][0]["cases"] if c["error"]]
    assert code == 1 and failed["case_id"] == "alg_2026_single"
    assert "expected POST /templates/other" in failed["error"]


def test_changed_requests_are_reported_not_failed(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A call whose recorded body hash differs still replays, and both reports count it."""
    path = recordings / SuiteName.TEMPLATE / "alg_2026_single.json"
    recording = json.loads(path.read_text("utf-8"))
    recording["calls"][0]["request_sha256"] = "changed"
    path.write_text(json.dumps(recording, ensure_ascii=False), "utf-8")

    code, report = _report(capsys, "--suite", "template")

    assert code == 0 and len(report["replayed"]) == 2
    assert {"recording": "template/alg_2026_single", "calls": 1, "drifted": 1} in report["replayed"]
    assert cli.main(["--suite", "template"]) == 0
    out = capsys.readouterr().out
    assert "of 2 calls no longer match the recorded request." in out
    assert "- template/alg_2026_single: 1 of 1" in out


def test_bad_arguments_exit_with_usage_errors(capsys: pytest.CaptureFixture[str]) -> None:
    """``--record`` needs live mode; an unknown course is refused before anything runs."""
    with pytest.raises(SystemExit) as stopped:
        cli.main(["--record"])
    assert stopped.value.code == cli.EXIT_USAGE
    assert cli.main(["--course", "nope"]) == cli.EXIT_USAGE
    assert "Unknown course nope" in capsys.readouterr().err


def test_live_mode_refuses_an_unreachable_ai_service(capsys: pytest.CaptureFixture[str]) -> None:
    """Live mode checks the AI service first; the test guard keeps it off the network."""
    assert cli.main(["--mode", "live", "--ai-url", "http://127.0.0.1:9"]) == cli.EXIT_USAGE
    assert "did not answer its health check" in capsys.readouterr().err


def test_one_errored_case_fails_the_run_even_when_averages_pass(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Break it on purpose: one deleted ask recording fails the run on its own."""
    (recordings / SuiteName.ASK / f"{SUPPORTED_CASE}.json").unlink()

    code, report = _report(capsys, "--suite", "ask")

    [suite] = report["suites"]
    assert code == 1 and report["passed"] is False and suite["passed"] is False
    assert all(metric["passed"] for metric in suite["metrics"])
    [failed] = [case for case in suite["cases"] if case["error"]]
    assert failed["case_id"] == SUPPORTED_CASE and "No recording" in failed["error"]
