"""Stage 3.7: the seeded Algorithms 1 course: real anonymized lectures and a synthetic exam."""

import json
from datetime import timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.templates import SolverKind, template_leaf_parts, template_total_points
from sqlmodel import Session

from app.importers.parsing import hms_to_sec
from app.main import create_app
from app.models.exam_template import ExamTemplateSpec
from app.queue.settings import utcnow
from app.search.retrieve import search_segments
from app.seed import ALG_COURSE, ALG_EXAM_IN_DAYS, ALG_LECTURE_COUNT, ALG_LECTURES, seed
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
# One question on the topic of every lecture, by lecture number: each must be indexed for search.
TOPIC_QUERIES = {
    1: "בחירת החציון",
    2: "אלגוריתם שטרסן לכפל מטריצות",
    3: "פיבונאצ'י",
    4: "תת סדרה משותפת ארוכה ביותר",
    5: "כפל שרשרת מטריצות",
    6: "מבוא לגרפים קודקודים וצלעות",
    7: "חיפוש לעומק DFS",
    8: "מיון טופולוגי",
    9: "משפט החתך בעץ פורש מינימלי",
    10: "קוד הופמן",
    11: "חיפוש מחרוזות KMP",
    12: "שיעור חזרה לקראת המבחן",
}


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
    """Every lecture is imported with lecturer segments, and topics find their lecture."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        course = _demo_course(client)
        lectures = client.get(f"/courses/{course['id']}/lectures").json()
        assert len(lectures) == len(ALG_LECTURES)
        for lecture in lectures:
            detail = client.get(f"/lectures/{lecture['id']}").json()
            assert "lecturer" in {seg["speaker"] for seg in detail["segments"]}
        lecture_ids = sorted(lecture["id"] for lecture in lectures)
        assert isinstance(client.app, FastAPI)
        with Session(client.app.state.services.engine) as session:
            found = {
                number: lecture_ids[number - 1]
                in {hit.lecture_id for hit in search_segments(session, course["id"], query)}
                for number, query in TOPIC_QUERIES.items()
            }
    assert found == dict.fromkeys(range(1, ALG_LECTURE_COUNT + 1), True)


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


def test_demo_has_one_finished_mock_exam(db_url: str) -> None:
    """The seeded exam opens as a graded attempt whose rewatch quotes are in the linked lectures."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        course = _demo_course(client)
        [summary] = client.get(f"/courses/{course['id']}/mock-exams").json()
        [taken] = client.get(f"/mock-exams/{summary['id']}/attempts").json()
        attempt = client.get(f"/mock-exam-attempts/{taken['id']}").json()
        lectures = {
            lecture["id"]: client.get(f"/lectures/{lecture['id']}").json()["segments"]
            for lecture in client.get(f"/courses/{course['id']}/lectures").json()
        }

    assert summary["warning_count"] == 0
    assert summary["active_attempt_id"] is None
    assert attempt["status"] == "submitted"
    assert attempt["exam"]["total_points"] == SPEC_TOTAL
    assert 0 < attempt["capped_points"] < attempt["max_points"]
    parts = [part for question in attempt["exam"]["questions"] for part in question["parts"]]
    groundings = [part["grounding"] for part in parts if part["grounding"]]
    assert groundings
    for grounding in groundings:
        segment = lectures[grounding["lecture_id"]][grounding["segment_index"]]
        assert grounding["quote"] in segment["text"]
        assert hms_to_sec(grounding["timestamp"]) == int(segment["start_sec"])


def test_offline_ai_template_matches_the_seed() -> None:
    """The keyless AI demo extracts exactly the template the seed ships with."""
    assert json.loads(AI_OFFLINE_TEMPLATE.read_text(encoding="utf-8")) == SPEC
