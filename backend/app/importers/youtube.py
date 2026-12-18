"""Importer for a YouTube video link: the video's captions become a transcript.

Captions have no speaker names, so every segment is stored as an unknown speaker.
"""

from app.importers.common import (
    LinkImportError,
    LinkImportReason,
    NormalizedTranscript,
    RawSegment,
    RawTranscript,
)
from app.importers.normalize import MERGE_MAX_CHARS, normalize
from app.importers.parsing import clean
from app.importers.youtube_fetch import Caption, CaptionFetcher, TitleFetcher
from app.importers.youtube_url import video_id

# Caption pieces are 2 to 5 seconds long. Joining them into blocks of about half a minute keeps
# the transcript readable and citations precise enough to jump to.
JOIN_WINDOW_SEC = 30
FALLBACK_TITLE = "YouTube {video_id}"


def join_captions(captions: list[Caption]) -> list[RawSegment]:
    """Join consecutive caption pieces into blocks of about half a minute.

    Developer note: the shared ``merge`` never joins blocks without a speaker, and changing
    it would change the hash of lectures already imported, so captions are joined here.

    Args:
        captions: Caption pieces in order.

    Returns:
        Blocks without a speaker name.
    """
    blocks: list[RawSegment] = []
    for cap in captions:
        text = clean(cap.text)
        if not text:
            continue
        end = cap.start_sec + cap.duration_sec
        last = blocks[-1] if blocks else None
        if (
            last is not None
            and cap.start_sec - last.start_sec < JOIN_WINDOW_SEC
            and len(last.text) + len(text) + 1 <= MERGE_MAX_CHARS
        ):
            last.text = f"{last.text} {text}"
            last.end_sec = max(last.end_sec, end)
        else:
            blocks.append(RawSegment(cap.start_sec, end, None, text))
    return blocks


def import_youtube(url: str, fetch: CaptionFetcher, title: TitleFetcher) -> NormalizedTranscript:
    """Turn a YouTube link into a normalized transcript.

    Args:
        url: Link as pasted.
        fetch: Returns the caption pieces of a video id.
        title: Returns the title of a video id, or None.

    Returns:
        The normalized transcript.

    Raises:
        LinkImportError: Invalid link, or the fetch failed.
        TranscriptError: The captions are too long.
    """
    video = video_id(url)
    blocks = join_captions(fetch(video))
    if not blocks:
        raise LinkImportError(LinkImportReason.NO_CAPTIONS)
    # A blank title would leave the lecture without one; the video id always names it.
    name = clean(title(video) or "") or FALLBACK_TITLE.format(video_id=video)
    return normalize(RawTranscript(segments=blocks, title=name))
