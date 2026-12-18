"""Tests for POST /courses/{id}/lectures/import-link, with YouTube faked."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from kitzur_contracts.enums import SpeakerRole

from app.importers.common import MAX_TRANSCRIPT_CHARS, LinkImportError, LinkImportReason
from app.importers.youtube_fetch import Caption
from app.messages import TRANSCRIPT_TOO_LONG
from app.models.lecture import SourceFormat
from app.routers.lecture_links import get_caption_fetcher, get_title_fetcher

LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
TITLE = "שיעור 5: גרפים"


def captions(_: str) -> list[Caption]:
    """Two short caption pieces."""
    return [Caption(0, 3, "שלום לכולם"), Caption(3, 3, "היום נדבר על גרפים")]


def fake_youtube(client: TestClient, fetch: Callable[[str], list[Caption]] = captions) -> list[str]:
    """Replace both YouTube fetchers; return the list of video ids fetched."""
    calls: list[str] = []

    def recording(video: str) -> list[Caption]:
        calls.append(video)
        return fetch(video)

    client.app.dependency_overrides[get_caption_fetcher] = lambda: recording
    client.app.dependency_overrides[get_title_fetcher] = lambda: lambda _: TITLE
    return calls


def post_link(client: TestClient, course_id: int, url: str = LINK) -> Response:
    """Post a link to the import endpoint."""
    return client.post(f"/courses/{course_id}/lectures/import-link", json={"url": url})


def test_link_import_creates_youtube_lecture(client: TestClient, course_id: int) -> None:
    """A captioned video becomes a lecture with its title and segments."""
    fake_youtube(client)
    response = post_link(client, course_id)
    assert response.status_code == 201
    body = response.json()
    assert (body["source_format"], body["title"], body["segment_count"]) == (
        SourceFormat.YOUTUBE,
        TITLE,
        1,
    )
    detail = client.get(f"/lectures/{body['id']}").json()
    assert detail["segments"][0]["text"] == "שלום לכולם היום נדבר על גרפים"
    assert detail["segments"][0]["speaker"] == SpeakerRole.UNKNOWN


def test_link_import_twice_is_409_with_lecture_id(client: TestClient, course_id: int) -> None:
    """Pasting the same video again points to the lecture already imported."""
    fake_youtube(client)
    first = post_link(client, course_id).json()
    again = post_link(client, course_id, "https://youtu.be/dQw4w9WgXcQ")
    assert again.status_code == 409
    assert again.json()["detail"]["lecture_id"] == first["id"]


def test_link_import_invalid_link_is_422_with_reason(client: TestClient, course_id: int) -> None:
    """A link that is not a YouTube video is rejected without fetching anything."""
    calls = fake_youtube(client)
    response = post_link(client, course_id, "https://vimeo.com/123")
    assert response.status_code == 422
    assert response.json()["detail"]["reason"] == LinkImportReason.INVALID_LINK
    assert calls == []


@pytest.mark.parametrize(
    ("reason", "status"),
    [
        (LinkImportReason.NO_CAPTIONS, 422),
        (LinkImportReason.VIDEO_UNAVAILABLE, 422),
        (LinkImportReason.BLOCKED, 503),
        (LinkImportReason.FETCH_FAILED, 502),
    ],
)
def test_link_import_maps_reasons_to_status(
    client: TestClient, course_id: int, reason: LinkImportReason, status: int
) -> None:
    """Each fetch failure has its own status and reason."""

    def failing(_: str) -> list[Caption]:
        raise LinkImportError(reason)

    fake_youtube(client, failing)
    response = post_link(client, course_id)
    assert response.status_code == status
    assert response.json()["detail"]["reason"] == reason


def test_link_import_too_long_is_422(client: TestClient, course_id: int) -> None:
    """Captions past the transcript limit are refused like a too long file."""
    piece = "א" * 1000
    count = MAX_TRANSCRIPT_CHARS // len(piece) + 1
    fake_youtube(client, lambda _: [Caption(i * 60, 2, piece) for i in range(count)])
    response = post_link(client, course_id)
    assert response.status_code == 422
    assert response.json()["detail"] == TRANSCRIPT_TOO_LONG.format(limit=MAX_TRANSCRIPT_CHARS)


def test_link_import_rejects_bad_bodies(client: TestClient, course_id: int) -> None:
    """The body needs a url of reasonable length and nothing else."""
    fake_youtube(client)
    url = f"/courses/{course_id}/lectures/import-link"
    assert client.post(url, json={}).status_code == 422
    assert client.post(url, json={"url": LINK, "extra": 1}).status_code == 422
    assert client.post(url, json={"url": "x" * 3000}).status_code == 422


def test_link_import_unknown_course_is_404(client: TestClient) -> None:
    """The course must exist."""
    fake_youtube(client)
    assert post_link(client, 999).status_code == 404
