"""Ids and offsets beyond SQLite's integer range are refused as input, never a 500."""

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from app.settings import SQLITE_INT_MAX
from tests.question_bodies import ONE_CHOICE

TOO_BIG = SQLITE_INT_MAX + 1

PATHS = (
    f"/courses/{TOO_BIG}",
    f"/lectures/{TOO_BIG}",
    f"/materials/{TOO_BIG}",
    f"/jobs/{TOO_BIG}",
    f"/jobs/{TOO_BIG}/events",
    f"/tasks/{TOO_BIG}",
    f"/questions/{TOO_BIG}",
    f"/courses/{TOO_BIG}/mock-exams",
    "/courses/0",
    f"/jobs?course_id={TOO_BIG}",
    f"/calendar?course_id={TOO_BIG}",
    f"/courses/1/lectures?offset={TOO_BIG}",
    f"/courses/1/questions?lecture_id={TOO_BIG}",
    f"/courses/1/practice?lecture_id={TOO_BIG}",
)


@pytest.mark.parametrize("path", PATHS)
def test_out_of_range_id_is_a_422(client: TestClient, path: str) -> None:
    """A number SQLite cannot store is bad input (422), not a crash (500)."""
    assert client.get(path).status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


@pytest.mark.parametrize("field", ["lecture_id", "shared_stimulus_from_id"])
def test_out_of_range_id_in_a_question_is_a_422(
    client: TestClient, course_id: int, field: str
) -> None:
    """An id SQLite cannot store is refused in a request body too."""
    response = client.post(f"/courses/{course_id}/questions", json={**ONE_CHOICE, field: TOO_BIG})
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


def test_largest_storable_id_is_a_404(client: TestClient) -> None:
    """The top of the range still reaches the database and answers 'not found'."""
    response = client.get(f"/courses/{SQLITE_INT_MAX}")
    assert response.status_code == status.HTTP_404_NOT_FOUND
