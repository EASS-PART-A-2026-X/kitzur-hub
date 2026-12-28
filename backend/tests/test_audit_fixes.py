"""Regression tests for security, concurrency, importer, task-edit and SSE fixes."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from time import monotonic

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_mode import AIMode
from pydantic import ValidationError
from sqlmodel import Session, select

from app import settings
from app.importers import kitzur_md, parsing, txt, vtt
from app.importers.common import TranscriptError
from app.local_time import LOCAL_TZ
from app.models.exam_template import ExamTemplate
from app.models.task import Task, TaskOrigin, TaskStatus
from app.queue.settings import QueueSettings
from tests.app_helpers import engine_of
from tests.fake_ai import use_ai
from tests.lecture_analysis_helpers import (
    CARDS,
    HITS,
    LECTURER,
    SECTIONS,
    TRANSCRIPT,
    LectureAI,
    add_transcript,
    analyze,
    cards,
    happy_ai,
    overview,
    radar,
    summary,
    task_draft,
    tasks,
)
from tests.test_exam_templates import SPEC

# Large single-block transcripts that used to trigger quadratic string concatenation.
LARGE_LINE_COUNT = 25_000
LARGE_LINE = "y" * 40
# Generous upper bound for linear parsing even on slow CI runners (quadratic took ~15s).
MAX_LINEAR_PARSE_SECONDS = 3.0


def test_large_single_block_md_and_vtt_parse_in_linear_time() -> None:
    """A 1 MB single-block Markdown or VTT transcript finishes well under the linear bound."""
    md = "**[00:00:01] A:** start\n" + f"{LARGE_LINE}\n" * LARGE_LINE_COUNT
    vtt_text = "WEBVTT\n\n00:00:01.000 --> 00:00:10.000\n" + f"{LARGE_LINE}\n" * LARGE_LINE_COUNT

    for parser, payload in ((kitzur_md.parse, md), (vtt.parse, vtt_text)):
        started = monotonic()
        parsed = parser(payload)
        elapsed = monotonic() - started
        assert len(parsed.segments) == 1
        assert elapsed < MAX_LINEAR_PARSE_SECONDS


def test_txt_importer_splits_paragraphs_across_whitespace_blank_lines() -> None:
    """A blank line containing spaces still separates plain-text paragraphs."""
    parsed = txt.parse("first paragraph\n   \nsecond paragraph")
    assert [s.text for s in parsed.segments] == ["first paragraph", "second paragraph"]


def test_timestamp_above_max_duration_is_rejected() -> None:
    """Absurd multi-day timestamps are rejected as invalid."""
    with pytest.raises(TranscriptError):
        parsing.hms_to_sec("999:00:00")


def test_queue_settings_reject_zero_and_negative_values() -> None:
    """Queue settings refuse non-positive worker, queue and poll bounds."""
    for bad in (
        {"workers": 0},
        {"queue_max": 0},
        {"lease_seconds": 0},
        {"max_attempts": 0},
        {"poll_seconds": 0.0},
        {"poll_seconds": -1.0},
    ):
        with pytest.raises(ValidationError):
            QueueSettings(**bad)


def test_concurrent_first_template_saves_never_return_500(
    client: TestClient, course_id: int
) -> None:
    """Simultaneous first PUTs of an exam template serialize cleanly with 200 responses."""
    body = {"spec": SPEC, "confirm": False}
    with ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(
            pool.map(
                lambda _: client.put(f"/courses/{course_id}/exam-template", json=body).status_code,
                range(8),
            )
        )
    assert all(code == 200 for code in statuses), statuses


def test_reanalysis_preserves_edited_todo_lecture_tasks(client: TestClient, course_id: int) -> None:
    """Editing a lecture task preserves it across re-analysis even while todo."""
    transcript = [*TRANSCRIPT, (LECTURER, "צריך להגיש את תרגיל בית 1 עד שבוע הבא")]
    lecture_id = add_transcript(engine_of(client), course_id, transcript)
    draft = task_draft(len(transcript) - 1, "צריך להגיש את תרגיל בית 1")

    def make_ai() -> LectureAI:
        return LectureAI(
            [radar(HITS)],
            [summary(SECTIONS)],
            [cards(CARDS)],
            overviews=[overview()],
            tasks=[tasks([draft])],
        )

    analyze(client, lecture_id, make_ai())

    found = client.get(f"/courses/{course_id}/tasks").json()
    lecture_tasks = [t for t in found if t["origin"] == TaskOrigin.LECTURE]
    assert len(lecture_tasks) == 1
    task_id = lecture_tasks[0]["id"]

    patched = client.patch(
        f"/tasks/{task_id}",
        json={"title": "Edited by student", "due_at": "2027-01-05T23:59:00"},
    )
    assert patched.status_code == 200

    analyze(client, lecture_id, make_ai())
    after = client.get(f"/courses/{course_id}/tasks").json()
    assert len(after) == 1
    assert after[0]["id"] == task_id
    assert after[0]["title"] == "Edited by student"
    assert after[0]["status"] == TaskStatus.TODO


def test_delete_material_prunes_template_source_material_ids(
    client: TestClient, course_id: int
) -> None:
    """Deleting a past exam removes its id from the course template's source_material_ids."""
    upload = client.post(
        f"/courses/{course_id}/materials",
        data={"kind": "past_exam"},
        files={"file": ("exam.txt", b"Exam question 1 with enough text to store", "text/plain")},
    )
    assert upload.status_code == 201
    material_id = upload.json()["id"]

    put = client.put(f"/courses/{course_id}/exam-template", json={"spec": SPEC, "confirm": False})
    assert put.status_code == 200
    with Session(engine_of(client)) as session:
        template = session.exec(
            select(ExamTemplate).where(ExamTemplate.course_id == course_id)
        ).one()
        template.source_material_ids = [material_id]
        session.add(template)
        session.commit()

    deleted = client.delete(f"/materials/{material_id}")
    assert deleted.status_code == 204
    state = client.get(f"/courses/{course_id}/exam-template").json()
    assert state["template"]["source_material_ids"] == []


def test_course_next_due_keeps_earlier_today_deadlines(client: TestClient, course_id: int) -> None:
    """An open task due earlier today in Israel time still shows as the course's next deadline."""
    today_early = datetime.now(LOCAL_TZ).replace(
        hour=0, minute=1, second=0, microsecond=0, tzinfo=None
    )
    yesterday = today_early - timedelta(days=1)
    client.post(
        f"/courses/{course_id}/tasks",
        json={"title": "Yesterday", "due_at": yesterday.isoformat()},
    )
    client.post(
        f"/courses/{course_id}/tasks",
        json={"title": "Earlier today", "due_at": today_early.isoformat()},
    )

    course = client.get(f"/courses/{course_id}").json()
    assert course["next_due_at"] == today_early.isoformat()


def test_ai_mode_switch_can_be_disabled_by_setting(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PUT /ai/mode returns 403 when ALLOW_AI_MODE_SWITCH is false."""
    monkeypatch.setenv("ALLOW_AI_MODE_SWITCH", "false")
    settings.get_settings.cache_clear()
    try:
        response = client.put("/ai/mode", json={"mode": AIMode.OFFLINE})
        assert response.status_code == 403
    finally:
        settings.get_settings.cache_clear()


def test_job_sse_stream_disables_proxy_buffering(client: TestClient, course_id: int) -> None:
    """GET /jobs/{id}/events always sends X-Accel-Buffering: no so nginx streams live."""
    lecture_id = add_transcript(engine_of(client), course_id, TRANSCRIPT)
    use_ai(client, happy_ai())
    queued = client.post(f"/lectures/{lecture_id}/analyze")
    assert queued.status_code == 202
    job_id = queued.json()["id"]
    with Session(engine_of(client)) as session:
        # Mark finished so the SSE stream ends immediately after replaying stored events.
        from app.models.job import Job, JobStatus

        job = session.get(Job, job_id)
        assert job is not None
        job.status = JobStatus.DONE
        session.add(job)
        session.commit()

    response = client.get(f"/jobs/{job_id}/events")
    assert response.status_code == 200
    assert response.headers["x-accel-buffering"] == "no"
    assert response.headers["cache-control"] == "no-cache"


def test_task_edited_column_defaults_false_and_flips_on_content_patch(
    client: TestClient, course_id: int
) -> None:
    """Status-only PATCH leaves edited=False; editing title/due_at sets edited=True."""
    created = client.post(f"/courses/{course_id}/tasks", json={"title": "HW 1"}).json()
    task_id = created["id"]
    client.patch(f"/tasks/{task_id}", json={"status": TaskStatus.DOING})
    with Session(engine_of(client)) as session:
        row = session.get(Task, task_id)
        assert row is not None and row.edited is False

    client.patch(f"/tasks/{task_id}", json={"title": "HW 1 updated"})
    with Session(engine_of(client)) as session:
        row = session.get(Task, task_id)
        assert row is not None and row.edited is True
