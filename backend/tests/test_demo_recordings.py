"""Every AI request of the seeded lectures has a ready answer, so the offline demo is complete.

The app's own jobs run on the seeded database against a fake AI service that can only replay the
files of ``ai-service/app/recordings``. A changed transcript, title or request shape fails here.
"""

import importlib.util
import json
from pathlib import Path
from types import ModuleType

import httpx
import pytest
from fastapi import FastAPI, status
from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    SummaryOverviewRequest,
)
from pydantic import BaseModel

from app.ai_lecture import (
    LECTURE_CARDS_PATH,
    LECTURE_OVERVIEW_PATH,
    LECTURE_RADAR_PATH,
    LECTURE_SUMMARY_PATH,
    LECTURE_TASKS_PATH,
)
from app.main import create_app
from app.seed import ALG_COURSE, ALG_LECTURE_COUNT, DEMO_COURSE, DEMO_LECTURES
from tests.fake_ai import ndjson, use_ai
from tests.lecture_analysis_helpers import STARTED

RECORDED_FILES = Path(__file__).resolve().parents[2] / "ai-service" / "app" / "recorded_files.py"
# The request each endpoint takes, and the field its result event carries the output in.
ENDPOINTS: dict[str, tuple[type[BaseModel], str]] = {
    LECTURE_RADAR_PATH: (RadarClassifyRequest, "radar"),
    LECTURE_SUMMARY_PATH: (LectureSummaryRequest, "sections"),
    LECTURE_OVERVIEW_PATH: (SummaryOverviewRequest, "overview"),
    LECTURE_CARDS_PATH: (PracticeCardsRequest, "cards"),
    LECTURE_TASKS_PATH: (LectureTasksRequest, "tasks"),
}
# What a student asks for in one click.
CARDS_ASKED = 5
DEMO = [(DEMO_COURSE.code, n) for n in range(len(DEMO_LECTURES))] + [
    (ALG_COURSE.code, n) for n in range(ALG_LECTURE_COUNT)
]


def _recorded_files() -> ModuleType:
    """Load the AI service's recordings module, which needs only the contracts package."""
    spec = importlib.util.spec_from_file_location("recorded_files", RECORDED_FILES)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ReplayAI:
    """A fake AI service that answers only from the recordings."""

    def __init__(self) -> None:
        """Start with no unanswered request."""
        self.files = _recorded_files()
        self.missing: list[str] = []
        self.used: set[str] = set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Replay the recording of a request, or note that there is none."""
        if request.url.path not in ENDPOINTS:
            return httpx.Response(status.HTTP_200_OK, json={"status": "ok"})
        model, field = ENDPOINTS[request.url.path]
        body = model.model_validate_json(request.content)
        found = self.files.find_recording(body)
        name = self.files.recording_name(body)
        if found is None:
            self.missing.append(name)
            return httpx.Response(
                status.HTTP_200_OK, content=ndjson({"type": "error", "detail": "missing"})
            )
        self.used.add(name)
        result = {"type": "result", field: json.loads(found)}
        return httpx.Response(status.HTTP_200_OK, content=ndjson(STARTED, result))


def _run(client: TestClient, path: str, body: dict | None = None) -> dict:
    """Post a job, run it and return it finished."""
    response = client.post(path, json=body)
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("demo") is True
    return client.get(f"/jobs/{response.json()['id']}").json()


def _click_through(client: TestClient, code: str, number: int) -> list[dict]:
    """Ask one seeded lecture for practice, its analysis and practice again; return the jobs."""
    course = next(c for c in client.get("/courses").json() if c["code"] == code)
    lectures = client.get(f"/courses/{course['id']}/lectures").json()
    lecture_id = sorted(lecture["id"] for lecture in lectures)[number]
    practice = f"/courses/{course['id']}/practice/generate"
    asked = {"lecture_id": lecture_id, "count": CARDS_ASKED}
    return [
        _run(client, practice, asked),
        _run(client, f"/lectures/{lecture_id}/analyze"),
        _run(client, practice, asked),
    ]


@pytest.mark.parametrize(("code", "number"), DEMO)
def test_every_click_on_a_seeded_lecture_is_recorded(db_url: str, code: str, number: int) -> None:
    """Practice before the analysis, the analysis itself and practice after it all replay."""
    ai = ReplayAI()
    with TestClient(create_app(db_url, start_workers=False)) as client:
        use_ai(client, ai)
        jobs = _click_through(client, code, number)
    assert ai.missing == []
    assert [job["status"] for job in jobs] == ["done", "done", "done"]
    assert jobs[0]["result"]["cards_saved"] == CARDS_ASKED
    # Second practice click deduplicates prompts already saved by the first click.
    assert 1 <= jobs[2]["result"]["cards_saved"] <= CARDS_ASKED


def test_no_recording_is_left_unused(db_url: str) -> None:
    """Every file answers some seeded lecture, so a replaced recording is deleted with its text."""
    ai = ReplayAI()
    with TestClient(create_app(db_url, start_workers=False)) as client:
        use_ai(client, ai)
        for code, number in DEMO:
            _click_through(client, code, number)
    folder = ai.files.RECORDINGS_DIR
    assert {path.relative_to(folder).as_posix() for path in folder.glob("*/*")} == ai.used
