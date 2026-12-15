"""Search v2 chunking, vector math, cascade deletes and startup chunk backfill."""

import math

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole
from sqlalchemy import Engine, text
from sqlmodel import Session, select

from app.main import create_app
from app.models.course import Course
from app.models.lecture import Segment
from app.models.search_chunk import LectureChunk
from app.search.chunk import (
    CHUNK_MAX_CHARS,
    CHUNK_OVERLAP_SEGS,
    CHUNK_TARGET_CHARS,
    chunk_segments,
    cosine_similarity,
    pack_vector,
    unpack_vector,
)
from tests.conftest import COURSE
from tests.test_search import add_lecture, engine_of


def _seg(body: str, idx: int = 0) -> Segment:
    """Create one lecturer segment with the given text."""
    return Segment(
        start_sec=10.0 * idx, end_sec=10.0 * idx + 9.0, speaker=SpeakerRole.LECTURER, text=body
    )


def _chunk_rows(engine: Engine, lecture_id: int) -> list[LectureChunk]:
    """Return every stored chunk for a lecture, in chunk order."""
    with Session(engine) as session:
        return list(
            session.exec(
                select(LectureChunk)
                .where(LectureChunk.lecture_id == lecture_id)
                .order_by(LectureChunk.chunk_index)
            )
        )


def test_chunk_segments_empty_returns_empty() -> None:
    """An empty transcript produces zero chunks."""
    assert chunk_segments([]) == []


def test_chunk_segments_respects_bounds_and_overlap() -> None:
    """Adjacent chunks stay within bounds, overlap by one segment, and cover every segment."""
    segments = [_seg(f"seg{i} " + "a" * 240, i) for i in range(8)]

    spans = chunk_segments(segments)

    assert len(spans) > 1
    assert spans[0].start_seg_index == 0
    assert spans[-1].end_seg_index == len(segments) - 1
    for i, span in enumerate(spans):
        assert span.chunk_index == i
        assert span.start_seg_index <= span.end_seg_index
        assert len(span.text) <= CHUNK_MAX_CHARS
        if i + 1 < len(spans):
            # Target reached (or next segment would exceed max) before breaking the chunk.
            next_len = len(span.text) + 1 + len(segments[span.end_seg_index + 1].text)
            assert len(span.text) >= CHUNK_TARGET_CHARS or next_len > CHUNK_MAX_CHARS
            assert spans[i + 1].start_seg_index == span.end_seg_index + 1 - CHUNK_OVERLAP_SEGS


def test_chunk_segments_keeps_single_long_segment_intact() -> None:
    """A segment longer than CHUNK_MAX_CHARS becomes its own chunk without stalling."""
    long_text = "x" * (CHUNK_MAX_CHARS + 350)
    segments = [_seg("intro", 0), _seg(long_text, 1), _seg("outro", 2)]

    spans = chunk_segments(segments)

    assert [(s.start_seg_index, s.end_seg_index) for s in spans] == [(0, 0), (1, 1), (2, 2)]
    assert spans[1].text == long_text


def test_chunks_never_cross_lectures(client: TestClient, course_id: int) -> None:
    """Each lecture builds its own chunks with independent indices and segment ranges."""
    engine = engine_of(client)
    first = add_lecture(engine, course_id, ["alpha one", "alpha two"], title="Lecture A")
    second = add_lecture(engine, course_id, ["beta one", "beta two"], title="Lecture B")

    first_chunks = _chunk_rows(engine, first)
    second_chunks = _chunk_rows(engine, second)

    assert len(first_chunks) == 1
    assert len(second_chunks) == 1
    assert first_chunks[0].lecture_id == first
    assert second_chunks[0].lecture_id == second
    assert first_chunks[0].chunk_index == 0
    assert second_chunks[0].chunk_index == 0
    assert "beta" not in first_chunks[0].text
    assert "alpha" not in second_chunks[0].text


def test_pack_unpack_vector_and_cosine_similarity() -> None:
    """Vectors round-trip through float32 bytes and cosine handles edge cases safely."""
    original = [0.5, -1.25, 0.0, 3.5]
    packed = pack_vector(original)
    assert len(packed) == len(original) * 4
    assert unpack_vector(packed) == pytest.approx(original)

    assert math.isclose(cosine_similarity([1.0, 2.0], [2.0, 4.0]), 1.0, rel_tol=1e-6)
    assert math.isclose(cosine_similarity([1.0, 0.0], [0.0, 1.0]), 0.0, abs_tol=1e-6)
    assert math.isclose(cosine_similarity([1.0, 0.0], [-1.0, 0.0]), -1.0, rel_tol=1e-6)
    assert cosine_similarity([0.0, 0.0], [1.0, 2.0]) == 0.0
    assert cosine_similarity([1.0, 2.0], [1.0]) == 0.0


@pytest.mark.parametrize(
    "bad_vector",
    [[float("nan"), 1.0], [float("inf"), 0.0], [float("-inf"), 0.0], [1e39, 0.0], [-1e39, 1.0]],
)
def test_pack_vector_rejects_non_finite_and_float32_overflow(bad_vector: list[float]) -> None:
    """Packing NaN, infinity or float64 values that overflow float32 raises ValueError."""
    with pytest.raises(ValueError):
        pack_vector(bad_vector)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ([float("nan"), 1.0], [1.0, 1.0]),
        ([float("inf"), 1.0], [1.0, 1.0]),
        ([float("inf"), float("-inf")], [1.0, 1.0]),
        ([1e200, 1e200], [1e200, -1e200]),
    ],
)
def test_cosine_similarity_returns_zero_on_non_finite_inputs(
    a: list[float], b: list[float]
) -> None:
    """Non-finite inputs and float overflows return 0.0 and never NaN."""
    score = cosine_similarity(a, b)
    assert score == 0.0
    assert math.isfinite(score)


def test_representative_uses_word_boundary_for_short_ascii(
    client: TestClient, course_id: int
) -> None:
    """Short ASCII tokens like 'dp' do not substring-match 'endpoint' in dense representative."""
    from app.search.hybrid import SearchContext, _representative
    from app.search.rank import token_pattern
    from tests.fake_ai import SearchAI, fake

    engine = engine_of(client)
    lec = add_lecture(
        engine,
        course_id,
        ["intro segment", "configure the endpoint url", "solving with dp table"],
        title="DP",
    )
    chunk = _chunk_rows(engine, lec)[0]
    ai = fake(SearchAI())
    try:
        with Session(engine) as session:
            ctx = SearchContext(session, ai, course_id, lec, "dp", ("dp",))
            key = _representative(ctx, {}, chunk, {}, (token_pattern("dp"),))
        assert key == (lec, 2)
    finally:
        ai.close()


def test_deleting_lecture_or_course_removes_chunks(client: TestClient, course_id: int) -> None:
    """API delete and SQL ON DELETE CASCADE both remove ``lecturechunk`` rows."""
    engine = engine_of(client)
    lec1 = add_lecture(engine, course_id, ["knapsack lecture"], title="L1")
    lec2 = add_lecture(engine, course_id, ["huffman lecture"], title="L2")
    assert len(_chunk_rows(engine, lec1)) == 1
    assert len(_chunk_rows(engine, lec2)) == 1

    assert client.delete(f"/lectures/{lec1}").status_code == 204
    assert _chunk_rows(engine, lec1) == []
    assert len(_chunk_rows(engine, lec2)) == 1

    assert client.delete(f"/courses/{course_id}").status_code == 204
    assert _chunk_rows(engine, lec2) == []

    # Verify database-level ON DELETE CASCADE works even outside the router helpers.
    other = client.post("/courses", json={**COURSE, "code": "CAS-1"}).json()["id"]
    lec3 = add_lecture(engine, other, ["direct cascade lecture"], title="L3")
    lec4 = add_lecture(engine, other, ["course cascade lecture"], title="L4")
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM lecture WHERE id = :id"), {"id": lec3})
    assert _chunk_rows(engine, lec3) == []
    assert len(_chunk_rows(engine, lec4)) == 1
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM course WHERE id = :id"), {"id": other})
    assert _chunk_rows(engine, lec4) == []


def test_startup_backfills_missing_chunks(db_url: str) -> None:
    """An existing lecture that has FTS rows but no chunks gets chunks on startup."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        engine = engine_of(client)
        with Session(engine) as session:
            course = Course(**COURSE)
            session.add(course)
            session.commit()
            assert course.id is not None
            cid = course.id
        lec = add_lecture(engine, cid, ["graph shortest path"], title="Old")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM lecturechunk WHERE lecture_id = :id"), {"id": lec})
        assert _chunk_rows(engine, lec) == []

    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        chunks = _chunk_rows(engine_of(client), lec)
        assert len(chunks) == 1
        assert chunks[0].embedding is None
        assert "shortest path" in chunks[0].text
