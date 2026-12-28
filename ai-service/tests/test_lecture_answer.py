"""POST /answer/lecture: the NDJSON contract and citation grounding, run with fake models."""

from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_stream import LectureAnswerRequest, LectureStreamEvent
from kitzur_contracts.limits import MAX_SEGMENTS
from pydantic import TypeAdapter
from pydantic_ai.exceptions import ContentFilterError
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCalls, FunctionModel

from app import messages
from app.agents.lecture import lecture_agent
from app.prompts import OFFLINE_UNSUPPORTED_MARKER, lecture_prompt
from app.settings import resolve_model_name
from tests.helpers import failing_model, kinds, scripted, stream_events

EVENTS = TypeAdapter(LectureStreamEvent)
SEGMENTS = [
    {
        "ref": "S1",
        "time": "12:30",
        "speaker": "lecturer",
        "text": "דוקר מריץ כל שירות בקונטיינר נפרד.",
    },
    {"ref": "S2", "time": "40:05", "speaker": "student", "text": "אפשר להריץ כמה קונטיינרים יחד?"},
]
SUPPORTED = {
    "supported": True,
    "answer": "דוקר מריץ כל שירות בקונטיינר נפרד.",
    "citations": [{"segment_ref": "S1", "quote": "כל שירות בקונטיינר נפרד"}],
}
HALLUCINATED = {**SUPPORTED, "citations": [{"segment_ref": "S99", "quote": "לא נאמר"}]}


def events(client: TestClient, body: dict) -> list[dict]:
    """Post a lecture question and return its decoded events."""
    return stream_events(client, "/answer/lecture", body, EVENTS)


def ask(question: str = "מה דוקר עושה?") -> dict:
    """Build a valid request body.

    Args:
        question: The student question.

    Returns:
        A request body with the two sample segments.
    """
    return {"question": question, "segments": SEGMENTS}


def test_supported_answer_streams_progress_and_cited_result(client: TestClient) -> None:
    """Started, increasing measured progress, then a result citing a provided segment."""
    with lecture_agent.override(model=scripted(SUPPORTED)):
        stream = events(client, ask())

    assert stream[0] == {"type": "started", "model": "test"}
    progress = [e["chars"] for e in stream[1:-1] if e["type"] == "progress"]
    assert len(progress) > 1
    assert progress == sorted(progress)
    assert stream[-1] == {"type": "result", "general_answer": None, **SUPPORTED}


def test_unsupported_answer_has_general_answer_and_no_citations(client: TestClient) -> None:
    """A question the excerpts do not answer returns only a general answer."""
    leaky = {
        "supported": False,
        "answer": "לא אמור להופיע",
        "citations": [{"segment_ref": "S1", "quote": "דוקר"}],
        "general_answer": "Kubernetes מנהל קונטיינרים על כמה שרתים.",
    }
    with lecture_agent.override(model=scripted(leaky)):
        result = events(client, ask("מה זה Kubernetes?"))[-1]

    assert result == {
        "type": "result",
        "supported": False,
        "answer": None,
        "citations": [],
        "general_answer": leaky["general_answer"],
    }


def test_hallucinated_ref_triggers_one_validator_retry(client: TestClient) -> None:
    """An unknown segment ref is retried once, reported, and the second answer wins."""
    with lecture_agent.override(model=scripted(HALLUCINATED, SUPPORTED)):
        stream = events(client, ask())

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert [e["retry"] for e in retries] == [1]
    assert "S99" in retries[0]["reason"]
    assert stream[-1]["type"] == "result"
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_exhausted_retries_end_with_error_and_no_result(client: TestClient) -> None:
    """Two hallucinated answers exceed retries=1: the stream ends with an error only."""
    with lecture_agent.override(model=scripted(HALLUCINATED, HALLUCINATED)):
        stream = events(client, ask())

    assert stream[-1] == {
        "type": "error",
        "detail": messages.OUTPUT_VALIDATION_FAILED,
        "code": "validation",
    }
    assert all(e["type"] != "result" for e in stream)


def test_foreign_script_answer_triggers_validator_retry(client: TestClient) -> None:
    """Arabic, Cyrillic or CJK characters in the answer trigger a validator retry."""
    leaked = {**SUPPORTED, "answer": "תשובה עם הדלפה لا 是 лож"}
    with lecture_agent.override(model=scripted(leaked, SUPPORTED)):
        stream = events(client, ask())

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert len(retries) == 1
    assert "Arabic" in retries[0]["reason"]
    assert stream[-1]["type"] == "result"
    assert stream[-1]["answer"] == SUPPORTED["answer"]


def test_retry_event_is_kept_when_the_retry_call_fails(client: TestClient) -> None:
    """A provider failure on the retry request still reports the retry before the error."""
    calls = 0

    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Return a hallucinated answer, then fail like a provider outage."""
        nonlocal calls
        calls += 1
        if calls > 1:
            raise RuntimeError("provider down")
        async for delta in scripted(HALLUCINATED).stream_function(messages, info):
            yield delta

    with lecture_agent.override(model=FunctionModel(stream_function=stream)):
        stream_events = events(client, ask())

    assert [e["type"] for e in stream_events if e["type"] != "progress"] == [
        "started",
        "validator_retry",
        "error",
    ]
    assert stream_events[-1] == {"type": "error", "detail": messages.RUN_FAILED, "code": "provider"}


def test_schema_rejection_is_a_validator_retry(client: TestClient) -> None:
    """An answer the contract model rejects is reported as a retry with the validation error."""
    with lecture_agent.override(model=scripted({"answer": "חסר"}, SUPPORTED)):
        stream = events(client, ask())

    assert kinds(stream) == ["started", "validator_retry", "result"]
    retry = next(e for e in stream if e["type"] == "validator_retry")
    assert retry["retry"] == 1
    assert retry["reason"].startswith("supported: ")
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_invented_quote_triggers_one_validator_retry(client: TestClient) -> None:
    """A quote the excerpt does not contain is retried once, and the second answer wins."""
    invented = {
        **SUPPORTED,
        "citations": [{"segment_ref": "S1", "quote": "דוקר הוא מכונה וירטואלית"}],
    }
    with lecture_agent.override(model=scripted(invented, SUPPORTED)):
        stream = events(client, ask())

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert len(retries) == 1
    assert "not verbatim" in retries[0]["reason"]
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_ungrounded_citations_are_dropped_on_the_last_attempt(client: TestClient) -> None:
    """After the retry, an unknown ref and an invented quote go and the good citation stays."""
    mixed = {
        **SUPPORTED,
        "citations": [
            {"segment_ref": "S1", "quote": "דוקר הוא מכונה וירטואלית"},
            *HALLUCINATED["citations"],
            *SUPPORTED["citations"],
        ],
    }
    with lecture_agent.override(model=scripted(mixed, mixed)):
        stream = events(client, ask())

    assert kinds(stream) == ["started", "validator_retry", "result"]
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_empty_quote_triggers_one_validator_retry(client: TestClient) -> None:
    """A quote of only marks or spaces cites nothing, so it is retried like an invented one."""
    empty = {**SUPPORTED, "citations": [{"segment_ref": "S1", "quote": " ... "}]}
    with lecture_agent.override(model=scripted(empty, SUPPORTED)):
        stream = events(client, ask())

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert len(retries) == 1
    assert "not verbatim" in retries[0]["reason"]
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_quote_spacing_and_marks_do_not_count_as_invented(client: TestClient) -> None:
    """Extra spaces and quote marks around a faithful quote pass without a retry."""
    spaced = {
        **SUPPORTED,
        "citations": [{"segment_ref": "S1", "quote": '"כל  שירות בקונטיינר נפרד."'}],
    }
    with lecture_agent.override(model=scripted(spaced)):
        stream = events(client, ask())

    assert all(e["type"] != "validator_retry" for e in stream)
    assert stream[-1]["type"] == "result"


def test_long_quotes_and_extra_citations_are_trimmed_not_retried(client: TestClient) -> None:
    """A quote over the limit is cut to a verbatim prefix and only the first citations are kept."""
    long_text = "מילה " * 60 + "סוף"
    segments = [
        {"ref": f"S{i}", "time": "01:00", "speaker": "lecturer", "text": long_text}
        for i in range(1, 5)
    ]
    output = {
        "supported": True,
        "answer": "תשובה.",
        "citations": [{"segment_ref": f"S{i}", "quote": long_text} for i in range(1, 5)],
    }
    with lecture_agent.override(model=scripted(output)):
        stream = events(client, {"question": "מה?", "segments": segments})

    assert all(e["type"] != "validator_retry" for e in stream)
    result = stream[-1]
    assert result["type"] == "result"
    assert [c["segment_ref"] for c in result["citations"]] == ["S1", "S2", "S3"]
    assert all(
        len(c["quote"]) <= 120 and long_text.startswith(c["quote"]) for c in result["citations"]
    )


def test_filtered_or_garbled_response_is_a_provider_error(client: TestClient) -> None:
    """A model fault that is not a spent retry is reported as provider, so the job may retry."""
    with lecture_agent.override(model=failing_model(ContentFilterError("content filtered"))):
        stream_events = events(client, ask())

    assert stream_events[-1] == {
        "type": "error",
        "detail": messages.UNUSABLE_RESPONSE,
        "code": "provider",
    }


def test_offline_default_model_cites_the_first_segment(client: TestClient) -> None:
    """With AI_MODEL=test the built-in demo model passes every validator."""
    result = events(client, ask())[-1]

    assert result["type"] == "result"
    assert result["supported"] is True
    assert result["answer"]
    assert result["general_answer"] is None
    assert result["citations"] == [{"segment_ref": "S1", "quote": SEGMENTS[0]["text"]}]


def test_offline_default_model_can_answer_unsupported(client: TestClient) -> None:
    """The demo marker makes the offline model return a general answer without citations."""
    result = events(client, ask(f"שאלה {OFFLINE_UNSUPPORTED_MARKER}"))[-1]

    assert result["supported"] is False
    assert result["citations"] == []
    assert result["general_answer"]


@pytest.mark.parametrize(
    "body",
    [
        {"question": "", "segments": SEGMENTS},
        {"question": "q", "segments": []},
        {"question": "q", "segments": [SEGMENTS[0], SEGMENTS[0]]},
        {"question": "q", "segments": SEGMENTS, "extra": 1},
        {"question": "q", "segments": [{**SEGMENTS[0], "extra": 1}]},
        {
            "question": "q",
            "segments": [{**SEGMENTS[0], "ref": f"S{i}"} for i in range(MAX_SEGMENTS + 1)],
        },
    ],
    ids=[
        "empty-question",
        "no-segments",
        "duplicate-refs",
        "extra-field",
        "extra-segment-field",
        "too-many",
    ],
)
def test_invalid_request_is_422(client: TestClient, body: dict) -> None:
    """Bad input is rejected before any model run."""
    with lecture_agent.override(model=FunctionModel(lambda *_: pytest.fail("model called"))):
        assert client.post("/answer/lecture", json=body).status_code == 422


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (None, "test"),
        ("", "test"),
        ("test", "test"),
        ("z-ai/glm-5.3-flash", "openrouter:z-ai/glm-5.3-flash"),
        (" openrouter:z-ai/glm-5.3-flash ", "openrouter:z-ai/glm-5.3-flash"),
        ("openai:gpt-5-mini", "openai:gpt-5-mini"),
    ],
)
def test_resolve_model_name_normalizes_openrouter_slugs(raw: str | None, expected: str) -> None:
    """Bare OpenRouter slugs gain the ``openrouter:`` prefix; explicit providers stay untouched."""
    assert resolve_model_name(raw) == expected


def test_prompt_renders_hebrew_speaker_label() -> None:
    """The model reads the Hebrew label of a speaker role, never the role value itself."""
    prompt = lecture_prompt(LectureAnswerRequest(question="מה זה דוקר?", segments=SEGMENTS))
    assert "[S1 | 12:30 | מרצה]" in prompt
    assert "lecturer" not in prompt
