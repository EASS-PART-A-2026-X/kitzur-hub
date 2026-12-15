"""Search v2 retrieval: bilingual boost, dense + RRF, lazy backfill, reranker, fault tolerance."""

import json
from collections.abc import Callable
from dataclasses import dataclass, field

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.ai_client import (
    EMBEDDINGS_PATH,
    RERANK_PATH,
    AIClient,
    AIServiceBadOutput,
)
from app.models.search_chunk import LectureChunk
from app.search.chunk import unpack_vector
from app.search.hybrid import RERANK_MIN_SCORE
from app.search.retrieve import search_segments
from tests.conftest import COURSE
from tests.fake_ai import fake, refused, use_ai
from tests.test_search import add_lecture, engine_of


@dataclass
class _SearchAI:
    """Configurable fake AI service for ``/embeddings`` and ``/rerank`` tests."""

    embed: Callable[[list[str]], list[list[float]]] | None = None
    embed_model: str = "baai/bge-m3"
    embed_error: Callable[[httpx.Request], httpx.Response] | None = None
    rerank: Callable[[str, list[str]], list[float]] | None = None
    rerank_model: str = "typesafe/jev-1.14"
    rerank_error: Callable[[httpx.Request], httpx.Response] | None = None
    embed_calls: list[list[str]] = field(default_factory=list)
    rerank_calls: list[tuple[str, list[str]]] = field(default_factory=list)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Handle ``/embeddings`` and ``/rerank`` requests."""
        body = json.loads(request.content)
        if request.url.path == EMBEDDINGS_PATH:
            texts: list[str] = body["texts"]
            self.embed_calls.append(texts)
            if self.embed_error is not None:
                return self.embed_error(request)
            if self.embed is None:
                return httpx.Response(200, json={"enabled": False, "model": "test", "vectors": []})
            return httpx.Response(
                200,
                json={"enabled": True, "model": self.embed_model, "vectors": self.embed(texts)},
            )
        if request.url.path == RERANK_PATH:
            query: str = body["query"]
            docs: list[str] = body["documents"]
            self.rerank_calls.append((query, docs))
            if self.rerank_error is not None:
                return self.rerank_error(request)
            if self.rerank is None:
                return httpx.Response(
                    200, json={"enabled": False, "model": self.rerank_model, "scores": []}
                )
            return httpx.Response(
                200,
                json={
                    "enabled": True,
                    "model": self.rerank_model,
                    "scores": self.rerank(query, docs),
                },
            )
        raise AssertionError(f"unexpected path: {request.url.path}")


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

    # Exact language match stays first ahead of bilingual-only match.
    assert _run(client, course_id, "תרמיל")[0] == (hebrew_lec, 0)
    assert _run(client, course_id, "knapsack")[0] == (english_lec, 0)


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
    # Put each segment in its own chunk by making them separate lectures or long segments.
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

    ai = fake(_SearchAI(embed=embed))
    try:
        # Pure semantic paraphrase: zero shared words with "choosing items under a capacity budget".
        hits = _run(client, course_id, "איך ממקסמים ערך עם מגבלת משקל?", ai=ai)
        assert hits[0] == (lec, 0)
        assert all(lid in {lec, lec2} for lid, _ in hits)

        # Lexical + dense agreement: lec2 matches "budget" lexically AND scores high densely.
        both_hits = _run(client, course_id, "budget", ai=ai)
        assert both_hits[0] == (lec2, 0)

        # Lecture scope isolates dense candidates to the requested lecture.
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

    handler = _SearchAI(embed=lambda texts: [[0.5, 0.5] for _ in texts], embed_model="bge-v1")
    ai = fake(handler)
    try:
        _run(client, course_id, "concept", ai=ai)
        # Call 1: query probe (1 text); Call 2: missing chunk batch (1 text).
        assert len(handler.embed_calls) == 2

        with Session(engine) as session:
            stored = session.exec(select(LectureChunk).where(LectureChunk.lecture_id == lec)).one()
            assert stored.embedding is not None
            assert stored.embedding_model == "bge-v1"
            assert unpack_vector(stored.embedding) == pytest.approx([0.5, 0.5])

        # Second search with the same model embeds ONLY the query.
        _run(client, course_id, "concept", ai=ai)
        assert len(handler.embed_calls) == 3
        assert handler.embed_calls[2] == ["concept"]
    finally:
        ai.close()

    # Switching embedding model re-embeds stale chunks.
    handler_v2 = _SearchAI(embed=lambda texts: [[1.0, 0.0] for _ in texts], embed_model="bge-v2")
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


def test_reranker_reorders_candidates_and_gates_noise(client: TestClient, course_id: int) -> None:
    """Reranker scores reorder hits, keep >= RERANK_MIN_SCORE, and drop noise to []."""
    engine = engine_of(client)
    l_weak = add_lecture(engine, course_id, ["docker docker docker setup"], title="Weak")
    l_best = add_lecture(engine, course_id, ["docker architecture explained"], title="Best")
    l_edge = add_lecture(engine, course_id, ["docker edge note"], title="Edge")

    def score_docs(_query: str, docs: list[str]) -> list[float]:
        """Give Best 0.95, Edge exactly RERANK_MIN_SCORE, and Weak 0.05 (below gate)."""
        scores: list[float] = []
        for doc in docs:
            if "architecture" in doc:
                scores.append(0.95)
            elif "edge" in doc:
                scores.append(RERANK_MIN_SCORE)
            else:
                scores.append(0.05)
        return scores

    ai = fake(_SearchAI(rerank=score_docs))
    try:
        hits = _run(client, course_id, "docker", ai=ai)
        assert hits == [(l_best, 0), (l_edge, 0)]
        assert (l_weak, 0) not in hits
    finally:
        ai.close()

    # When every candidate scores below RERANK_MIN_SCORE, search returns [] ("not in lectures").
    noise_ai = fake(_SearchAI(rerank=lambda _q, docs: [0.02 for _ in docs]))
    try:
        assert _run(client, course_id, "docker", ai=noise_ai) == []
    finally:
        noise_ai.close()


def test_fault_tolerance_offline_and_ai_outages(client: TestClient, course_id: int) -> None:
    """Offline mode, embedding outages, rerank outages and bad replies degrade cleanly."""
    engine = engine_of(client)
    l_sem = add_lecture(engine, course_id, ["semantic capacity items"], title="Sem")
    l_lex = add_lecture(engine, course_id, ["docker containers guide"], title="Lex")

    # 1. Offline (enabled=False on both endpoints) degrades to FTS5 lexical result.
    offline_ai = fake(_SearchAI())
    try:
        assert _run(client, course_id, "docker", ai=offline_ai) == [(l_lex, 0)]
    finally:
        offline_ai.close()

    # 2. Embeddings down (AIServiceUnavailable) degrades to FTS5 lexical result.
    embed_down = fake(_SearchAI(embed_error=refused))
    try:
        assert _run(client, course_id, "docker", ai=embed_down) == [(l_lex, 0)]
    finally:
        embed_down.close()

    # 3. Rerank down (AIServiceUnavailable) preserves RRF order from embeddings + lexical.
    def embed(texts: list[str]) -> list[list[float]]:
        return [[1.0, 0.0] if ("capacity" in t or "משקל" in t) else [0.0, 1.0] for t in texts]

    rerank_down = fake(_SearchAI(embed=embed, rerank_error=refused))
    try:
        assert _run(client, course_id, "מגבלת משקל", ai=rerank_down)[0] == (l_sem, 0)
    finally:
        rerank_down.close()

    # 4. Bad output (422) on embeddings and rerank degrades to lexical.
    bad_ai = fake(
        _SearchAI(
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
    # Default autouse fixture blocks AI with refused(); upload still succeeds.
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

    # With a live AI service, the upload background task embeds the chunks.
    handler = _SearchAI(embed=lambda texts: [[0.25, 0.75] for _ in texts], embed_model="bge-live")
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
