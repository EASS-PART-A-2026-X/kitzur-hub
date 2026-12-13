"""Ask the lecture: pipelines, the citation guard in a run, and checks on a stored lecture."""

import json
from dataclasses import replace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.ai_stream import Citation as LectureCitation
from kitzur_contracts.ai_stream import LectureResult

from app.job_payloads import AskLectureJobPublic
from app.main import create_app
from app.pipelines.citations import validate_lecture_result
from tests.ask_helpers import ANSWER, EXCERPT, QUESTION, SUPPORTED, FakeAI, ask
from tests.conftest import COURSE, FakeClock
from tests.fake_ai import FAILED_RUN, ndjson, refused, use_ai
from tests.job_helpers import events
from tests.test_citations import SEGMENT
from tests.test_search import add_lecture, engine_of


@pytest.fixture
def lecture_id(client: TestClient, course_id: int) -> int:
    """Store a lecture whose first segment is about Docker and the second about Git."""
    return add_lecture(
        engine_of(client), course_id, [EXCERPT, "גיט שומר היסטוריה"], title="שיעור 1"
    )


def test_job_public_types_result_by_kind(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """A finished ask job reads back as the ask-lecture job shape, typed result included."""
    job = AskLectureJobPublic.model_validate(ask(client, course_id, FakeAI(SUPPORTED)))

    assert job.result is not None and job.result.supported is True
    assert job.input.question == QUESTION


def test_supported_answer_resolves_citations(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """A grounded answer records every real step and saves citations with transcript metadata."""
    ai = FakeAI(SUPPORTED)
    job = ask(client, course_id, ai)

    assert events(client, job["id"]) == [
        (1, "queued", {"position": 1}),
        (2, "attempt_started", {"attempt": 1}),
        (3, "segments_retrieved", {"segments": 1, "lectures": 1}),
        (4, "ai_request_sent", {"model": "test", "mode": "lecture"}),
        (5, "chars_received", {"chars": 120}),
        (
            6,
            "answer_saved",
            {"supported": True, "citations": 1, "chars": len(ANSWER), "quotes_dropped": 0},
        ),
    ]
    assert ai.calls == [
        (
            "/answer/lecture",
            {
                "question": QUESTION,
                "segments": [
                    {"ref": "S1", "time": "00:00", "speaker": "lecturer", "text": EXCERPT}
                ],
            },
        )
    ]
    assert job["status"] == "done"
    assert job["kind"] == "ask_lecture"
    assert job["course_id"] == course_id
    assert job["result"] == {
        "supported": True,
        "answer": ANSWER,
        "citations": [
            {
                "lecture_id": lecture_id,
                "lecture_title": "שיעור 1",
                "seg_index": 0,
                "start_sec": 0.0,
                "end_sec": 50.0,
                "speaker": "lecturer",
                "quote": "Docker מריץ קונטיינרים",
            }
        ],
        "general_answer": None,
    }


def test_validator_retry_is_stored_as_an_event(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """The AI service's validator retry becomes a job event between progress and the result."""
    stream = ndjson(
        {"type": "started", "model": "test"},
        {"type": "validator_retry", "retry": 1, "reason": "unknown segment S9"},
        {"type": "progress", "chars": 80},
        *(json.loads(line) for line in SUPPORTED.decode().splitlines()[2:]),
    )
    job = ask(client, course_id, FakeAI(stream))

    assert [e[1:] for e in events(client, job["id"])][3:6] == [
        ("ai_request_sent", {"model": "test", "mode": "lecture"}),
        ("validator_retry", {"retry": 1, "reason": "unknown segment S9"}),
        ("chars_received", {"chars": 80}),
    ]
    assert job["status"] == "done"


def test_hallucinated_citation_fails_the_job(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """Guard: a citation to a segment that was never sent fails the job and saves nothing."""
    stream = SUPPORTED.replace(b'"S1"', b'"S99"')
    job = ask(client, course_id, FakeAI(stream))

    assert events(client, job["id"])[-1][1:] == ("failed", {"reason": "invalid_citation"})
    assert job["status"] == "failed"
    assert job["attempt"] == 1
    assert job["result"] is None
    assert job["error"] == "Citation references unknown segment 'S99'"


def test_validation_exhaustion_is_not_retried(db_url: str) -> None:
    """An AI-side validation failure is bad output: one attempt, never requeued."""
    clock = FakeClock()
    stream = ndjson(
        {"type": "started", "model": "test"},
        {"type": "error", "detail": "model output validation failed", "code": "validation"},
    )
    with TestClient(
        create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    ) as client:
        course_id = client.post("/courses", json=COURSE).json()["id"]
        add_lecture(engine_of(client), course_id, [EXCERPT])
        ai = FakeAI(stream)
        job = ask(client, course_id, ai)

        clock.advance(60)
        assert isinstance(client.app, FastAPI)
        assert client.app.state.services.workers.run_once("test-w1") is False
        assert ai.paths == ["/answer/lecture"]
        assert job["status"] == "failed"
        assert job["attempt"] == 1
        assert events(client, job["id"])[-1][1:] == ("failed", {"reason": "ai_bad_output"})


def test_answer_whose_only_quote_is_invented_is_rejected(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """Guard: an invented quote is never saved as the lecturer's words, nor dressed up as one."""
    stream = SUPPORTED.replace(
        " Docker מריץ קונטיינרים ".encode(), "המרצה אמר שדוקר הוא מכונה וירטואלית".encode()
    )
    job = ask(client, course_id, FakeAI(stream))

    assert job["status"] == "failed"
    assert job["result"] is None
    assert "No citation quote" in job["error"]


def test_invented_quote_is_dropped_and_counted() -> None:
    """A citation with an invented quote is dropped; the grounded one is kept."""
    other = replace(SEGMENT, seg_index=4, excerpt="גיט שומר היסטוריה")
    raw = LectureResult(
        type="result",
        supported=True,
        answer="תשובה",
        citations=[
            LectureCitation(segment_ref="S1", quote="משהו שלא נאמר"),
            LectureCitation(segment_ref="S2", quote="שומר היסטוריה"),
        ],
    )

    result, dropped = validate_lecture_result(raw, {"S1": SEGMENT, "S2": other})

    assert dropped == 1
    assert [c.seg_index for c in result.citations] == [4]
    assert result.citations[0].quote == "שומר היסטוריה"


def test_empty_general_answer_fails_the_job(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """The 0-hit fallback never saves "not in the lectures" without a general answer."""
    empty = ndjson({"type": "started", "model": "test"}, {"type": "result", "answer": "  "})
    ai = FakeAI(general=empty)
    use_ai(client, ai)
    response = client.post(f"/courses/{course_id}/ask", json={"question": "מה זה קוונטים?"})
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    job = client.get(f"/jobs/{response.json()['id']}").json()

    assert job["status"] == "failed"
    assert "no text" in job["error"]


def test_no_hits_skips_the_grounded_call(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """With nothing retrieved, only the cheap general endpoint is called."""
    ai = FakeAI()
    use_ai(client, ai)
    response = client.post(f"/courses/{course_id}/ask", json={"question": "מה זה קוונטים?"})
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    job = client.get(f"/jobs/{response.json()['id']}").json()

    assert ai.paths == ["/answer/general"]
    assert [e[1:] for e in events(client, job["id"])][2:4] == [
        ("segments_retrieved", {"segments": 0, "lectures": 0}),
        ("ai_request_sent", {"model": "test", "mode": "general"}),
    ]
    assert job["result"] == {
        "supported": False,
        "answer": None,
        "citations": [],
        "general_answer": "תשובה כללית",
    }
    assert events(client, job["id"])[-1][1:] == (
        "answer_saved",
        {"supported": False, "citations": 0, "chars": len("תשובה כללית")},
    )


def test_unsupported_answer_drops_citations(
    client: TestClient, course_id: int, lecture_id: int
) -> None:
    """One lecture call; citations the model attached to an unsupported answer are removed."""
    stream = ndjson(
        {"type": "started", "model": "test"},
        {
            "type": "result",
            "supported": False,
            "answer": "לא אמור להישמר",
            "citations": [{"segment_ref": "S1", "quote": "x"}],
            "general_answer": " תשובה מחוץ להרצאות ",
        },
    )
    ai = FakeAI(stream)
    job = ask(client, course_id, ai)

    assert ai.paths == ["/answer/lecture"]
    assert job["result"] == {
        "supported": False,
        "answer": None,
        "citations": [],
        "general_answer": "תשובה מחוץ להרצאות",
    }


def test_route_validation(client: TestClient, course_id: int, lecture_id: int) -> None:
    """Unknown course, a lecture of another course, bad bodies and a down AI create no job."""
    use_ai(client, FakeAI())
    other = client.post("/courses", json={**COURSE, "code": "OTHER"}).json()["id"]
    body = {"question": QUESTION}

    assert client.post("/courses/999/ask", json=body).status_code == 404
    assert (
        client.post(f"/courses/{other}/ask", json={**body, "lecture_id": lecture_id}).status_code
        == 404
    )
    assert client.post(f"/courses/{course_id}/ask", json={"question": ""}).status_code == 422
    assert client.post(f"/courses/{course_id}/ask", json={**body, "x": 1}).status_code == 422

    use_ai(client, refused)
    response = client.post(f"/courses/{course_id}/ask", json=body)
    assert response.status_code == 503
    assert response.json() == {"detail": "AI service unavailable"}
    assert client.get("/jobs").json() == []


def test_transient_outage_retries_and_succeeds(db_url: str) -> None:
    """An AI outage on attempt 1 is retried, and attempt 2 saves the answer."""
    clock = FakeClock()
    with TestClient(
        create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    ) as client:
        course_id = client.post("/courses", json=COURSE).json()["id"]
        add_lecture(engine_of(client), course_id, [EXCERPT])
        use_ai(client, FakeAI(FAILED_RUN, SUPPORTED))
        job_id = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION}).json()["id"]

        assert isinstance(client.app, FastAPI)
        assert client.app.state.services.workers.run_once("test-w1") is True
        clock.advance(2)
        assert client.app.state.services.workers.run_once("test-w1") is True

        job = client.get(f"/jobs/{job_id}").json()
        assert job["status"] == "done"
        assert job["attempt"] == 2
        assert (
            "retry_scheduled",
            {"attempt": 1, "delay_seconds": 2, "reason": "ai_unavailable"},
        ) in [e[1:] for e in events(client, job_id)]
