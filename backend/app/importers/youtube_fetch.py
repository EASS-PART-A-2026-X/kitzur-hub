"""Network calls to YouTube: the caption track and the title of a video.

Captions come from ``youtube-transcript-api`` (no API key, unofficial). It only works for videos
with captions, and YouTube blocks most cloud and datacenter IPs. Callers receive these functions
as dependencies so tests never touch the network.
"""

from collections.abc import Callable
from dataclasses import dataclass
from xml.etree.ElementTree import ParseError

import httpx
from pydantic import BaseModel, ValidationError
from requests import Response, Session
from youtube_transcript_api import (
    AgeRestricted,
    InvalidVideoId,
    NoTranscriptFound,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeTranscriptApi,
    YouTubeTranscriptApiException,
)

from app.importers.common import LinkImportError, LinkImportReason

# Hebrew first (YouTube still lists many Hebrew tracks under the legacy code "iw"), then English.
HEBREW = "he"
HEBREW_LEGACY = "iw"
ENGLISH = "en"
CAPTION_LANGUAGES = (HEBREW, HEBREW_LEGACY, ENGLISH)

OEMBED_URL = "https://www.youtube.com/oembed"
WATCH_URL = "https://www.youtube.com/watch?v={video_id}"
OEMBED_FORMAT = "json"
# The title is a nicety: give up quickly and fall back to the video id.
TITLE_TIMEOUT_SEC = 5
# Captions run in a request worker thread; a hung YouTube call must not hold it for long.
CAPTIONS_TIMEOUT_SEC = 20


class _TimeoutSession(Session):
    """A ``requests`` session that gives every request a timeout unless the caller set one."""

    def request(self, method: str, url: str, **kwargs: object) -> Response:
        """Send the request with ``CAPTIONS_TIMEOUT_SEC`` as its default timeout."""
        kwargs.setdefault("timeout", CAPTIONS_TIMEOUT_SEC)
        return super().request(method, url, **kwargs)


# Checked in order: RequestBlocked first, because IpBlocked is one of its subclasses.
REASONS: tuple[tuple[tuple[type[Exception], ...], LinkImportReason], ...] = (
    ((RequestBlocked,), LinkImportReason.BLOCKED),
    ((TranscriptsDisabled, NoTranscriptFound), LinkImportReason.NO_CAPTIONS),
    (
        (VideoUnavailable, VideoUnplayable, AgeRestricted, InvalidVideoId),
        LinkImportReason.VIDEO_UNAVAILABLE,
    ),
)


@dataclass
class Caption:
    """One caption piece as YouTube serves it."""

    start_sec: float
    duration_sec: float
    text: str


type CaptionFetcher = Callable[[str], list[Caption]]
type TitleFetcher = Callable[[str], str | None]


class OEmbed(BaseModel):
    """The part of YouTube's oEmbed reply that is used."""

    title: str


def reason_for(exc: Exception) -> LinkImportReason:
    """Map a fetch failure to the reason shown to the user.

    Args:
        exc: Exception raised while fetching captions.

    Returns:
        The matching reason; anything unknown is a failed fetch.
    """
    for kinds, reason in REASONS:
        if isinstance(exc, kinds):
            return reason
    return LinkImportReason.FETCH_FAILED


def fetch_captions(video: str) -> list[Caption]:
    """Fetch the best caption track of a video from YouTube.

    Developer note: ``find_transcript`` prefers manual over generated captions within one
    language, and languages in the order given. A lecture with captions only in another
    language still imports, using the first track YouTube lists.

    Args:
        video: Video id.

    Returns:
        Caption pieces in order.

    Raises:
        LinkImportError: With the reason from ``reason_for``.
    """
    try:
        tracks = YouTubeTranscriptApi(http_client=_TimeoutSession()).list(video)
        try:
            track = tracks.find_transcript(CAPTION_LANGUAGES)
        except NoTranscriptFound:
            track = next(iter(tracks), None)
        if track is None:
            raise LinkImportError(LinkImportReason.NO_CAPTIONS)
        return [Caption(s.start, s.duration, s.text) for s in track.fetch()]
    except (YouTubeTranscriptApiException, OSError, ParseError) as exc:
        # ParseError: a 200 reply whose body is empty or not caption XML.
        raise LinkImportError(reason_for(exc)) from exc


def fetch_title(video: str) -> str | None:
    """Read the video title from YouTube's public oEmbed endpoint.

    Args:
        video: Video id.

    Returns:
        The title, or None when it could not be read.
    """
    try:
        reply = httpx.get(
            OEMBED_URL,
            params={"url": WATCH_URL.format(video_id=video), "format": OEMBED_FORMAT},
            timeout=TITLE_TIMEOUT_SEC,
        )
        reply.raise_for_status()
        return OEmbed.model_validate_json(reply.content).title
    except httpx.HTTPError, ValidationError:
        return None
