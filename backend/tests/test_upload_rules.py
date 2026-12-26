"""Rules both upload routes share: simultaneous duplicates, and long file names."""

from datetime import UTC, datetime

import pytest
from fastapi import status
from fastapi.testclient import TestClient
from kitzur_contracts.limits import FILENAME_MAX
from sqlalchemy import event
from sqlmodel import Session

from app.materials import text_sha256
from app.models.lecture import Lecture
from app.models.material import Material, MaterialKind
from app.routers.materials import shorten_filename
from tests.pdf_factory import make_pdf
from tests.test_import_endpoint import upload as upload_lecture
from tests.test_importers import load
from tests.test_materials_endpoint import upload as upload_material

TEXT = "Week 1: HTTP"


def insert_before_next_write(client: TestClient, rival: Lecture | Material) -> None:
    """Commit ``rival`` between the route's duplicate check and its insert, like a race does."""

    def insert(session: Session, *_args: object) -> None:
        """Write the rival row from another connection."""
        with Session(client.app.state.services.engine) as other:
            other.add(rival)
            other.commit()

    event.listen(Session, "before_flush", insert, once=True)


def test_simultaneous_material_upload_is_a_409(client: TestClient, course_id: int) -> None:
    """The upload that loses the race gets the usual duplicate answer, not a 500."""
    rival = Material(
        course_id=course_id,
        kind=MaterialKind.SYLLABUS,
        filename="first.txt",
        text=TEXT,
        sha256=text_sha256(TEXT),
        created_at=datetime.now(UTC),
    )
    insert_before_next_write(client, rival)
    response = upload_material(client, course_id, "second.txt", TEXT.encode())
    [saved] = client.get(f"/courses/{course_id}/materials").json()
    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.json()["detail"]["material_id"] == saved["id"]


def test_simultaneous_lecture_import_is_a_409(client: TestClient, course_id: int) -> None:
    """The import that loses the race points at the lecture that won it."""
    transcript = load("kitzur.transcript.md")
    first = upload_lecture(client, course_id, "a.md", transcript).json()
    with Session(client.app.state.services.engine) as session:
        rival = Lecture.model_validate(session.get(Lecture, first["id"]), update={"id": None})
    client.delete(f"/lectures/{first['id']}")
    insert_before_next_write(client, rival)
    response = upload_lecture(client, course_id, "b.md", transcript)
    [saved] = client.get(f"/courses/{course_id}/lectures").json()
    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.json()["detail"]["lecture_id"] == saved["id"]


def test_long_filename_keeps_its_extension(client: TestClient, course_id: int) -> None:
    """A name past the limit is cut before its extension, so the file is still accepted."""
    pdf = make_pdf([["Week 1: HTTP and FastAPI basics"]])
    response = upload_material(client, course_id, "ס" * (FILENAME_MAX + 100) + ".pdf", pdf)
    assert response.status_code == status.HTTP_201_CREATED
    name = response.json()["filename"]
    assert (len(name), name[-5:]) == (FILENAME_MAX, "ס.pdf")


@pytest.mark.parametrize("suffix_length", [FILENAME_MAX, FILENAME_MAX + 100])
def test_an_extension_past_the_limit_is_cut_too(suffix_length: int) -> None:
    """A name that is nearly all extension still comes back within the limit, from its start."""
    name = "notes." + "x" * (suffix_length - 1)
    assert shorten_filename(name) == name[:FILENAME_MAX]
