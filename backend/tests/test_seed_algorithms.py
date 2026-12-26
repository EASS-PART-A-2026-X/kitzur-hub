"""Stage 3.7: the seeded, fully synthetic Algorithms 1 demo course."""

import json
from datetime import timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.templates import SolverKind, template_leaf_parts, template_total_points
from sqlmodel import Session

from app.main import create_app
from app.models.exam_template import ExamTemplateSpec
from app.queue.settings import utcnow
from app.search.retrieve import search_segments
from app.seed import ALG_COURSE, ALG_EXAM_IN_DAYS, ALG_LECTURES, seed
from tests.template_helpers import SPEC, SPEC_TOTAL

# The AI service's offline model returns the same demo template; the two copies must not drift.
AI_OFFLINE_TEMPLATE = (
    Path(__file__).resolve().parents[2] / "ai-service" / "app" / "offline_template.json"
)

DEMO_SOLVERS = {
    SolverKind.KNAPSACK_01_VALUE,
    SolverKind.KNAPSACK_01_ITEMS,
    SolverKind.HUFFMAN_AVG_BITS,
    SolverKind.MST_EDGE_THRESHOLD,
    SolverKind.PRIM_ORDER,
    SolverKind.KMP_PREFIX,
}
# One question per lecture topic, so each lecture must be indexed for search.
TOPIC_QUERIES = ("נוסחת נסיגה לבעיית התרמיל", "תכונת החתך בעץ פורש מינימלי", "פונקציית הרישא pi")


def _demo_course(client: TestClient) -> dict[str, Any]:
    """Return the seeded Algorithms 1 course."""
    return next(c for c in client.get("/courses").json() if c["code"] == ALG_COURSE.code)


def test_seed_adds_algorithms_next_to_eass_once(db_url: str) -> None:
    """A fresh database gets EASS first, then the demo; a second seed inserts nothing."""
    first_day = utcnow().date()
    with TestClient(create_app(db_url, start_workers=False)) as client:
        last_day = utcnow().date()
        courses = client.get("/courses").json()
        assert isinstance(client.app, FastAPI)
        assert seed(client.app.state.services.engine) is False
        assert client.get("/courses").json() == courses
    assert [c["code"] for c in courses] == ["EASS", ALG_COURSE.code]
    assert (courses[1]["name"], courses[1]["semester"]) == (ALG_COURSE.name, ALG_COURSE.semester)
    # Two days, because midnight can pass while the app starts.
    assert courses[1]["exam_date"] in {
        (day + timedelta(days=ALG_EXAM_IN_DAYS)).isoformat() for day in (first_day, last_day)
    }


def test_demo_lectures_are_searchable(db_url: str) -> None:
    """Every synthetic lecture is imported with lecturer segments and found by its topic."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        course = _demo_course(client)
        lectures = client.get(f"/courses/{course['id']}/lectures").json()
        assert len(lectures) == len(ALG_LECTURES)
        for lecture in lectures:
            detail = client.get(f"/lectures/{lecture['id']}").json()
            assert "lecturer" in {seg["speaker"] for seg in detail["segments"]}
        assert isinstance(client.app, FastAPI)
        with Session(client.app.state.services.engine) as session:
            found = [
                {hit.lecture_id for hit in search_segments(session, course["id"], query)}
                for query in TOPIC_QUERIES
            ]
    assert [lecture["id"] in hits for lecture, hits in zip(lectures, found, strict=True)] == [
        True,
        True,
        True,
    ]


def test_demo_past_exam_and_confirmed_template(db_url: str) -> None:
    """The synthetic past exam carries its recency, and the template it backs is confirmed."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        course = _demo_course(client)
        materials = client.get(f"/courses/{course['id']}/materials").json()
        state = client.get(f"/courses/{course['id']}/exam-template").json()

    assert [(m["kind"], m["exam_year"], m["exam_term"]) for m in materials] == [
        ("past_exam", 2026, "sem_b_moed_a")
    ]
    template = state["template"]
    assert state["past_exam_count"] == 1
    assert template["confirmed"] is True
    assert template["confirmed_at"] is not None
    assert template["source_material_ids"] == [materials[0]["id"]]
    spec = ExamTemplateSpec.model_validate(template["spec"])
    assert (spec.duration_minutes, spec.cap_points) == (120, 100)
    assert template_total_points(spec) == template["total_points"] == SPEC_TOTAL
    leaves = [leaf for q in spec.questions for leaf in template_leaf_parts(q.parts)]
    assert {leaf.solver_kind for leaf in leaves} - {SolverKind.NONE} == DEMO_SOLVERS


def test_offline_ai_template_matches_the_seed() -> None:
    """The keyless AI demo extracts exactly the template the seed ships with."""
    assert json.loads(AI_OFFLINE_TEMPLATE.read_text(encoding="utf-8")) == SPEC
