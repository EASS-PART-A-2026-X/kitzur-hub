"""Lecture read, update and delete tests.

Lectures are created through the import endpoint (stage 1.4); here they are
inserted directly so these tests only cover the CRUD routes.
"""

from datetime import UTC, datetime

from fastapi.testclient import TestClient
from kitzur_contracts.enums import QuestionSource, RadarSignalKind, SpeakerRole
from sqlalchemy import event
from sqlmodel import Session

from app.models.lecture import Lecture, Segment, SourceFormat
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question
from app.models.task import Task, TaskOrigin

SEGMENTS = [
    Segment(start_sec=0, end_sec=30, speaker=SpeakerRole.LECTURER, text="שלום לכולם"),
    Segment(start_sec=31, end_sec=40, speaker=SpeakerRole.STUDENT, text="שאלה"),
]


def insert_lecture(client: TestClient, course_id: int, title: str = "שיעור 1") -> int:
    """Insert a lecture row straight into the test database.

    Args:
        client: Test client whose app owns the engine.
        course_id: Parent course.
        title: Lecture title.

    Returns:
        The new lecture id.
    """
    lecture = Lecture(
        course_id=course_id,
        title=title,
        source_format=SourceFormat.TEXT,
        segments=SEGMENTS,
        duration_sec=40,
        sha256=title.encode().hex().ljust(64, "0")[:64],
        created_at=datetime.now(UTC),
    )
    with Session(client.app.state.services.engine) as session:
        session.add(lecture)
        session.commit()
        return lecture.id


def test_list_returns_metadata_without_transcript(client: TestClient, course_id: int) -> None:
    """The list view carries segment_count but not the segments."""
    insert_lecture(client, course_id)
    [item] = client.get(f"/courses/{course_id}/lectures").json()
    assert item["segment_count"] == 2
    assert "segments" not in item


def test_api_returns_english_speaker(client: TestClient, course_id: int) -> None:
    """The single-item view includes validated segments with the stored English role."""
    lecture_id = insert_lecture(client, course_id)
    body = client.get(f"/lectures/{lecture_id}").json()
    assert body["segments"][0]["speaker"] == "lecturer"


def test_patch_title_and_date_only(client: TestClient, course_id: int) -> None:
    """Title and date are editable, the transcript is not."""
    lecture_id = insert_lecture(client, course_id)
    url = f"/lectures/{lecture_id}"
    body = client.patch(url, json={"title": "מבוא", "held_on": "2026-10-19"}).json()
    assert (body["title"], body["held_on"]) == ("מבוא", "2026-10-19")
    assert client.patch(url, json={"segments": []}).status_code == 422


def test_missing_lecture_and_course_are_404(client: TestClient) -> None:
    """Unknown lecture ids and unknown parent courses are 404."""
    assert client.get("/lectures/999").status_code == 404
    assert client.get("/courses/999/lectures").status_code == 404


def test_delete(client: TestClient, course_id: int) -> None:
    """Deleting a lecture removes it from the course list."""
    lecture_id = insert_lecture(client, course_id)
    assert client.delete(f"/lectures/{lecture_id}").status_code == 204
    assert client.get(f"/courses/{course_id}/lectures").json() == []


def test_list_reports_analyzed_flag_in_batch(client: TestClient, course_id: int) -> None:
    """Summary, radar hit, or lecture-linked task mark a lecture analyzed; cards alone do not."""
    plain_id = insert_lecture(client, course_id, "הרצאה ריקה")
    cards_id = insert_lecture(client, course_id, "הרצאה עם כרטיסיות בלבד")
    summary_id = insert_lecture(client, course_id, "הרצאה עם סיכום")
    radar_id = insert_lecture(client, course_id, "הרצאה עם רמז מבחן")
    task_id = insert_lecture(client, course_id, "הרצאה עם משימה")

    engine = client.app.state.services.engine
    with Session(engine) as session:
        session.add(
            Question(
                course_id=course_id,
                lecture_id=cards_id,
                prompt="שאלה",
                points=1.0,
                stimuli=[],
                parts=[],
                source=QuestionSource.LECTURE_PIPELINE,
            )
        )
        session.add(
            LectureSummary(
                lecture_id=summary_id,
                overview="סקירה קצרה",
                sections=[],
                updated_at=datetime.now(UTC),
            )
        )
        session.add(
            RadarHit(
                course_id=course_id,
                lecture_id=radar_id,
                segment_index=0,
                start_sec=0.0,
                quote="זה במבחן",
                topic="נושא",
                reason="דגש מרצה",
                signal_kind=RadarSignalKind.EXPLICIT_EXAM,
                created_at=datetime.now(UTC),
            )
        )
        session.add(
            Task(
                course_id=course_id,
                lecture_id=task_id,
                title="תרגיל בית",
                origin=TaskOrigin.LECTURE,
            )
        )
        session.commit()

    queries: list[str] = []

    def count_query(*_args: object) -> None:
        queries.append("sql")

    event.listen(engine, "before_cursor_execute", count_query)
    try:
        response = client.get(f"/courses/{course_id}/lectures")
    finally:
        event.remove(engine, "before_cursor_execute", count_query)

    assert response.status_code == 200
    by_id = {item["id"]: item["analyzed"] for item in response.json()}
    assert by_id == {
        plain_id: False,
        cards_id: False,
        summary_id: True,
        radar_id: True,
        task_id: True,
    }
    # Course lookup + lecture list + one batch analysis query (not one per lecture).
    assert len(queries) <= 3

    # Single-item read and patch also reflect analyzed status.
    assert client.get(f"/lectures/{summary_id}").json()["analyzed"] is True
    assert client.get(f"/lectures/{cards_id}").json()["analyzed"] is False
    assert client.patch(f"/lectures/{radar_id}", json={"title": "עודכן"}).json()["analyzed"] is True


def test_undo_puts_a_removed_lecture_task_back(client: TestClient, course_id: int) -> None:
    """A restored task is the lecture's own again, with every field it had."""
    lecture_id = insert_lecture(client, course_id)
    url = f"/lectures/{lecture_id}/tasks"
    kept = {
        "title": "תרגיל 1",
        "kind": "hw",
        "due_at": "2026-12-01T23:59:00",
        "weight_pct": 10,
        "status": "doing",
        "segment_index": 1,
        "quote": "שאלה",
    }
    task = client.post(url, json=kept).json()
    assert client.delete(f"/tasks/{task['id']}").status_code == 204
    restored = client.post(url, json=kept)
    assert restored.status_code == 201
    assert {key: restored.json()[key] for key in kept} == kept
    assert restored.json()["origin"] == "lecture"
    assert restored.json()["start_sec"] == 31
    [listed] = client.get(f"/lectures/{lecture_id}/analysis").json()["tasks"]
    assert listed == restored.json()
    assert client.post(url, json={**kept, "segment_index": 2}).status_code == 422
    assert client.post("/lectures/999/tasks", json=kept).status_code == 404
