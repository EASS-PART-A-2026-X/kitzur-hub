"""Ids and offsets beyond SQLite's integer range are refused as input, never a 500."""

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from app.deps import SQLITE_INT_MAX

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
)


@pytest.mark.parametrize("path", PATHS)
def test_out_of_range_id_is_a_422(client: TestClient, path: str) -> None:
    """A number SQLite cannot store is bad input (422), not a crash (500)."""
    assert client.get(path).status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


def test_largest_storable_id_is_a_404(client: TestClient) -> None:
    """The top of the range still reaches the database and answers 'not found'."""
    response = client.get(f"/courses/{SQLITE_INT_MAX}")
    assert response.status_code == status.HTTP_404_NOT_FOUND
