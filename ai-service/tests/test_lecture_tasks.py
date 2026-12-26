"""POST /lecture/tasks: offline cue extraction, verbatim quote grounding, and request checks."""

from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import LectureTasksRequest, LectureTasksStreamEvent
from pydantic import TypeAdapter

from app import lecture_prompts
from app.agents.lecture_tasks import tasks_agent
from app.lecture_prompts import tasks_prompt
from tests.helpers import kinds, retry_reasons, scripted, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TITLE

EVENTS = TypeAdapter(LectureTasksStreamEvent)
TASK_SEGMENT = {
    "segment_index": 20,
    "timestamp": "12:00",
    "speaker": "lecturer",
    "text": "תרגיל בית 3 להגשה עד יום ראשון בערב.",
}
VALID_TASK = {
    "title": "תרגיל בית 3",
    "kind": "hw",
    "due_at": "2026-11-15T23:59:00",
    "weight_pct": None,
    "segment_index": 20,
    "quote": "תרגיל בית 3 להגשה עד יום ראשון בערב",
}


def body(segments: list[dict] | None = None, held_on: str | None = None) -> dict:
    """Build a lecture tasks request body."""
    return {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "held_on": held_on,
        "segments": segments if segments is not None else [*SEGMENTS, TASK_SEGMENT],
    }


def extract_tasks(client: TestClient, request: dict) -> list[dict]:
    """Post a tasks request and return its decoded events."""
    return stream_events(client, "/lecture/tasks", request, EVENTS)


def test_offline_tasks_extract_known_cues(client: TestClient) -> None:
    """Offline mode creates one grounded task for segments carrying a task cue."""
    result = extract_tasks(client, body())[-1]["tasks"]["tasks"]

    assert len(result) == 1
    assert result[0]["kind"] == "hw"
    assert result[0]["segment_index"] == 20
    assert result[0]["quote"] in TASK_SEGMENT["text"]


def test_offline_tasks_empty_without_cues(client: TestClient) -> None:
    """Offline mode returns an empty list when no segment mentions a task cue."""
    result = extract_tasks(client, body(SEGMENTS))[-1]["tasks"]["tasks"]
    assert result == []


def test_invented_task_quote_triggers_retry(client: TestClient) -> None:
    """A task whose quote is not verbatim from its segment is retried once."""
    invented = {**VALID_TASK, "quote": "הגשת פרויקט סיום"}
    with tasks_agent.override(model=scripted({"tasks": [invented]}, {"tasks": [VALID_TASK]})):
        events = extract_tasks(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="20")]
    assert events[-1]["tasks"]["tasks"][0]["title"] == VALID_TASK["title"]


def test_tasks_still_ungrounded_after_the_retry_are_dropped(client: TestClient) -> None:
    """After the one retry an invented quote costs its own task and the grounded one is kept."""
    invented = {**VALID_TASK, "title": "פרויקט", "quote": "הגשת פרויקט סיום"}
    output = {"tasks": [invented, VALID_TASK]}
    with tasks_agent.override(model=scripted(output, output)):
        events = extract_tasks(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert [task["title"] for task in events[-1]["tasks"]["tasks"]] == [VALID_TASK["title"]]


def test_tasks_prompt_includes_held_on_only_when_given() -> None:
    """The lecture date line appears when held_on is set and is omitted otherwise."""
    with_date = tasks_prompt(LectureTasksRequest.model_validate(body(held_on="2026-11-10")))
    without_date = tasks_prompt(LectureTasksRequest.model_validate(body()))

    assert "2026-11-10" in with_date
    assert lecture_prompts.LECTURE_DATE_HEADER not in without_date


def test_tasks_request_rejects_empty_segments(client: TestClient) -> None:
    """A tasks request without segments returns 422."""
    assert client.post("/lecture/tasks", json=body([])).status_code == 422


# The EASS lecture 1 block at 05:51 (seed transcript): it opens with talk, mentions "פרויקט" in
# passing and only later describes the real project.
PROJECT_SENTENCE = (
    "לונג סטורי שורט. אז יהיה לכם פה כאילו שלושה מיקרוסרוויסים, אפילו ארבעה, בקנד, פרונט אנד. "
    "DB ונגיד עוד מיקרוסרוויס בקנדי של AI."
)
PROJECT_BLOCK = {
    "segment_index": 3,
    "timestamp": "05:51",
    "speaker": "lecturer",
    "text": (
        "אולי אפילו ארבע שנים, ארבע שנים, לא כותב קוד, כאילו אין מה לא לדבר עם AI לטעמי, "
        "תשתמשו במה שאתם רוצים, כמה שאתם רוצים. אבל אם אתם עובדים באיזה סטארט-אפ או על איזה "
        "פרויקט, אתם צריכים לדעת עם המשאבים הקיימים. "
        f"{PROJECT_SENTENCE} חשוב להכניס את הדברים האלה."
    ),
}
STUDENT_ASIDE = {
    "segment_index": 4,
    "timestamp": "47:44",
    "speaker": "student",
    "text": "בכללי הוא השתמש גם בפרוםטינג'יקן שם, שם לנו במטלה מאחורי הטקסט.",
}


def test_offline_task_quotes_the_task_sentence_not_the_block_start(client: TestClient) -> None:
    """The offline task quotes the sentences that state the project and is titled after them."""
    result = extract_tasks(client, body([PROJECT_BLOCK, STUDENT_ASIDE]))[-1]["tasks"]["tasks"]

    assert len(result) == 1
    task = result[0]
    assert task["kind"] == "project"
    assert task["segment_index"] == PROJECT_BLOCK["segment_index"]
    assert task["quote"] == PROJECT_SENTENCE.rstrip(".")
    assert task["title"].startswith("יהיה לכם פה כאילו שלושה מיקרוסרוויסים")


def test_task_quote_longer_than_a_citation_is_kept_whole(client: TestClient) -> None:
    """A model task quote past the 120-character citation limit is kept, not clipped."""
    project = {
        **VALID_TASK,
        "title": "פרויקט: שלושה מיקרוסרוויסים",
        "kind": "project",
        "due_at": None,
        "segment_index": PROJECT_BLOCK["segment_index"],
        "quote": PROJECT_SENTENCE,
    }
    with tasks_agent.override(model=scripted({"tasks": [project]})):
        events = extract_tasks(client, body([PROJECT_BLOCK]))

    assert events[-1]["tasks"]["tasks"][0]["quote"] == PROJECT_SENTENCE.rstrip(".")


def test_offline_task_from_an_unnamed_speaker(client: TestClient) -> None:
    """A plain text import names no speaker, and its tasks are still found."""
    unnamed = {**TASK_SEGMENT, "speaker": "unknown"}
    [task] = extract_tasks(client, body([unnamed]))[-1]["tasks"]["tasks"]

    assert task["segment_index"] == TASK_SEGMENT["segment_index"]


def test_offline_task_quote_shows_a_late_cue(client: TestClient) -> None:
    """In a run-on sentence past the quote limit the quote still holds the task's words."""
    run_on = {**TASK_SEGMENT, "text": "ואז אנחנו ממשיכים הלאה " * 20 + "ויש תרגיל בית 3 להגשה"}
    [task] = extract_tasks(client, body([run_on]))[-1]["tasks"]["tasks"]

    assert task["quote"] == "תרגיל בית 3 להגשה"
