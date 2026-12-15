"""Search v2 retrieval: bilingual boost, dense + RRF, lazy backfill, reranker, fault tolerance."""

import httpx
import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import EMBED_BATCH_MAX
from sqlalchemy import inspect as sa_inspect
from sqlalchemy import update
from sqlmodel import Session, col, select

from app.ai_client import AIClient, AIServiceBadOutput
from app.models.lecture import Lecture
from app.models.search_chunk import LectureChunk
from app.search.bilingual import expand
from app.search.chunk import CHUNK_MAX_CHARS, pack_vector, unpack_vector
from app.search.embeddings import embed_missing_chunks
from app.search.hybrid import RERANK_MIN_SCORE, SearchContext, _rerank
from app.search.retrieve import search_segments
from app.search.tokenize import tokenize
from tests.conftest import COURSE
from tests.fake_ai import SearchAI, fake, refused, use_ai
from tests.test_search import add_lecture, engine_of


def _run(
    client: TestClient,
    course_id: int,
    query: str,
    *,
    lecture_id: int | None = None,
    ai: AIClient | None = None,
) -> list[tuple[int, int]]:
    """Run ``search_segments`` and return ``(lecture_id, seg_index)`` pairs."""
    with Session(engine_of(client)) as session:
        hits = search_segments(session, course_id, query, lecture_id=lecture_id, ai_client=ai)
    return [(h.lecture_id, h.seg_index) for h in hits]


def test_bilingual_hebrew_and_english_cross_retrieval(client: TestClient, course_id: int) -> None:
    """Hebrew queries find English-only terms (including prefixes) and English finds Hebrew."""
    engine = engine_of(client)
    english_lec = add_lecture(
        engine,
        course_id,
        [
            "Today we solve the 0/1 knapsack problem with a table.",
            "Kruskal finds an MST by sorting edges.",
            "Office hours are on Tuesday.",
        ],
        title="English",
    )
    hebrew_lec = add_lecture(
        engine,
        course_id,
        [
            "נפתור את בעיית התרמיל בעזרת טבלה.",
            "העץ הפורש המינימלי מחבר את כל הקודקודים.",
        ],
        title="Hebrew",
    )

    assert (english_lec, 0) in _run(client, course_id, "מה הסיבוכיות של תרמיל?")
    assert (english_lec, 0) in _run(client, course_id, "שאלה בתרמיל")
    assert (english_lec, 1) in _run(client, course_id, "איך בונים את העץ הפורש?")
    assert (hebrew_lec, 0) in _run(client, course_id, "explain knapsack")
    assert (hebrew_lec, 1) in _run(client, course_id, "how does MST work")

    assert _run(client, course_id, "תרמיל")[0] == (hebrew_lec, 0)
    assert _run(client, course_id, "knapsack")[0] == (english_lec, 0)


def test_bilingual_plurals_and_betor_homograph() -> None:
    """English plurals expand to Hebrew, while 'בתור' ('as a') does not expand to 'queue'."""
    assert "גרף" in expand("shortest path in graphs", tokenize("shortest path in graphs"))
    assert "קשת" in expand("weighted edges", tokenize("weighted edges"))
    assert "צומת" in expand("visited nodes", tokenize("visited nodes"))
    assert "אלגוריתם" in expand("greedy algorithms", tokenize("greedy algorithms"))
    assert "queue" not in expand("בתור דוגמה פשוטה", tokenize("בתור דוגמה פשוטה"))
    assert "queue" not in expand("ובתור בסיס", tokenize("ובתור בסיס"))
    assert "queue" in expand("איך עובד התור?", tokenize("איך עובד התור?"))


def test_bilingual_window_centers_long_english_segment(client: TestClient, course_id: int) -> None:
    """A Hebrew query still centers a long English segment around the translated term."""
    engine = engine_of(client)
    long_seg = "intro " * 250 + "knapsack recurrence explained here" + " tail" * 250
    add_lecture(engine, course_id, [long_seg], title="Long")

    with Session(engine) as session:
        (hit,) = search_segments(session, course_id, "תרמיל")

    assert "knapsack" in hit.excerpt
    assert hit.excerpt.startswith("...")


def test_dense_paraphrase_and_rrf_fusion(client: TestClient, course_id: int) -> None:
    """A zero-overlap paraphrase is retrieved semantically, and shared lexical+dense wins RRF."""
    engine = engine_of(client)
    lec = add_lecture(
        engine,
        course_id,
        [
            "choosing items under a capacity budget",
            "office hours schedule announcement",
            "budget planning for software teams",
        ],
        title="Paraphrase",
    )
    lec2 = add_lecture(engine, course_id, ["budget planning with items"], title="Both")
    other_course = client.post("/courses", json={**COURSE, "code": "OTHER-V2"}).json()["id"]
    add_lecture(engine, other_course, ["choosing items under a capacity budget"], title="Other")

    def embed(texts: list[str]) -> list[list[float]]:
        """Map capacity/backpack semantics to axis 0, budget/teams to axis 1."""
        vectors: list[list[float]] = []
        for t in texts:
            if "משקל" in t or "capacity" in t:
                vectors.append([1.0, 0.0])
            elif "budget" in t:
                vectors.append([0.6, 0.8])
            else:
                vectors.append([0.0, 1.0])
        return vectors

    ai = fake(SearchAI(embed=embed))
    try:
        hits = _run(client, course_id, "איך ממקסמים ערך עם מגבלת משקל?", ai=ai)
        assert hits[0] == (lec, 0)
        assert all(lid in {lec, lec2} for lid, _ in hits)

        both_hits = _run(client, course_id, "budget", ai=ai)
        assert both_hits[0] == (lec2, 0)

        scoped = _run(client, course_id, "איך ממקסמים ערך עם מגבלת משקל?", lecture_id=lec2, ai=ai)
        assert scoped == [(lec2, 0)]
    finally:
        ai.close()


def test_lazy_embedding_backfill_persists_and_reuses_vectors(
    client: TestClient, course_id: int
) -> None:
    """First search backfills NULL embeddings, second reuses them, model switch re-embeds."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["first concept", "second concept"], title="Backfill")
    with Session(engine) as session:
        chunks = list(session.exec(select(LectureChunk).where(LectureChunk.lecture_id == lec)))
        assert len(chunks) == 1
        assert chunks[0].embedding is None

    handler = SearchAI(embed=lambda texts: [[0.5, 0.5] for _ in texts], embed_model="bge-v1")
    ai = fake(handler)
    try:
        _run(client, course_id, "concept", ai=ai)
        assert len(handler.embed_calls) == 2

        with Session(engine) as session:
            stored = session.exec(select(LectureChunk).where(LectureChunk.lecture_id == lec)).one()
            assert stored.embedding is not None
            assert stored.embedding_model == "bge-v1"
            assert unpack_vector(stored.embedding) == pytest.approx([0.5, 0.5])

        _run(client, course_id, "concept", ai=ai)
        assert len(handler.embed_calls) == 3
        assert handler.embed_calls[2] == ["concept"]
    finally:
        ai.close()

    # Model switch AND a malformed NULL embedding_model both trigger re-embedding.
    with Session(engine) as session:
        session.exec(
            update(LectureChunk)
            .where(col(LectureChunk.lecture_id) == lec)
            .values(embedding=pack_vector([0.2, 0.8]), embedding_model=None)
        )
        session.commit()

    handler_v2 = SearchAI(embed=lambda texts: [[1.0, 0.0] for _ in texts], embed_model="bge-v2")
    ai_v2 = fake(handler_v2)
    try:
        _run(client, course_id, "concept", ai=ai_v2)
        assert len(handler_v2.embed_calls) == 2
        with Session(engine) as session:
            stored = session.exec(select(LectureChunk).where(LectureChunk.lecture_id == lec)).one()
            assert stored.embedding_model == "bge-v2"
            assert stored.embedding is not None
            assert unpack_vector(stored.embedding) == pytest.approx([1.0, 0.0])
    finally:
        ai_v2.close()


def test_embed_survives_lecture_deleted_mid_call(client: TestClient, course_id: int) -> None:
    """Deleting a lecture during embed_texts becomes a safe no-op instead of StaleDataError."""
    engine = engine_of(client)
    deleted_lec = add_lecture(engine, course_id, ["vanishing lecture text"], title="Vanish")
    kept_lec = add_lecture(engine, course_id, ["surviving lecture text"], title="Keep")

    def embed_while_deleting(texts: list[str]) -> list[list[float]]:
        """Delete one lecture while the embedding request is in flight."""
        assert client.delete(f"/lectures/{deleted_lec}").status_code == 204
        return [[0.4, 0.6] for _ in texts]

    ai = fake(SearchAI(embed=embed_while_deleting, embed_model="bge-safe"))
    try:
        with Session(engine) as session:
            model = embed_missing_chunks(session, ai, course_id)
        assert model == "bge-safe"
    finally:
        ai.close()

    with Session(engine) as session:
        kept = session.exec(select(LectureChunk).where(LectureChunk.lecture_id == kept_lec)).one()
        assert kept.embedding_model == "bge-safe"
        assert kept.embedding is not None


def test_embed_multi_batch_backfills_over_batch_limit(client: TestClient, course_id: int) -> None:
    """Backfilling more than EMBED_BATCH_MAX chunks spans batches cleanly with no lazy reloads."""
    engine = engine_of(client)
    total = EMBED_BATCH_MAX + 6
    segments = [f"chunk-{i} " + ("w" * CHUNK_MAX_CHARS) for i in range(total)]
    lec = add_lecture(engine, course_id, segments, title="ManyChunks")
    handler = SearchAI(embed=lambda texts: [[1.0, 0.0] for _ in texts], embed_model="bge-multi")
    ai = fake(handler)
    try:
        with Session(engine) as session:
            assert embed_missing_chunks(session, ai, course_id, lec) == "bge-multi"
        assert [len(call) for call in handler.embed_calls] == [
            EMBED_BATCH_MAX,
            total - EMBED_BATCH_MAX,
        ]
    finally:
        ai.close()

    with Session(engine) as session:
        rows = list(session.exec(select(LectureChunk).where(LectureChunk.lecture_id == lec)))
        assert len(rows) == total
        assert all(r.embedding is not None and r.embedding_model == "bge-multi" for r in rows)


def test_search_segments_does_not_commit_or_expire_caller_session(
    client: TestClient, course_id: int
) -> None:
    """Lazy backfill uses its own write session, leaving caller objects intact and WAL-visible."""
    engine = engine_of(client)
    lec_id = add_lecture(engine, course_id, ["semantic capacity items"], title="Loaded")
    ai = fake(SearchAI(embed=lambda texts: [[1.0, 0.0] for _ in texts], embed_model="bge-wal"))
    try:
        with Session(engine) as session:
            loaded = session.get(Lecture, lec_id)
            assert loaded is not None
            hits = search_segments(session, course_id, "מגבלת משקל", ai_client=ai)
            assert [(h.lecture_id, h.seg_index) for h in hits] == [(lec_id, 0)]
            assert not sa_inspect(loaded).expired
            assert "title" in loaded.__dict__
    finally:
        ai.close()


def test_reranker_reorders_candidates_and_gates_noise(client: TestClient, course_id: int) -> None:
    """Reranker scores reorder hits, keep >= RERANK_MIN_SCORE, and drop noise to []."""
    engine = engine_of(client)
    l_weak = add_lecture(engine, course_id, ["docker docker docker setup"], title="Weak")
    l_best = add_lecture(engine, course_id, ["docker architecture explained"], title="Best")
    l_edge = add_lecture(engine, course_id, ["docker edge note"], title="Edge")

    def score_docs(_query: str, docs: list[str]) -> list[float]:
        """Give Best 0.95, Edge exactly RERANK_MIN_SCORE, and Weak 0.05 (below gate)."""
        return [
            0.95 if "architecture" in d else (RERANK_MIN_SCORE if "edge" in d else 0.05)
            for d in docs
        ]

    ai = fake(SearchAI(rerank=score_docs))
    try:
        hits = _run(client, course_id, "docker", ai=ai)
        assert hits == [(l_best, 0), (l_edge, 0)]
        assert (l_weak, 0) not in hits
    finally:
        ai.close()

    noise_ai = fake(SearchAI(rerank=lambda _q, docs: [0.02 for _ in docs]))
    try:
        assert _run(client, course_id, "docker", ai=noise_ai) == []
    finally:
        noise_ai.close()


def test_rerank_skips_deleted_candidate_and_reranks_remaining(
    client: TestClient, course_id: int
) -> None:
    """One missing candidate doc does not abort reranking for the remaining live candidates."""
    engine = engine_of(client)
    l1 = add_lecture(engine, course_id, ["first live doc"], title="L1")
    l2 = add_lecture(engine, course_id, ["second best doc"], title="L2")
    handler = SearchAI(rerank=lambda _q, docs: [0.9 if "best" in d else 0.2 for d in docs])
    ai = fake(handler)
    try:
        with Session(engine) as session:
            ctx = SearchContext(session, ai, course_id, None, "doc", ("doc",))
            result = _rerank(ctx, [(999999, 0), (l1, 0), (l2, 0)])
        assert result == [(l2, 0), (l1, 0)]
        assert len(handler.rerank_calls) == 1
        assert len(handler.rerank_calls[0][1]) == 2
    finally:
        ai.close()


def test_fault_tolerance_offline_and_ai_outages(client: TestClient, course_id: int) -> None:
    """Offline mode, embedding outages, rerank outages and bad replies degrade cleanly."""
    engine = engine_of(client)
    l_sem = add_lecture(engine, course_id, ["semantic capacity items"], title="Sem")
    l_lex = add_lecture(engine, course_id, ["docker containers guide"], title="Lex")

    offline_ai = fake(SearchAI())
    try:
        assert _run(client, course_id, "docker", ai=offline_ai) == [(l_lex, 0)]
    finally:
        offline_ai.close()

    embed_down = fake(SearchAI(embed_error=refused))
    try:
        assert _run(client, course_id, "docker", ai=embed_down) == [(l_lex, 0)]
    finally:
        embed_down.close()

    def embed(texts: list[str]) -> list[list[float]]:
        return [[1.0, 0.0] if ("capacity" in t or "משקל" in t) else [0.0, 1.0] for t in texts]

    rerank_down = fake(SearchAI(embed=embed, rerank_error=refused))
    try:
        assert _run(client, course_id, "מגבלת משקל", ai=rerank_down)[0] == (l_sem, 0)
    finally:
        rerank_down.close()

    bad_ai = fake(
        SearchAI(
            embed_error=lambda _r: httpx.Response(422),
            rerank_error=lambda _r: httpx.Response(422),
        )
    )
    try:
        assert _run(client, course_id, "docker", ai=bad_ai) == [(l_lex, 0)]
    finally:
        bad_ai.close()


def test_lecture_upload_succeeds_when_ai_unreachable_and_embeds_when_live(
    client: TestClient, course_id: int
) -> None:
    """Upload returns 201 when AI is down, and background-embeds chunks when AI is live."""
    down = client.post(
        f"/courses/{course_id}/lectures/import",
        files={"file": ("down.txt", "הרצאה על גרפים וקשתות.".encode())},
    )
    assert down.status_code == 201
    down_id = down.json()["id"]
    with Session(engine_of(client)) as session:
        chunks = list(session.exec(select(LectureChunk).where(LectureChunk.lecture_id == down_id)))
        assert len(chunks) == 1
        assert chunks[0].embedding is None

    handler = SearchAI(embed=lambda texts: [[0.25, 0.75] for _ in texts], embed_model="bge-live")
    use_ai(client, handler)
    live = client.post(
        f"/courses/{course_id}/lectures/import",
        files={"file": ("live.txt", "הרצאה על תכנות דינמי ותרמיל.".encode())},
    )
    assert live.status_code == 201
    live_id = live.json()["id"]
    with Session(engine_of(client)) as session:
        chunks = list(session.exec(select(LectureChunk).where(LectureChunk.lecture_id == live_id)))
        assert len(chunks) == 1
        assert chunks[0].embedding_model == "bge-live"
        assert chunks[0].embedding is not None
        assert unpack_vector(chunks[0].embedding) == pytest.approx([0.25, 0.75])


def test_ai_client_retrieval_rejects_mismatched_reply_counts() -> None:
    """AIClient raises AIServiceBadOutput when vectors or scores count does not match input."""
    bad_embed = fake(
        lambda _r: httpx.Response(200, json={"enabled": True, "model": "m", "vectors": [[1.0]]})
    )
    bad_rerank = fake(
        lambda _r: httpx.Response(200, json={"enabled": True, "model": "m", "scores": [0.5]})
    )
    try:
        with pytest.raises(AIServiceBadOutput):
            bad_embed.embed_texts(["a", "b"])
        with pytest.raises(AIServiceBadOutput):
            bad_rerank.rerank_documents("q", ["doc1", "doc2"])
    finally:
        bad_embed.close()
        bad_rerank.close()
