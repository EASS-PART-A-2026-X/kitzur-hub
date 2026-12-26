"""Search across spellings: niqqud, quote variants, symbol terms and excerpts of marked text."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session, select

from app.main import create_app
from app.models.course import Course
from app.models.search_chunk import LectureChunk
from app.search.excerpt import window
from app.search.retrieve import WINDOW_THRESHOLD, search_segments
from app.search.tokenize import tokenize
from tests.app_helpers import add_lecture, engine_of, search
from tests.conftest import COURSE

GERSHAYIM = "\u05f4"
PATAH = "\u05b7"


@pytest.mark.parametrize(
    ("stored", "query"),
    [
        ('פגישה עם המנכ"ל', f"מנכ{GERSHAYIM}ל"),
        (f"פגישה עם המנכ{GERSHAYIM}ל", 'מנכ"ל'),
        ("פתחנו צ'אט", "צ\u2019אט"),
        ("בעיית התרמיל", f"ת{PATAH}רמיל"),
        (f"בעיית הת{PATAH}רמיל", "תרמיל"),
        (f"סוכן ג{PATAH}ב", "גב"),
    ],
)
def test_marks_and_quote_variants_match_and_the_excerpt_stays_original(
    client: TestClient, course_id: int, stored: str, query: str
) -> None:
    """Either side may carry niqqud or typographic quotes; the excerpt is the stored text."""
    engine = engine_of(client)
    add_lecture(engine, course_id, ["שיעור על גיט", stored])

    with Session(engine) as session:
        hits = search_segments(session, course_id, query)

    assert [(h.seg_index, h.excerpt) for h in hits] == [(1, stored)]


@pytest.mark.parametrize("query", ["מה זה C++?", "מה זה C#?", "למה זה O(n)?", "זה O(log(n))?"])
def test_symbol_terms_are_found(client: TestClient, course_id: int, query: str) -> None:
    """Terms made of one letter and symbols find the segment that holds them."""
    engine = engine_of(client)
    texts = ["קורס C", "כתבנו ב-C++", "כתבנו ב-C#", "רץ ב-O(n)", "רץ ב-O(log(n))"]
    lec = add_lecture(engine, course_id, texts)
    term = tokenize(query)[0]

    hits = search(engine, course_id, query)

    assert hits[0] == (lec, next(i for i, t in enumerate(texts) if term in t.lower()))


def test_excerpt_centers_on_whole_words_as_ranking_does() -> None:
    """The query "AI" centers on the word, not on the letters inside "container"."""
    body = "container " * 100 + "and then AI helps"

    assert "AI helps" in window(body, ["ai"], WINDOW_THRESHOLD)


def test_excerpt_centers_on_a_longer_form_of_the_word() -> None:
    """A word the trigram index found inside a longer one still centers the excerpt."""
    body = "filler " * 200 + "containers here"

    assert "containers here" in window(body, ["container"], WINDOW_THRESHOLD)


def test_excerpt_of_text_with_niqqud_is_a_verbatim_slice() -> None:
    """Positions found in the normalized text point at the right place in the original."""
    body = f"מ{PATAH}ילה " * 300 + f"ר{PATAH}קורסיה בסוף"

    excerpt = window(body, ["רקורסיה"], WINDOW_THRESHOLD)

    assert f"ר{PATAH}קורסיה בסוף" in excerpt
    assert excerpt.strip(".") in body


def test_startup_rewrites_rows_in_the_old_spelling_and_keeps_embeddings(db_url: str) -> None:
    """Rows indexed before normalization match again, without paying for new embeddings."""
    stored = f"המנכ{GERSHAYIM}ל הודיע"
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        engine = engine_of(client)
        with Session(engine) as session:
            course = Course(**COURSE)
            session.add(course)
            session.commit()
            course_id = course.id
        assert course_id is not None
        lec = add_lecture(engine, course_id, [stored])
        with engine.begin() as conn:
            conn.execute(text("UPDATE segment_fts SET text = :t"), {"t": stored})
            conn.execute(text("UPDATE lecturechunk SET embedding = x'00', embedding_model = 'm'"))

    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        engine = engine_of(client)
        assert search(engine, course_id, 'מנכ"ל') == [(lec, 0)]
        with engine.connect() as conn:
            rows = conn.execute(text("SELECT text, seg_index FROM segment_fts")).all()
        assert rows == [('המנכ"ל הודיע', 0)]
        with Session(engine) as session:
            chunk = session.exec(select(LectureChunk)).one()
            assert (chunk.embedding, chunk.text) == (b"\x00", stored)
