"""Reading the video id out of a pasted YouTube link."""

import re
from urllib.parse import parse_qs, urlparse

from app.importers.common import LinkImportError, LinkImportReason

VIDEO_ID_LENGTH = 11
VIDEO_ID_CHARS = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")
WATCH_HOSTS = frozenset({"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"})
SHORT_HOSTS = frozenset({"youtu.be", "www.youtu.be"})
WATCH_PATH = "/watch"
VIDEO_QUERY_PARAM = "v"
# Paths of the form /<prefix>/<id> that point at one video.
VIDEO_PATH_PREFIXES = frozenset({"shorts", "embed", "live", "v"})
PREFIXED_PATH_PARTS = 2
# Only at the start: a link may carry another link in its query.
SCHEME = re.compile(r"[a-z][a-z\d+.-]*://", re.IGNORECASE)
DEFAULT_SCHEME = "https://"


def video_id(url: str) -> str:
    """Extract the video id from any common YouTube link form.

    Args:
        url: Link as pasted, with or without the scheme.

    Returns:
        The 11 character video id.

    Raises:
        LinkImportError: INVALID_LINK when the link is not a single YouTube video.
    """
    text = url.strip()
    if not SCHEME.match(text):
        text = DEFAULT_SCHEME + text
    try:
        parsed = urlparse(text)
    except ValueError as exc:
        # A malformed authority such as "http://[bad" cannot name any video.
        raise LinkImportError(LinkImportReason.INVALID_LINK) from exc
    host = (parsed.hostname or "").lower()
    parts = [p for p in parsed.path.split("/") if p]

    candidate = ""
    if host in SHORT_HOSTS and len(parts) == 1:
        candidate = parts[0]
    elif host in WATCH_HOSTS and parsed.path.rstrip("/") == WATCH_PATH:
        candidate = parse_qs(parsed.query).get(VIDEO_QUERY_PARAM, [""])[0]
    elif (
        host in WATCH_HOSTS
        and len(parts) == PREFIXED_PATH_PARTS
        and parts[0] in VIDEO_PATH_PREFIXES
    ):
        candidate = parts[1]

    if len(candidate) != VIDEO_ID_LENGTH or not set(candidate) <= VIDEO_ID_CHARS:
        raise LinkImportError(LinkImportReason.INVALID_LINK)
    return candidate
