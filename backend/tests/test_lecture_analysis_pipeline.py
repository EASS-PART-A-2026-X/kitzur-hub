"""Stage 3.10a: the analyze-lecture pipeline, from a transcript to summary, radar and cards."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.card_quality import OFFLINE_CHOICE_OPTIONS
from kitzur_contracts.enums import QuestionSource
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.ai_lecture import LECTURE_CARDS_PATH, LECTURE_RADAR_PATH, LECTURE_SUMMARY_PATH
from app.job_payloads import AnalyzeLectureInput
from app.models.attempt import Attempt
from app.models.job import JobKind
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question
from app.models.task import Task, TaskOrigin, TaskStatus
from app.pipelines.lecture_analysis.pipeline import analyze_lecture
from app.pipelines.registry import Context
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.errors import LeaseLost
from app.queue.recovery import sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import complete
from tests.conftest import FakeClock
from tests.fake_ai import fake
from tests.lecture_analysis_helpers import (
    CARDS,
    HITS,
    LECTURER,
    QUIET,
    SECTIONS,
    TRANSCRIPT,
    LectureAI,
    add_transcript,
    analyze,
    cards,
    choice_card,
    happy_ai,
    hit,
    radar,
    section,
    summary,
    task_draft,
    tasks,
)
from tests.queue_helpers import job_events
from tests.test_search import engine_of

LEASE_SECONDS = 60
TIMEOUT_SECONDS = 600
# Two 1900-character segments fill most of one summary chunk's 18,000-character budget.
LONG_TEXT_CHARS = 1900
LONG_SEGMENTS = 20


def _summary_row(engine: Engine, lecture_id: int) -> LectureSummary | None:
    """Return the lecture's saved summary."""
    with Session(engine) as session:
        query = select(LectureSummary).where(LectureSummary.lecture_id == lecture_id)
        return session.exec(query).first()


def _hits(engine: Engine) -> list[RadarHit]:
    """Return every saved radar hit by segment."""
    with Session(engine) as session:
        return list(session.exec(select(RadarHit).order_by(col(RadarHit.segment_index))))


def _questions(engine: Engine) -> list[Question]:
    """Return every question by id."""
    with Session(engine) as session:
        return list(session.exec(select(Question).order_by(col(Question.id))))


def test_full_analysis_saves_grounded_rows_with_exact_events(
    client: TestClient, course_id: int
) -> None:
    """Radar, summary and cards run in order and save atomically with their counts."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    ai = happy_ai()

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    counts = {
        "lecture_id": lecture_id,
        "sections": 2,
        "radar_hits": 2,
        "cards_saved": 2,
        "tasks_saved": 0,
    }
    assert job["result"] == counts
    assert [(kind, data) for _, kind, data in job_events(engine, job["id"])] == [
        ("queued", {"position": 1}),
        ("attempt_started", {"attempt": 1}),
        ("radar_scanned", {"segments": 5, "candidates": 1}),
        ("ai_request_sent", {"model": "test", "mode": "lecture_radar"}),
        ("radar_classified", {"candidates": 1, "hits": 2}),
        ("summary_plan_built", {"total_chunks": 1, "segments": 5}),
        ("ai_request_sent", {"model": "test", "mode": "lecture_summary"}),
        ("chunk_summarized", {"index": 1, "total": 1}),
        ("ai_request_sent", {"model": "test", "mode": "lecture_cards"}),
        ("tasks_extracted", {"candidates": 0, "tasks": 0}),
        ("lecture_analyzed", counts),
    ]
    [request] = ai.bodies(LECTURE_RADAR_PATH)
    [window] = request["candidates"]
    assert window["matched_indices"] == [1, 2, 3]
    assert [s["speaker"] for s in window["segments"]][:2] == ["lecturer", "student"]
    [cards_request] = ai.bodies(LECTURE_CARDS_PATH)
    assert [h["segment_index"] for h in cards_request["radar_hits"]] == [2, 1]
    assert [s["segment_index"] for s in cards_request["segments"]] == [0, 1, 2, 3, 4]

    saved = _summary_row(engine, lecture_id)
    assert saved is not None and saved.overview == "סקירה"
    assert [(s.segment_index, s.start_sec) for s in saved.sections] == [(0, 0.0), (3, 180.0)]
    assert [(h.segment_index, h.start_sec, h.signal_kind) for h in _hits(engine)] == [
        (1, 60.0, "student_qa"),
        (2, 120.0, "explicit_exam"),
    ]
    first_card, second_card = _questions(engine)
    assert {first_card.source, second_card.source} == {QuestionSource.LECTURE_PIPELINE}
    assert (first_card.lecture_id, first_card.points, second_card.points) == (lecture_id, 1, 1)
    grounding = first_card.parts[0].grounding
    assert grounding is not None
    assert (grounding.lecture_id, grounding.segment_index, grounding.timestamp) == (
        lecture_id,
        3,
        "03:00",
    )
    assert grounding.quote == first_card.source_quote == "זמן הריצה הוא O(nW)"


def test_a_lecture_without_cues_skips_the_radar_call(client: TestClient, course_id: int) -> None:
    """Zero regex candidates means no classifier call and an empty radar."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, QUIET)
    ai = LectureAI(
        [],
        [summary([section(0, "תכנות דינמי")])],
        [cards([choice_card(0, "דינמי", prompt="מהו תכנות דינמי?")])],
    )

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    types = [(kind, data) for _, kind, data in job_events(engine, job["id"])]
    assert types[2:4] == [
        ("radar_scanned", {"segments": 2, "candidates": 0}),
        ("radar_classified", {"candidates": 0, "hits": 0}),
    ]
    assert ai.bodies(LECTURE_RADAR_PATH) == []
    assert job["result"]["radar_hits"] == 0 and _hits(engine) == []


def test_ungrounded_items_are_dropped(client: TestClient, course_id: int) -> None:
    """Invented quotes, unknown segments and segments the classifier never saw are dropped."""
    engine = engine_of(client)
    rows = [*TRANSCRIPT, *QUIET * 3]
    lecture_id = add_transcript(engine, course_id, rows)
    bad_hits = [
        *HITS,
        hit(3, "המרצה לא אמר את זה"),
        hit(99, "שאלה קלאסית במבחן"),
        hit(10, "להתראות בשבוע הבא"),
    ]
    bad_sections = [*SECTIONS, section(4, "משפט שלא נאמר"), section(50, "בשבוע")]
    bad_cards = [*CARDS, choice_card(3, "ציטוט מומצא"), choice_card(70, "נוסחת הנסיגה")]
    ai = LectureAI([radar(bad_hits)], [summary(bad_sections)], [cards(bad_cards)])

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    assert job["result"] == {
        "lecture_id": lecture_id,
        "sections": 2,
        "radar_hits": 2,
        "cards_saved": 2,
        "tasks_saved": 0,
    }
    assert [h.segment_index for h in _hits(engine)] == [1, 2]
    assert len(_questions(engine)) == len(CARDS)


def test_small_talk_and_placeholder_cards_are_dropped(client: TestClient, course_id: int) -> None:
    """A card on the goodbye or with template options never reaches Practice."""
    engine = engine_of(client)
    placeholder = choice_card(3, "זמן הריצה הוא O(nW)")
    placeholder["part"]["options"] = list(OFFLINE_CHOICE_OPTIONS)
    small_talk = choice_card(4, "להתראות בשבוע הבא", prompt="מה נאמר בסוף השיעור?")
    ai = LectureAI([radar(HITS)], [summary(SECTIONS)], [cards([*CARDS, placeholder, small_talk])])

    job = analyze(client, add_transcript(engine, course_id, TRANSCRIPT), ai)

    assert job["status"] == "done", job["error"]
    assert len(_questions(engine)) == len(CARDS)


@pytest.mark.parametrize(
    ("ai", "error"),
    [
        (
            LectureAI([radar(HITS)], [summary([section(0, "לא נאמר")])], []),
            "No summary section quotes its transcript segment word for word",
        ),
        (
            LectureAI([radar(HITS)], [summary(SECTIONS)], [cards([choice_card(0, "לא נאמר")])]),
            "No practice card is valid and quotes its transcript segment word for word",
        ),
    ],
    ids=["summary", "cards"],
)
def test_nothing_grounded_fails_and_saves_nothing(
    client: TestClient, course_id: int, ai: LectureAI, error: str
) -> None:
    """A summary or card set without one grounded item fails the job with nothing written."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)

    job = analyze(client, lecture_id, ai)

    assert (job["status"], job["error"]) == ("failed", error)
    assert job_events(engine, job["id"])[-1][1:] == ("failed", {"reason": "ai_bad_output"})
    assert _summary_row(engine, lecture_id) is None
    assert _hits(engine) == [] and _questions(engine) == []


def test_a_long_lecture_is_summarized_in_chunks_then_merged(
    client: TestClient, course_id: int
) -> None:
    """Chunks stay within the text budget, each is reported, and a last call merges them."""
    engine = engine_of(client)
    rows = [
        (TRANSCRIPT[0][0], f"קטע {i:02d} על תכנות דינמי " + "א" * LONG_TEXT_CHARS)
        for i in range(LONG_SEGMENTS)
    ]
    lecture_id = add_transcript(engine, course_id, rows)
    chunk_one, chunk_two = summary([section(0, "קטע 00")]), summary([section(12, "קטע 12")])
    chunk_three = summary([section(19, "לא נאמר")])
    merged = summary([section(0, "קטע 00"), section(12, "קטע 12"), section(19, "קטע 19")])
    ai = LectureAI(
        [],
        [chunk_one, chunk_two, chunk_three, merged],
        [cards([choice_card(12, "קטע 12", prompt="מהו תכנות דינמי?")])],
    )

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    chunked = [
        data for _, kind, data in job_events(engine, job["id"]) if kind == "chunk_summarized"
    ]
    assert chunked == [{"index": i, "total": 3} for i in (1, 2, 3)]
    *chunks, merge = ai.bodies(LECTURE_SUMMARY_PATH)
    assert [len(body["segments"]) for body in chunks] == [9, 9, 2]
    assert [body["chunk_summaries"] for body in chunks] == [[], [], []]
    assert merge["segments"] == []
    assert [len(item["sections"]) for item in merge["chunk_summaries"]] == [1, 1]
    saved = _summary_row(engine, lecture_id)
    assert saved is not None and [s.segment_index for s in saved.sections] == [0, 12, 19]


def test_rerun_keeps_manual_mock_exam_and_attempted_cards(
    client: TestClient, course_id: int
) -> None:
    """A re-run replaces the summary, hits and unattempted pipeline cards, and nothing else."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    assert analyze(client, lecture_id, happy_ai())["status"] == "done"
    manual = client.post(
        f"/courses/{course_id}/questions",
        json={"prompt": "ידני", "lecture_id": lecture_id, "parts": [CARDS[0]["part"]]},
    ).json()
    first_cards = [q.id for q in _questions(engine) if q.source == QuestionSource.LECTURE_PIPELINE]
    with Session(engine) as session:
        exam_copy = Question.model_validate(
            {
                "prompt": "ממבחן",
                "lecture_id": lecture_id,
                "course_id": course_id,
                "points": 1,
                "stimuli": [],
                "parts": [CARDS[0]["part"]],
                "source": QuestionSource.MOCK_EXAM,
            }
        )
        session.add(exam_copy)
        session.add(
            Attempt(
                question_id=first_cards[0],
                correct=True,
                earned_points=1,
                max_points=1,
                answers=[],
                part_results=[],
                answered_at=datetime.now(UTC),
            )
        )
        session.commit()
    new_hits = [hit(3, "שימו לב שזה פסאודו פולינומי", kind="emphasis")]
    rerun = LectureAI([radar(new_hits)], [summary(SECTIONS, "חדש")], [cards(CARDS[:1])])

    job = analyze(client, lecture_id, rerun)

    assert job["status"] == "done", job["error"]
    saved = _summary_row(engine, lecture_id)
    assert saved is not None and saved.overview == "חדש"
    assert [h.segment_index for h in _hits(engine)] == [3]
    by_id = {q.id: q.source for q in _questions(engine)}
    assert first_cards[0] in by_id and first_cards[1] not in by_id
    assert by_id[manual["id"]] == QuestionSource.MANUAL
    assert QuestionSource.MOCK_EXAM in by_id.values()
    assert list(by_id.values()).count(QuestionSource.LECTURE_PIPELINE) == 2


def test_lost_lease_saves_nothing(client: TestClient, course_id: int) -> None:
    """A worker whose lease expired before completing writes no summary, hit or card."""
    engine, clock = engine_of(client), FakeClock()
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    settings = QueueSettings(lease_seconds=LEASE_SECONDS)
    request = JobRequest(
        JobKind.ANALYZE_LECTURE, AnalyzeLectureInput(lecture_id=lecture_id), course_id
    )
    enqueue(engine, request, settings, clock)
    stale = claim(engine, "w1", settings, clock)
    assert stale is not None
    ai = happy_ai()
    ctx = Context(engine, stale, lambda: fake(ai), settings, clock, TIMEOUT_SECONDS)
    done = analyze_lecture(ctx)
    clock.advance(LEASE_SECONDS + 1)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1

    with pytest.raises(LeaseLost):
        complete(engine, stale, done, clock)

    assert _summary_row(engine, lecture_id) is None
    assert _hits(engine) == [] and _questions(engine) == []


def test_ai_down_schedules_a_retry(client: TestClient, course_id: int) -> None:
    """An AI outage is retryable and leaves nothing saved."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    ai = LectureAI([b'{"type": "error", "detail": "down"}\n'], [], [])

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "queued"
    assert job_events(engine, job["id"])[-1][1] == "retry_scheduled"
    assert _hits(engine) == [] and _summary_row(engine, lecture_id) is None


def test_extracted_tasks_save_with_grounding_and_preserve_progress_on_rerun(
    client: TestClient, course_id: int
) -> None:
    """Grounded lecture tasks auto-add to course tasks and keep doing/done items on re-run."""
    engine = engine_of(client)
    rows = [*TRANSCRIPT, (LECTURER, "תרגיל בית 3 להגשה עד יום ראשון בערב.")]
    lecture_id = add_transcript(engine, course_id, rows)
    extracted = [
        task_draft(5, "תרגיל בית 3 להגשה עד יום ראשון בערב", title="תרגיל בית 3"),
        task_draft(5, "ציטוט מומצא שלא נאמר", title="משימה מומצאת"),
    ]
    ai = LectureAI([radar(HITS)], [summary(SECTIONS)], [cards(CARDS)], [tasks(extracted)])

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    assert job["result"]["tasks_saved"] == 1
    course_tasks = client.get(f"/courses/{course_id}/tasks").json()
    assert len(course_tasks) == 1
    saved = course_tasks[0]
    assert (saved["origin"], saved["lecture_id"], saved["segment_index"]) == (
        TaskOrigin.LECTURE,
        lecture_id,
        5,
    )
    assert saved["quote"] == "תרגיל בית 3 להגשה עד יום ראשון בערב"
    assert client.get(f"/lectures/{lecture_id}/analysis").json()["tasks"] == [saved]

    # Mark task as doing; re-run must keep it and skip inserting a duplicate with the same title.
    assert (
        client.patch(f"/tasks/{saved['id']}", json={"status": TaskStatus.DOING}).status_code == 200
    )
    rerun = LectureAI(
        [radar(HITS)],
        [summary(SECTIONS)],
        [cards(CARDS)],
        [tasks([task_draft(5, "תרגיל בית 3 להגשה עד יום ראשון בערב", title="תרגיל בית 3")])],
    )
    job2 = analyze(client, lecture_id, rerun)
    assert job2["status"] == "done" and job2["result"]["tasks_saved"] == 0
    with Session(engine) as session:
        all_tasks = list(session.exec(select(Task).where(Task.course_id == course_id)))
    assert [(t.id, t.status) for t in all_tasks] == [(saved["id"], TaskStatus.DOING)]
