"""Stage 3.7: past exam year, term and image count, and the exam template endpoints."""

from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response
from kitzur_contracts.enums import ExamTerm
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.events import JobEventType
from app.models.exam_template import ExamTemplate
from app.models.job import JobEvent
from app.models.material import Material, MaterialKind, order_past_exams
from tests.ask_helpers import FakeAI
from tests.conftest import COURSE
from tests.fake_ai import refused, use_ai
from tests.job_helpers import ai_service
from tests.pdf_factory import make_pdf
from tests.template_helpers import GOOD_TEMPLATE

PART = {
    "id": "a",
    "label": "א",
    "points": 25,
    "pattern": "Fill the DP table",
    "answer_type": "final",
    "final_format": "number",
    "solver_kind": "knapsack_01_value",
}
SPEC = {
    "duration_minutes": 180,
    "cap_points": 100,
    "rules": ["Open material"],
    "questions": [
        {"id": f"q{n}", "topic": "Knapsack", "parts": [{**PART, "id": f"p{n}"}]}
        for n in range(1, 5)
    ],
}


def upload(client: TestClient, course_id: int, name: str, data: bytes, **form: object) -> Response:
    """Post one file with its form fields to the materials endpoint."""
    form = {"kind": "past_exam", **form}
    return client.post(f"/courses/{course_id}/materials", files={"file": (name, data)}, data=form)


def app_engine(client: TestClient) -> Engine:
    """Return the database engine of the app under test."""
    assert isinstance(client.app, FastAPI)
    return client.app.state.services.engine


def url(course_id: int, suffix: str = "") -> str:
    """Return the course's exam template URL."""
    return f"/courses/{course_id}/exam-template{suffix}"


def test_past_exam_keeps_year_term_and_image_count(client: TestClient, course_id: int) -> None:
    """A past exam stores its year and term; a PDF counts its embedded images."""
    pdf = make_pdf(
        [["Question 1: the knapsack table"], ["Question 2: a weighted graph"]], image=True
    )
    body = upload(client, course_id, "a.pdf", pdf, exam_year=2026, exam_term="sem_b_moed_a")
    assert body.status_code == 201, body.text
    assert (body.json()["exam_year"], body.json()["exam_term"]) == (2026, "sem_b_moed_a")
    assert body.json()["image_count"] == 2

    plain_pdf = make_pdf([["This page has no pictures at all"]])
    plain = upload(client, course_id, "b.pdf", plain_pdf).json()
    text = upload(client, course_id, "c.txt", b"Question 1").json()
    assert (plain["image_count"], text["image_count"], text["exam_year"]) == (0, None, None)


@pytest.mark.parametrize(
    "form",
    [{"kind": "syllabus", "exam_year": 2026}, {"kind": "syllabus", "exam_term": "sem_a_moed_a"}],
)
def test_syllabus_rejects_exam_year_and_term(
    client: TestClient, course_id: int, form: dict[str, object]
) -> None:
    """Only a past exam has a year and term."""
    response = upload(client, course_id, "s.txt", b"Week 1", **form)
    assert response.status_code == 422
    assert response.json()["detail"] == "Only a past exam has an exam year and term"


@pytest.mark.parametrize("form", [{"exam_year": 1999}, {"exam_year": 2101}, {"exam_term": "x"}])
def test_bad_year_or_term_is_422(
    client: TestClient, course_id: int, form: dict[str, object]
) -> None:
    """Years outside 2000 to 2100 and unknown terms are rejected."""
    assert upload(client, course_id, "a.txt", b"Q", **form).status_code == 422


def test_patch_sets_clears_and_guards_exam_meta(client: TestClient, course_id: int) -> None:
    """PATCH sets a past exam's date, refuses it on a syllabus, and clears it on a kind switch."""
    material_id = upload(client, course_id, "a.txt", b"Q").json()["id"]
    path = f"/materials/{material_id}"

    patched = client.patch(path, json={"exam_year": 2025, "exam_term": "summer_moed_b"}).json()
    assert (patched["exam_year"], patched["exam_term"]) == (2025, "summer_moed_b")
    assert client.patch(path, json={"kind": "syllabus", "exam_year": 2025}).status_code == 422
    assert client.get(path).json()["kind"] == "past_exam"

    switched = client.patch(path, json={"kind": "syllabus"}).json()
    assert (switched["kind"], switched["exam_year"], switched["exam_term"]) == (
        "syllabus",
        None,
        None,
    )
    assert client.patch(path, json={"exam_term": "sem_a_moed_a"}).status_code == 422
    cleared = client.patch(path, json={"kind": "past_exam", "exam_year": None})
    assert cleared.status_code == 200


def material(item_id: int, year: int | None, term: ExamTerm | None, day: int = 1) -> Material:
    """Build an unsaved past exam row for ordering tests."""
    return Material(
        id=item_id,
        course_id=1,
        kind=MaterialKind.PAST_EXAM,
        filename=f"{item_id}.txt",
        text="Q",
        sha256="0" * 64,
        exam_year=year,
        exam_term=term,
        created_at=datetime(2026, 12, day, tzinfo=UTC),
    )


def test_order_past_exams_newest_first() -> None:
    """Year beats term, term follows the academic year, and undated exams come last."""
    rows = [
        material(1, 2026, ExamTerm.SEM_A_MOED_A),
        material(2, None, None, day=9),
        material(3, 2026, ExamTerm.SEM_B_MOED_A),
        material(4, 2025, ExamTerm.SUMMER_MOED_B),
        material(5, 2026, ExamTerm.SEM_A_MOED_B),
        material(6, 2026, None),
        material(7, None, None, day=2),
    ]
    assert [m.id for m in order_past_exams(rows)] == [3, 5, 1, 6, 4, 2, 7]


def test_undated_exam_term_does_not_order_it() -> None:
    """Without a year a term says nothing about age: undated exams order by upload time."""
    rows = [
        material(1, None, ExamTerm.SUMMER_MOED_B, day=1),
        material(2, None, ExamTerm.SEM_A_MOED_A, day=5),
        material(3, None, None, day=3),
    ]
    assert [m.id for m in order_past_exams(rows)] == [2, 3, 1]


def test_template_crud(client: TestClient, course_id: int) -> None:
    """GET is empty, PUT creates and replaces, confirm marks it reviewed, DELETE removes it."""
    upload(client, course_id, "a.txt", b"Q")
    assert client.get(url(course_id)).json() == {"template": None, "past_exam_count": 1}

    created = client.put(url(course_id), json={"spec": SPEC})
    assert created.status_code == 200, created.text
    body = created.json()
    assert (body["total_points"], body["confirmed"], body["confirmed_at"]) == (100, False, None)
    assert body["source_material_ids"] == []

    confirmed = client.post(url(course_id, "/confirm")).json()
    assert confirmed["confirmed"] is True and confirmed["confirmed_at"] is not None
    assert confirmed["id"] == body["id"]

    edited = client.put(url(course_id), json={"spec": {**SPEC, "duration_minutes": 120}}).json()
    assert (edited["id"], edited["confirmed"], edited["confirmed_at"]) == (body["id"], False, None)
    assert edited["spec"]["duration_minutes"] == 120

    saved = client.put(url(course_id), json={"spec": SPEC, "confirm": True}).json()
    assert saved["confirmed"] is True and saved["confirmed_at"] is not None
    assert client.get(url(course_id)).json()["template"] == saved

    assert client.delete(url(course_id)).status_code == 204
    assert client.get(url(course_id)).json()["template"] is None
    assert client.delete(url(course_id)).status_code == 404
    assert client.post(url(course_id, "/confirm")).status_code == 404


def test_template_validation_and_unknown_course(client: TestClient, course_id: int) -> None:
    """A template that breaks a contract rule is 422; an unknown course is 404."""
    over_cap = client.put(url(course_id), json={"spec": {**SPEC, "cap_points": 101}})
    assert over_cap.status_code == 422
    assert client.put(url(course_id), json={"spec": SPEC, "extra": 1}).status_code == 422
    assert client.get(url(999)).status_code == 404
    assert client.put(url(999), json={"spec": SPEC}).status_code == 404
    assert client.delete(url(999)).status_code == 404


def test_course_delete_removes_its_template(client: TestClient, course_id: int) -> None:
    """The template cascades with its course."""
    client.put(url(course_id), json={"spec": SPEC})
    other = client.post("/courses", json={**COURSE, "code": "OTHER"}).json()["id"]
    client.put(url(other), json={"spec": SPEC})

    assert client.delete(f"/courses/{course_id}").status_code == 204

    with Session(app_engine(client)) as session:
        assert [row.course_id for row in session.exec(select(ExamTemplate))] == [other]


def test_extract_guards(client: TestClient, course_id: int) -> None:
    """404 unknown course, 422 no past exam, 503 AI down, 409 a second active extraction."""
    use_ai(client, FakeAI())
    assert client.post(url(999, "/extract")).status_code == 404
    upload(client, course_id, "s.txt", b"Week 1", kind="syllabus")
    no_exam = client.post(url(course_id, "/extract"))
    assert no_exam.status_code == 422
    assert "Upload a past exam" in no_exam.json()["detail"]

    upload(client, course_id, "a.txt", b"Question 1")
    use_ai(client, refused)
    assert client.post(url(course_id, "/extract")).status_code == 503

    use_ai(client, FakeAI())
    first = client.post(url(course_id, "/extract"))
    assert first.status_code == 202, first.text
    assert (first.json()["kind"], first.json()["input"]) == ("extract_template", {})
    second = client.post(url(course_id, "/extract"))
    assert second.status_code == 409
    assert second.json() == {"detail": "Template extraction for this course is already in progress"}


def test_extract_job_saves_the_template_unconfirmed(client: TestClient, course_id: int) -> None:
    """A worker run saves the extracted template, unconfirmed, and the job names its id."""
    use_ai(client, FakeAI())
    upload(client, course_id, "old.txt", b"Old", exam_year=2024, exam_term="sem_a_moed_a")
    newest = upload(client, course_id, "new.txt", b"New", exam_year=2026)
    job_id = client.post(url(course_id, "/extract")).json()["id"]
    use_ai(client, ai_service(GOOD_TEMPLATE))
    assert isinstance(client.app, FastAPI)
    client.app.state.services.workers.run_once("test-w1")

    job = client.get(f"/jobs/{job_id}").json()
    template = client.get(url(course_id)).json()["template"]
    assert job["status"] == "done", job
    assert job["result"] == {"template_id": template["id"]}
    assert template["confirmed"] is False
    assert template["source_material_ids"][0] == newest.json()["id"]
    with Session(app_engine(client)) as session:
        loaded = session.exec(
            select(JobEvent).where(
                JobEvent.job_id == job_id, JobEvent.type == JobEventType.MATERIALS_LOADED
            )
        ).one()
    assert loaded.data == {"exams": 2, "newest_material_id": newest.json()["id"]}
