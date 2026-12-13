"""Ask the lecture: route checks, grounded and fallback pipelines, and the citation guard."""

import json
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.ai_stream import Citation as LectureCitation
from kitzur_contracts.ai_stream import LectureResult
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.quotes import grounded_quote

from app.job_payloads import AskLectureJobPublic
from app.main import create_app
from app.pipelines.citations import validate_lecture_result
from app.pipelines.registry import JobError
from app.queue.settings import QueueSettings
from app.search.retrieve import RetrievedSegment
from tests.conftest import COURSE, FakeClock
from tests.fake_ai import FAILED_RUN, GOOD, ndjson, refused, use_ai
from tests.test_jobs import events
from tests.test_search import add_lecture, engine_of

QUESTION = "מה זה Docker?"
EXCERPT = "Docker מריץ קונטיינרים מבודדים"
ANSWER = "Docker מריץ כל שירות בקונטיינר משלו."
SUPPORTED = ndjson(
    {"type": "started", "model": "test"},
    {"type": "progress", "chars": 120},
    {
        "type": "result",
        "supported": True,
        "answer": ANSWER,
        "citations": [{"segment_ref": "S1", "quote": " Docker מריץ קונטיינרים "}],
        "general_answer": None,
    },
)


class FakeAI:
    """Fake AI service that streams a canned body per endpoint and records calls."""

    def __init__(self, *lecture: bytes, general: bytes = GOOD) -> None:
        """Set the bodies of consecutive ``/answer/lecture`` calls and of ``/answer/general``.

        Args:
            *lecture: One NDJSON body per lecture call, in order.
            general: NDJSON body for every general call.
        """
        self.lecture = list(lecture)
        self.general = general
        self.calls: list[tuple[str, dict]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Route by path like the real service."""
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        self.calls.append((request.url.path, json.loads(request.content)))
        if request.url.path == "/answer/general":
            return httpx.Response(200, content=self.general)
        return httpx.Response(200, content=self.lecture.pop(0))

    @property
    def paths(self) -> list[str]:
        """Endpoints called so far, in order."""
        return [path for path, _ in self.calls]


@pytest.fixture
def lecture_id(client: TestClient, course_id: int) -> int:
    """Store a lecture whose first segment is about Docker and the second about Git."""
    return add_lecture(
        engine_of(client), course_id, [EXCERPT, "גיט שומר היסטוריה"], title="שיעור 1"
    )


def ask(client: TestClient, course_id: int, ai: FakeAI, **body: object) -> dict:
    """Post a question and run one worker cycle.

    Args:
        client: App test client (started with ``start_workers=False``).
        course_id: Course to ask in.
        ai: Fake AI service.
        **body: Extra request fields.

    Returns:
        The job after the worker cycle.
    """
    use_ai(client, ai)
    response = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION, **body})
    assert response.status_code == 202, response.text
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    return client.get(f"/jobs/{response.json()['id']}").json()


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


def test_second_question_while_one_is_active_is_409(client: TestClient, course_id: int) -> None:
    """One paid answer at a time per course, even from a second tab; other courses are free."""
    use_ai(client, FakeAI())
    other = client.post("/courses", json={**COURSE, "code": "OTHER"}).json()["id"]

    assert client.post(f"/courses/{course_id}/ask", json={"question": QUESTION}).status_code == 202
    second = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION})
    assert second.status_code == 409
    assert client.post(f"/courses/{other}/ask", json={"question": QUESTION}).status_code == 202


def test_lecture_id_must_be_positive(client: TestClient, course_id: int) -> None:
    """The optional lecture scope is bounded like every request field."""
    use_ai(client, FakeAI())
    response = client.post(
        f"/courses/{course_id}/ask", json={"question": QUESTION, "lecture_id": 0}
    )
    assert response.status_code == 422


def test_faithful_quote_survives_spacing_and_ellipses() -> None:
    """A real quote with extra spaces and ellipses is kept, normalized."""
    assert grounded_quote(" ...מריץ   קונטיינרים... ", EXCERPT) == "מריץ קונטיינרים"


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


def test_full_queue_is_429(db_url: str) -> None:
    """A full queue rejects the question with Retry-After instead of queueing it."""
    app = create_app(
        db_url, seed_demo=False, start_workers=False, queue_settings=QueueSettings(queue_max=1)
    )
    with TestClient(app) as client:
        use_ai(client, FakeAI())
        course_id = client.post("/courses", json=COURSE).json()["id"]
        url = f"/courses/{course_id}/ask"

        assert client.post(url, json={"question": QUESTION}).status_code == 202
        response = client.post(url, json={"question": QUESTION})

        assert response.status_code == 429
        assert response.headers["Retry-After"] == "5"


def test_jobs_filter_by_kind(client: TestClient, course_id: int) -> None:
    """The Ask tab lists only this course's ask jobs."""
    use_ai(client, FakeAI())
    asked = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION}).json()["id"]
    client.post("/jobs/general-answer", json={"question": QUESTION})

    listed = client.get("/jobs", params={"course_id": course_id, "kind": "ask_lecture"}).json()

    assert [job["id"] for job in listed] == [asked]
    assert len(client.get("/jobs").json()) == 2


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


SEGMENT = RetrievedSegment(
    lecture_id=1,
    lecture_title="שיעור",
    seg_index=3,
    start_sec=180.0,
    end_sec=230.0,
    speaker=SpeakerRole.LECTURER,
    excerpt="..." + "א" * 200 + "...",
)


def test_validator_dedupes_and_trims_quotes() -> None:
    """Two refs to the same segment become one citation; a quote at the contract limit is kept."""
    raw = LectureResult(
        type="result",
        supported=True,
        answer="תשובה",
        citations=[
            LectureCitation(segment_ref="S1", quote="א" * QUOTE_MAX),
            LectureCitation(segment_ref="S2", quote="ב"),
        ],
    )

    result, _ = validate_lecture_result(raw, {"S1": SEGMENT, "S2": SEGMENT})

    assert len(result.citations) == 1
    assert result.citations[0].quote == "א" * QUOTE_MAX


@pytest.mark.parametrize(
    "raw",
    [
        LectureResult(type="result", supported=True, answer="תשובה", citations=[]),
        LectureResult(
            type="result",
            supported=True,
            answer=" ",
            citations=[LectureCitation(segment_ref="S1", quote="q")],
        ),
        LectureResult(type="result", supported=False, general_answer=" "),
    ],
)
def test_validator_rejects_malformed_results(raw: LectureResult) -> None:
    """A supported answer needs text and citations; an unsupported one needs a fallback."""
    with pytest.raises(JobError) as caught:
        validate_lecture_result(raw, {"S1": SEGMENT})
    assert caught.value.reason == "ai_bad_output"
    assert caught.value.retryable is False
