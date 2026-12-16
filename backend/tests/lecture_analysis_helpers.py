"""A small lecture with planted exam hints, matching AI drafts and a fake AI for stage 3.10a."""

import hashlib
import json
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole
from sqlalchemy import Engine
from sqlmodel import Session

from app.ai_lecture import (
    LECTURE_CARDS_PATH,
    LECTURE_RADAR_PATH,
    LECTURE_SUMMARY_PATH,
    LECTURE_TASKS_PATH,
)
from app.models.lecture import Lecture, Segment, SourceFormat
from tests.fake_ai import ndjson, use_ai

LECTURER, STUDENT = SpeakerRole.LECTURER, SpeakerRole.STUDENT
# Segment 1 is a student's exam question, 2 the lecturer's reply, 3 an emphasis cue.
TRANSCRIPT = [
    (LECTURER, "היום נלמד תכנות דינמי ובעיית התרמיל"),
    (STUDENT, "זה יהיה במבחן?"),
    (LECTURER, "כן, נוסחת הנסיגה היא שאלה קלאסית במבחן"),
    (LECTURER, "זמן הריצה הוא O(nW) ושימו לב שזה פסאודו פולינומי"),
    (LECTURER, "להתראות בשבוע הבא"),
]
QUIET = [(LECTURER, "היום נלמד תכנות דינמי"), (LECTURER, "להתראות בשבוע הבא")]
STARTED = {"type": "started", "model": "test"}
SEGMENT_SECONDS = 60.0


def add_transcript(
    engine: Engine, course_id: int, rows: list[tuple[SpeakerRole, str]], title: str = "שיעור"
) -> int:
    """Store a lecture with one segment per row, a minute apart, and return its id."""
    segments = [
        Segment(
            start_sec=SEGMENT_SECONDS * i,
            end_sec=SEGMENT_SECONDS * (i + 1),
            speaker=speaker,
            text=text,
        )
        for i, (speaker, text) in enumerate(rows)
    ]
    with Session(engine) as session:
        lecture = Lecture(
            title=title,
            course_id=course_id,
            source_format=SourceFormat.TEXT,
            segments=segments,
            duration_sec=SEGMENT_SECONDS * len(rows),
            sha256=hashlib.sha256((title + repr(rows)).encode()).hexdigest(),
            created_at=datetime.now(UTC),
        )
        session.add(lecture)
        session.commit()
        assert lecture.id is not None
        return lecture.id


def hit(index: int, quote: str, topic: str = "נוסחת נסיגה", kind: str = "explicit_exam") -> dict:
    """Build a radar hit draft."""
    return {
        "segment_index": index,
        "topic": topic,
        "signal_kind": kind,
        "reason": "המרצה רמז למבחן",
        "quote": quote,
    }


def section(index: int, quote: str, title: str = "נושא") -> dict:
    """Build a summary section draft."""
    return {"title": title, "bullets": ["נקודה"], "segment_index": index, "quote": quote}


def choice_card(index: int, quote: str, prompt: str = "מה זמן הריצה?") -> dict:
    """Build a grounded choice flashcard draft."""
    part = {
        "id": "1",
        "label": "א",
        "points": 1,
        "answer_type": "choice",
        "options": ["O(nW)", "O(2^n)"],
        "correct_index": 0,
    }
    return {
        "prompt": prompt,
        "topic": "תרמיל",
        "segment_index": index,
        "quote": quote,
        "part": part,
    }


def task_draft(index: int, quote: str, title: str = "תרגיל בית 1", kind: str = "hw") -> dict:
    """Build a grounded extracted lecture task draft."""
    return {
        "title": title,
        "kind": kind,
        "due_at": None,
        "weight_pct": None,
        "segment_index": index,
        "quote": quote,
    }


HITS = [hit(2, "שאלה קלאסית במבחן"), hit(1, "זה יהיה במבחן", kind="student_qa")]
SECTIONS = [section(0, "תכנות דינמי ובעיית התרמיל"), section(3, "זמן הריצה הוא O(nW)")]
CARDS = [
    choice_card(3, "זמן הריצה הוא O(nW)"),
    choice_card(2, "נוסחת הנסיגה", prompt="מה נשאל במבחן?"),
]


def radar(hits: list[dict]) -> bytes:
    """Stream one radar classification."""
    return ndjson(STARTED, {"type": "result", "radar": {"hits": hits}})


def summary(sections: list[dict], overview: str = "סקירה") -> bytes:
    """Stream one lecture summary."""
    return ndjson(
        STARTED, {"type": "result", "summary": {"overview": overview, "sections": sections}}
    )


def cards(items: list[dict]) -> bytes:
    """Stream one set of practice cards."""
    return ndjson(STARTED, {"type": "result", "cards": {"cards": items}})


def tasks(items: list[dict]) -> bytes:
    """Stream one set of extracted lecture tasks."""
    return ndjson(STARTED, {"type": "result", "tasks": {"tasks": items}})


class LectureAI:
    """Fake AI service: one queued stream per call of each lecture endpoint, calls recorded."""

    def __init__(
        self,
        radar: list[bytes],
        summary: list[bytes],
        cards: list[bytes],
        tasks: list[bytes] | None = None,
    ) -> None:
        """Queue the streams of consecutive calls per endpoint."""
        self.queues = {
            LECTURE_RADAR_PATH: radar,
            LECTURE_SUMMARY_PATH: summary,
            LECTURE_CARDS_PATH: cards,
            LECTURE_TASKS_PATH: tasks or [],
        }
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Route by path like the real service."""
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        self.calls.append((request.url.path, json.loads(request.content)))
        return httpx.Response(200, content=self.queues[request.url.path].pop(0))

    def bodies(self, path: str) -> list[dict[str, Any]]:
        """Return the request bodies sent to one endpoint, in order."""
        return [body for called, body in self.calls if called == path]


def happy_ai(overview: str = "סקירה") -> LectureAI:
    """Return a fake AI whose every answer is grounded in ``TRANSCRIPT``."""
    return LectureAI([radar(HITS)], [summary(SECTIONS, overview)], [cards(CARDS)])


def analyze(client: TestClient, lecture_id: int, ai: LectureAI) -> dict[str, Any]:
    """Post an analysis, run one worker cycle and return the finished job."""
    use_ai(client, ai)
    response = client.post(f"/lectures/{lecture_id}/analyze")
    assert response.status_code == 202, response.text
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    return client.get(f"/jobs/{response.json()['id']}").json()
