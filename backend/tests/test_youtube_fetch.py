"""Unit tests for the YouTube network calls, with the library and httpx replaced (no network)."""

from dataclasses import dataclass
from xml.etree.ElementTree import ParseError

import httpx
import pytest
import youtube_transcript_api as yta

from app.importers import youtube_fetch
from app.importers.common import LinkImportError, LinkImportReason
from app.importers.youtube_fetch import Caption, fetch_captions, fetch_title, reason_for

VIDEO = "dQw4w9WgXcQ"


@dataclass
class Snippet:
    """Stand-in for the library's FetchedTranscriptSnippet."""

    text: str
    start: float
    duration: float


class Track:
    """Stand-in for a caption track: ``fetch`` returns its snippets."""

    def __init__(self, language: str) -> None:
        """Remember the track's language as its only caption text."""
        self.language = language

    def fetch(self) -> list[Snippet]:
        """Return one snippet naming the language."""
        return [Snippet(self.language, 0.0, 2.0)]


class Tracks:
    """Stand-in for TranscriptList with tracks keyed by language."""

    def __init__(self, languages: list[str]) -> None:
        """Hold one track per language, in YouTube's order."""
        self.tracks = [Track(lang) for lang in languages]

    def __iter__(self):
        """Iterate the tracks in order."""
        return iter(self.tracks)

    def find_transcript(self, codes: tuple[str, ...]) -> Track:
        """Return the first track in the preferred order, like the library."""
        for code in codes:
            for track in self.tracks:
                if track.language == code:
                    return track
        raise yta.NoTranscriptFound(VIDEO, list(codes), None)


def fake_api(monkeypatch: pytest.MonkeyPatch, listing: Tracks | Exception) -> None:
    """Make ``YouTubeTranscriptApi().list`` return ``listing`` or raise it."""

    class Api:
        def __init__(self, http_client: youtube_fetch.Session) -> None:
            assert isinstance(http_client, youtube_fetch.Session)

        def list(self, _: str) -> Tracks:
            if isinstance(listing, Exception):
                raise listing
            return listing

    monkeypatch.setattr(youtube_fetch, "YouTubeTranscriptApi", Api)


@pytest.mark.parametrize(
    ("languages", "picked"),
    [(["en", "iw"], "iw"), (["en", "he"], "he"), (["fr", "en"], "en"), (["fr", "de"], "fr")],
)
def test_fetch_captions_prefers_hebrew_then_english_then_any(
    monkeypatch: pytest.MonkeyPatch, languages: list[str], picked: str
) -> None:
    """Hebrew wins, then English, then the first track YouTube lists."""
    fake_api(monkeypatch, Tracks(languages))
    assert fetch_captions(VIDEO) == [Caption(0.0, 2.0, picked)]


def test_fetch_captions_without_tracks_is_no_captions(monkeypatch: pytest.MonkeyPatch) -> None:
    """A video with no caption track at all is reported as missing captions."""
    fake_api(monkeypatch, Tracks([]))
    with pytest.raises(LinkImportError) as info:
        fetch_captions(VIDEO)
    assert info.value.reason is LinkImportReason.NO_CAPTIONS


def test_fetch_captions_maps_library_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    """A library failure leaves as a LinkImportError with its reason."""
    fake_api(monkeypatch, yta.IpBlocked(VIDEO))
    with pytest.raises(LinkImportError) as info:
        fetch_captions(VIDEO)
    assert info.value.reason is LinkImportReason.BLOCKED


def test_fetch_captions_with_an_empty_reply_is_fetch_failed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A 200 reply without caption XML is a failed fetch, not a server error."""
    fake_api(monkeypatch, Tracks(["he"]))

    def fetch(_: Track) -> list[Snippet]:
        raise ParseError("no element found")

    monkeypatch.setattr(Track, "fetch", fetch)
    with pytest.raises(LinkImportError) as info:
        fetch_captions(VIDEO)
    assert info.value.reason is LinkImportReason.FETCH_FAILED


@pytest.mark.parametrize(
    ("exc", "reason"),
    [
        (yta.RequestBlocked(VIDEO), LinkImportReason.BLOCKED),
        (yta.IpBlocked(VIDEO), LinkImportReason.BLOCKED),
        (yta.TranscriptsDisabled(VIDEO), LinkImportReason.NO_CAPTIONS),
        (yta.NoTranscriptFound(VIDEO, ["he"], None), LinkImportReason.NO_CAPTIONS),
        (yta.VideoUnavailable(VIDEO), LinkImportReason.VIDEO_UNAVAILABLE),
        (yta.VideoUnplayable(VIDEO, None, []), LinkImportReason.VIDEO_UNAVAILABLE),
        (yta.AgeRestricted(VIDEO), LinkImportReason.VIDEO_UNAVAILABLE),
        (yta.InvalidVideoId(VIDEO), LinkImportReason.VIDEO_UNAVAILABLE),
        (yta.YouTubeRequestFailed(VIDEO, OSError("down")), LinkImportReason.FETCH_FAILED),
        (OSError("down"), LinkImportReason.FETCH_FAILED),
    ],
)
def test_reason_for_maps_library_errors(exc: Exception, reason: LinkImportReason) -> None:
    """Each library failure maps to the reason the user is shown."""
    assert reason_for(exc) is reason


@pytest.mark.parametrize(
    ("reply", "title"),
    [
        (httpx.Response(200, json={"title": "שיעור 3"}), "שיעור 3"),
        (httpx.Response(404, text="Not Found"), None),
        (httpx.Response(200, text="<html>"), None),
        (httpx.ConnectTimeout("slow"), None),
    ],
)
def test_fetch_title_reads_oembed_or_gives_none(
    monkeypatch: pytest.MonkeyPatch, reply: httpx.Response | Exception, title: str | None
) -> None:
    """The oEmbed title is read; any failure gives None instead of an error."""

    def get(url: str, **_: object) -> httpx.Response:
        if isinstance(reply, Exception):
            raise reply
        reply.request = httpx.Request("GET", url)
        return reply

    monkeypatch.setattr(httpx, "get", get)
    assert fetch_title(VIDEO) == title


def test_captions_session_gives_every_request_a_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    """A hung YouTube call cannot hold the request worker past ``CAPTIONS_TIMEOUT_SEC``."""
    seen: dict[str, object] = {}

    def record(_self: object, _method: str, _url: str, **kwargs: object) -> None:
        """Record the request options instead of sending it."""
        seen.update(kwargs)

    monkeypatch.setattr(youtube_fetch.Session, "request", record)
    youtube_fetch._TimeoutSession().request("GET", "https://example.invalid")
    assert seen["timeout"] == youtube_fetch.CAPTIONS_TIMEOUT_SEC
