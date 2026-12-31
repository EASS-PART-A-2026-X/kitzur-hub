"""The non-AI baseline: the real pipeline and scorers, with keyword search and a fixed reply."""

import json
from collections.abc import Iterator

import httpx
import pytest
from app.ai_client import AIClient
from kitzur_contracts.ai_stream import LectureResult, LectureSegmentInput
from kitzur_contracts.enums import SpeakerRole

import evals.__main__ as cli
from evals.baseline import BASELINE_MODEL, BaselineTransport
from evals.tests.conftest import OFFLINE_URL
from evals.types import RunMode, SuiteName

BASELINE = ("--mode", RunMode.BASELINE)
CUT_TEXT = "...תכונת החתך: נחלק את הצמתים לשתי קבוצות..."
NO_HITS_CASE = "alg_off_topic_cake"


@pytest.fixture
def client() -> Iterator[AIClient]:
    """The backend's AI client, answered by the baseline."""
    ai = AIClient(base_url=OFFLINE_URL, transport=BaselineTransport())
    yield ai
    ai.close()


def _report(capsys: pytest.CaptureFixture[str]) -> tuple[int, dict]:
    """Run the baseline with ``--json`` and return its exit code and report."""
    code = cli.main([*BASELINE, "--json"])
    return code, json.loads(capsys.readouterr().out)


def test_baseline_scores_every_ask_case_the_same_each_time(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """The baseline is free and repeatable, so its row can be compared with any model's."""
    code, report = _report(capsys)
    _, again = _report(capsys)

    [suite] = report["suites"]
    assert code == 0 and report["model"] == BASELINE_MODEL
    assert suite["suite"] == SuiteName.ASK and len(suite["cases"]) == 22
    assert all(case["error"] is None and case["scores"] for case in suite["cases"])
    assert suite["cases"] == again["suites"][0]["cases"]
    for case in suite["cases"]:
        if "citation_validity" in case["scores"]:
            assert case["scores"]["citation_validity"] == case["scores"]["support_accuracy"]


def test_a_cut_excerpt_is_quoted_without_its_marks(client: AIClient) -> None:
    """The marks around a cut excerpt are not the lecturer's words, so they are not quoted."""
    segment = LectureSegmentInput(
        ref="S1", time="21:25", speaker=SpeakerRole.LECTURER, text=CUT_TEXT
    )
    *_, result = client.stream_lecture_answer("מהי תכונת החתך?", [segment])

    assert isinstance(result, LectureResult) and result.supported
    assert result.citations[0].segment_ref == "S1"
    assert result.citations[0].quote == "תכונת החתך: נחלק את הצמתים לשתי קבוצות"


def test_a_question_without_hits_is_a_clean_refusal(capsys: pytest.CaptureFixture[str]) -> None:
    """With no excerpt to quote, the pipeline asks for a general answer and saves a refusal."""
    _, report = _report(capsys)
    [case] = [c for c in report["suites"][0]["cases"] if c["case_id"] == NO_HITS_CASE]
    assert case["scores"]["refusal_cleanliness"] == 1.0


def test_markdown_says_thresholds_are_not_enforced(capsys: pytest.CaptureFixture[str]) -> None:
    """A low baseline score is expected, so the report does not call the run failed."""
    assert cli.main([*BASELINE]) == 0
    assert "Overall: baseline, thresholds not enforced" in capsys.readouterr().out


@pytest.mark.parametrize("extra", [["--record"], ["--suite", "template"]], ids=["record", "suite"])
def test_baseline_refuses_what_it_cannot_do(extra: list[str]) -> None:
    """The baseline never records and only answers the ask suite."""
    with pytest.raises(SystemExit) as stopped:
        cli.main([*BASELINE, *extra])
    assert stopped.value.code == cli.EXIT_USAGE


def test_a_case_error_fails_the_baseline(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """A low score is expected; a broken pipeline is not."""

    def broken(_self: BaselineTransport, _request: httpx.Request) -> httpx.Response:
        """Answer every call as an endpoint the baseline does not know."""
        return httpx.Response(httpx.codes.NOT_FOUND)

    monkeypatch.setattr(BaselineTransport, "handle_request", broken)
    code, report = _report(capsys)
    assert code == cli.EXIT_FAILED
    assert any(case["error"] for case in report["suites"][0]["cases"])
