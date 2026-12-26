"""Unit tests for the YouTube link importer: link parsing, caption joining and titles."""

import pytest
from kitzur_contracts.enums import SpeakerRole

from app.importers.common import LinkImportError, LinkImportReason
from app.importers.youtube import import_youtube, join_captions
from app.importers.youtube_fetch import Caption
from app.importers.youtube_url import video_id

VIDEO = "dQw4w9WgXcQ"
CAPTION_SEC = 4
CAPTION_COUNT = 17


@pytest.mark.parametrize(
    "url",
    [
        f"https://www.youtube.com/watch?v={VIDEO}&t=120s",
        f"https://www.youtube.com/watch?list=PL1&v={VIDEO}",
        f"https://youtu.be/{VIDEO}?si=x",
        f"https://m.youtube.com/watch?v={VIDEO}",
        f"https://music.youtube.com/watch?v={VIDEO}",
        f"https://www.youtube.com/shorts/{VIDEO}",
        f"https://www.youtube.com/embed/{VIDEO}",
        f"https://www.youtube.com/live/{VIDEO}",
        f"  youtube.com/watch?v={VIDEO}  ",
        f"youtube.com/watch?v={VIDEO}&u=https://x.y",
        f"https://www.youtube.com/watch/?v={VIDEO}",
    ],
)
def test_video_id_accepts_known_forms(url: str) -> None:
    """Every common YouTube link form resolves to the video id."""
    assert video_id(url) == VIDEO


@pytest.mark.parametrize(
    "url",
    [
        "https://vimeo.com/123",
        "https://www.youtube.com/playlist?list=PL1",
        "https://www.youtube.com/@channel",
        "not a url",
        "http://[bad",
        "https://youtu.be/short",
        f"https://evil.com/watch?v={VIDEO}",
        f"https://youtube.com.evil.com/watch?v={VIDEO}",
        "",
    ],
)
def test_video_id_rejects_other_links(url: str) -> None:
    """Links that are not a single YouTube video are rejected before any fetch."""
    with pytest.raises(LinkImportError) as info:
        video_id(url)
    assert info.value.reason is LinkImportReason.INVALID_LINK


def captions() -> list[Caption]:
    """Seventeen 4 second caption pieces, numbered in their text."""
    return [Caption(i * CAPTION_SEC, CAPTION_SEC, f"קטע {i}") for i in range(CAPTION_COUNT)]


def test_join_captions_groups_into_30_second_blocks() -> None:
    """Short caption pieces become blocks spanning at most 30 seconds."""
    blocks = join_captions(captions())
    assert [b.start_sec for b in blocks] == [0, 32, 64]
    assert blocks[0].end_sec == 32
    assert blocks[0].text == " ".join(f"קטע {i}" for i in range(8))
    assert all(b.name is None for b in blocks)


def test_join_captions_skips_empty_pieces() -> None:
    """Blank caption pieces add nothing to a block."""
    blocks = join_captions([Caption(0, 2, "שלום"), Caption(2, 2, "  "), Caption(4, 2, "עולם")])
    assert [b.text for b in blocks] == ["שלום עולם"]


def test_import_youtube_uses_title_and_fallback() -> None:
    """The video title is used when found, otherwise a title from the video id."""
    named = import_youtube(f"https://youtu.be/{VIDEO}", lambda _: captions(), lambda _: "שיעור 3")
    assert named.title == "שיעור 3"
    assert {s.speaker for s in named.segments} == {SpeakerRole.UNKNOWN}
    assert named.duration_sec == CAPTION_COUNT * CAPTION_SEC

    untitled = import_youtube(f"https://youtu.be/{VIDEO}", lambda _: captions(), lambda _: None)
    assert untitled.title == f"YouTube {VIDEO}"

    blank = import_youtube(f"https://youtu.be/{VIDEO}", lambda _: captions(), lambda _: "  ")
    assert blank.title == f"YouTube {VIDEO}"


def test_import_youtube_without_captions_is_no_captions() -> None:
    """An empty caption track is reported as missing captions."""
    with pytest.raises(LinkImportError) as info:
        import_youtube(f"https://youtu.be/{VIDEO}", lambda _: [], lambda _: None)
    assert info.value.reason is LinkImportReason.NO_CAPTIONS
