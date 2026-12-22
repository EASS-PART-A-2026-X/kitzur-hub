"""FTS5 trigram retrieval: Hebrew prefixes, ranking, short-token fallback, windowing, sync."""

import hashlib
from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole
from sqlalchemy import Engine, text
from sqlmodel import Session

from app.main import create_app
from app.models.course import Course
from app.models.lecture import Lecture, Segment, SourceFormat
from app.search.excerpt import format_time
from app.search.index import index_lecture
from app.search.retrieve import search_segments
from app.search.tokenize import bare_forms, tokenize
from tests.conftest import COURSE


def engine_of(client: TestClient) -> Engine:
    """Return the app's database engine.

    Args:
        client: App test client.

    Returns:
        The engine created during lifespan startup.
    """
    assert isinstance(client.app, FastAPI)
    return client.app.state.services.engine


def add_lecture(
    engine: Engine, course_id: int, texts: list[str], *, title: str = "שיעור", index: bool = True
) -> int:
    """Store a lecture with one lecturer segment per text, one minute apart.

    Args:
        engine: Database engine.
        course_id: Parent course.
        texts: Segment texts.
        title: Lecture title.
        index: Also write its search index rows.

    Returns:
        The new lecture id.
    """
    segments = [
        Segment(start_sec=60.0 * i, end_sec=60.0 * i + 50, speaker=SpeakerRole.LECTURER, text=t)
        for i, t in enumerate(texts)
    ]
    with Session(engine) as session:
        lecture = Lecture(
            title=title,
            course_id=course_id,
            source_format=SourceFormat.TEXT,
            segments=segments,
            duration_sec=60.0 * len(texts),
            sha256=hashlib.sha256((title + "".join(texts)).encode()).hexdigest(),
            created_at=datetime.now(UTC),
        )
        session.add(lecture)
        session.flush()
        if index:
            index_lecture(session, lecture)
        session.commit()
        assert lecture.id is not None
        return lecture.id


def search(engine: Engine, course_id: int, query: str, **kwargs: int) -> list[tuple[int, int]]:
    """Run a search and return ``(lecture_id, seg_index)`` per hit.

    Args:
        engine: Database engine.
        course_id: Course to search in.
        query: Question.
        **kwargs: Extra ``search_segments`` options.

    Returns:
        Hits in rank order.
    """
    with Session(engine) as session:
        return [
            (h.lecture_id, h.seg_index)
            for h in search_segments(session, course_id, query, **kwargs)
        ]


def index_rows(engine: Engine, lecture_id: int) -> int:
    """Count a lecture's rows in ``segment_fts``.

    Args:
        engine: Database engine.
        lecture_id: Lecture id.

    Returns:
        Number of indexed segments.
    """
    with engine.connect() as conn:
        sql = text("SELECT count(*) FROM segment_fts WHERE lecture_id = :id")
        return conn.execute(sql, {"id": lecture_id}).scalar_one()


def test_trigram_matches_hebrew_prefixes_and_plurals(client: TestClient, course_id: int) -> None:
    """Searching a bare word finds it with a prefix letter and with a plural suffix."""
    engine = engine_of(client)
    lec = add_lecture(
        engine, course_id, ["היום נעבוד בדוקר על המחשב", "שיעור על גיט", "כמה דוקרים רצים"]
    )

    assert sorted(search(engine, course_id, "מה זה דוקר?")) == [(lec, 0), (lec, 2)]


@pytest.mark.parametrize(
    "query", ["מה זה הנגזרת?", "מה קורה בנגזרת?", "מה קרה לנגזרת", "אמרו שנגזרת", "ומה עם הנגזרת?"]
)
def test_prefixed_question_word_finds_the_bare_word(
    client: TestClient, course_id: int, query: str
) -> None:
    """A question word with an attached prefix letter finds the word without it."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["שיעור על גיט", "נגזרת היא קצב השינוי של פונקציה"])

    assert search(engine, course_id, query) == [(lec, 1)]


def test_exact_word_ranks_above_its_bare_form(client: TestClient, course_id: int) -> None:
    """The word as typed wins, even in a long segment against short ones with the bare word."""
    engine = engine_of(client)
    long_exact = "היום נדבר על הנגזרת " + "ועוד כמה דברים אחרים " * 20
    lec = add_lecture(
        engine, course_id, ["נגזרת", "נגזרת ועוד נגזרת", long_exact, "שיעור על גיט", "עוד גיט"]
    )

    hits = search(engine, course_id, "מה זה הנגזרת?")
    assert hits[0] == (lec, 2)
    assert sorted(hits) == [(lec, 0), (lec, 1), (lec, 2)]


def test_unmatched_prefixed_word_counts_next_to_a_common_word(
    client: TestClient, course_id: int
) -> None:
    """The bare form of a word found nowhere ranks with the other words, not after them."""
    engine = engine_of(client)
    common = [f"פונקציה מספר {n}" for n in range(8)]
    lec = add_lecture(engine, course_id, [*common, "נגזרת היא קצב השינוי", "שיעור על גיט"])

    assert search(engine, course_id, "איך הנגזרת קשורה לכל פונקציה?")[0] == (lec, 8)


def test_bare_form_never_displaces_a_full_page_of_exact_matches(
    client: TestClient, course_id: int
) -> None:
    """A stripped letter that was no prefix adds nothing once the word itself fills the results."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, [*["שלום לכולם"] * 5, "לום", "חלומות", "גיט"])

    hits = search(engine, course_id, "שלום")
    assert sorted(hits) == [(lec, n) for n in range(5)]


def test_bare_forms_skip_short_words_and_stop_words() -> None:
    """Only a word of four letters or more loses a prefix, and never down to a stop word."""
    assert bare_forms(["הנגזרת", "בגב", "docker", "שאבל", "הגרף", "גרף"]) == ["נגזרת"]


def test_stop_words_are_dropped_and_more_matched_words_rank_first(
    client: TestClient, course_id: int
) -> None:
    """An OR query still returns partial matches, ranked below segments matching more words."""
    assert tokenize("מה זה Docker של Compose, ו-Docker?") == ["docker", "compose", "ו"]
    assert tokenize("מה זה?") == []

    engine = engine_of(client)
    lec = add_lecture(
        engine,
        course_id,
        ["רק Docker פה", "שיעור על גיט", "Docker Compose מריץ כמה שירותים"],
    )

    assert search(engine, course_id, "מה זה Docker Compose?") == [(lec, 2), (lec, 0)]
    assert search(engine, course_id, "מה זה?") == []


def test_short_tokens_fall_back_to_a_substring_scan(client: TestClient, course_id: int) -> None:
    """Two-letter terms like AI and PR cannot use the trigram index but are still found."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["עבודה עם ai כל יום", "פותחים PR בגיטהאב", "שיעור רגיל"])

    assert search(engine, course_id, "מה זה AI?") == [(lec, 0)]
    assert search(engine, course_id, "איך פותחים pr") == [(lec, 1)]


def test_short_latin_tokens_match_whole_words_only(client: TestClient, course_id: int) -> None:
    """AI matches the word AI, not the letters inside "said again"."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["he said again", "עובדים עם AI"])

    assert search(engine, course_id, "AI") == [(lec, 1)]


def test_short_tokens_are_not_dropped_when_longer_words_also_match(
    client: TestClient, course_id: int
) -> None:
    """A 2-char term like AI still ranks first even when longer filler words hit FTS5."""
    engine = engine_of(client)
    lec = add_lecture(
        engine,
        course_id,
        [
            "המרצה אמר שלום",
            "המרצה אמר משהו על האמריקאי",
            "בקורס הזה עובדים עם AI בכל תרגיל",
        ],
    )

    hits = search(engine, course_id, "מה המרצה אמר על AI בקורס?")
    assert hits[0] == (lec, 2)


def test_short_hebrew_words_never_outrank_the_topic(client: TestClient, course_id: int) -> None:
    """A 2-letter Hebrew word is filler: it neither matches inside words nor jumps the ranking."""
    engine = engine_of(client)
    lec = add_lecture(
        engine,
        course_id,
        ["שמעתם על משמעות המילה", "רקורסיה היא פונקציה שקוראת לעצמה", "עוד על רקורסיה"],
    )

    hits = search(engine, course_id, "מה אמרו שם על רקורסיה")
    assert sorted(hits[:2]) == [(lec, 1), (lec, 2)]
    assert (lec, 0) not in hits


def test_short_hebrew_scan_needs_a_whole_word(client: TestClient, course_id: int) -> None:
    """With no trigram hit, a 2-letter Hebrew word matches a word, with one prefix at most."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["סוכן גב", "בגב שלו", "מגבלה"])

    assert sorted(search(engine, course_id, "גב")) == [(lec, 0), (lec, 1)]


def test_window_centers_on_the_rare_word_not_the_filler(client: TestClient, course_id: int) -> None:
    """A long segment is cut around the topic word even when filler words come first."""
    engine = engine_of(client)
    filler = ["המרצה אמר שלום לכולם"] * 6
    long_text = "המרצה אמר " + "מילה " * 450 + "רקורסיה היא הנושא"
    add_lecture(engine, course_id, [*filler, long_text])

    with Session(engine) as session:
        hits = search_segments(session, course_id, "מה המרצה אמר על רקורסיה?")

    windowed = next(h for h in hits if h.seg_index == 6)
    assert "רקורסיה" in windowed.excerpt
    assert windowed.excerpt.startswith("...")


def test_geresh_and_gershayim_stay_inside_hebrew_words(client: TestClient, course_id: int) -> None:
    """צ'אט and מנכ"ל are single tokens, so they match their segment, not 2-letter junk."""
    assert tokenize("מה זה צ'אט של מנכ\"ל?") == ["צ'אט", 'מנכ"ל']

    engine = engine_of(client)
    lec = add_lecture(
        engine, course_id, ["פתחנו צ'אט עם המודל", "אט אט מתקדמים", 'המנכ"ל הודיע', "ל כל"]
    )

    assert search(engine, course_id, "צ'אט") == [(lec, 0)]
    assert search(engine, course_id, 'מנכ"ל') == [(lec, 2)]


def test_search_is_scoped_to_course_and_lecture(client: TestClient, course_id: int) -> None:
    """Hits never leave the course, and a lecture filter narrows them to that lecture."""
    engine = engine_of(client)
    other_course = client.post("/courses", json={**COURSE, "code": "OTHER"}).json()["id"]
    first = add_lecture(engine, course_id, ["קוברנטיס מנהל קונטיינרים"], title="א")
    second = add_lecture(engine, course_id, ["עוד על קוברנטיס"], title="ב")
    add_lecture(engine, other_course, ["קוברנטיס בקורס אחר"], title="ג")

    assert sorted(search(engine, course_id, "קוברנטיס")) == [(first, 0), (second, 0)]
    assert search(engine, course_id, "קוברנטיס", lecture_id=second) == [(second, 0)]
    assert search(engine, course_id, "AI", lecture_id=second) == []


def test_long_segments_are_windowed_and_the_total_is_capped(
    client: TestClient, course_id: int
) -> None:
    """Excerpts center on the match, at most 5 segments and 4,500 characters are sent."""
    engine = engine_of(client)
    long_text = "מילה " * 300 + "קוברנטיס" + " מילה" * 300
    add_lecture(engine, course_id, [long_text] * 8)

    with Session(engine) as session:
        hits = search_segments(session, course_id, "קוברנטיס")

    assert len(hits) == 5
    assert sum(len(h.excerpt) for h in hits) <= 4500
    first = hits[0].excerpt
    assert "קוברנטיס" in first
    assert first.startswith("...")
    assert first.endswith("...")
    assert len(first) <= 400 + 500 + 6
    assert hits[0].start_sec == 60.0 * hits[0].seg_index
    assert hits[0].speaker is SpeakerRole.LECTURER


def test_short_segments_are_sent_whole(client: TestClient, course_id: int) -> None:
    """A segment under the window threshold is not trimmed."""
    engine = engine_of(client)
    add_lecture(engine, course_id, ["Docker מריץ קונטיינרים"])

    with Session(engine) as session:
        (hit,) = search_segments(session, course_id, "docker")

    assert hit.excerpt == "Docker מריץ קונטיינרים"
    assert hit.lecture_title == "שיעור"


def test_format_time() -> None:
    """Short recordings use MM:SS, long ones H:MM:SS."""
    assert format_time(0) == "00:00"
    assert format_time(754.9) == "12:34"
    assert format_time(3725) == "1:02:05"


def test_index_follows_import_and_deletes(client: TestClient, course_id: int) -> None:
    """Import indexes a lecture; deleting the lecture or its course removes its rows."""
    engine = engine_of(client)
    upload = client.post(
        f"/courses/{course_id}/lectures/import",
        files={"file": ("l.txt", "היום נלמד על דוקר וקונטיינרים.".encode())},
    )
    assert upload.status_code == 201
    imported = upload.json()["id"]
    assert search(engine, course_id, "דוקר") == [(imported, 0)]

    assert client.delete(f"/lectures/{imported}").status_code == 204
    assert index_rows(engine, imported) == 0

    kept = add_lecture(engine, course_id, ["עוד שיעור על דוקר"])
    assert client.delete(f"/courses/{course_id}").status_code == 204
    assert index_rows(engine, kept) == 0


def test_startup_backfills_unindexed_lectures(db_url: str) -> None:
    """A database from before the index existed is indexed on the next startup."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        engine = engine_of(client)
        with Session(engine) as session:
            course = Course(**COURSE)
            session.add(course)
            session.commit()
            assert course.id is not None
            course_id = course.id
        lecture = add_lecture(engine, course_id, ["שיעור על דוקר"], index=False)
        assert index_rows(engine, lecture) == 0

    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        assert index_rows(engine_of(client), lecture) == 1
        assert search(engine_of(client), course_id, "דוקר") == [(lecture, 0)]
