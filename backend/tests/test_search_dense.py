"""The AI legs of search: matched chunk text, partial backfills, deletes mid-call, job lease."""

import httpx
import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import EMBED_BATCH_MAX
from sqlalchemy import text
from sqlmodel import Session, select

from app.ai_client import AIClient
from app.models.search_chunk import LectureChunk
from app.search.chunk import CHUNK_MAX_CHARS
from app.search.embeddings import embed_missing_chunks
from app.search.job_ai import LeaseKeepingAI
from app.search.retrieve import search_segments
from tests.app_helpers import add_lecture, engine_of
from tests.fake_ai import SearchAI, fake, refused

QUESTION = "paraphrased question"


def _embed(texts: list[str]) -> list[list[float]]:
    """Put the question and texts with "target" on one axis, everything else on the other."""
    return [[1.0, 0.0] if t == QUESTION or "target" in t else [0.0, 1.0] for t in texts]


def _hits(client: TestClient, course_id: int, ai: AIClient) -> list[tuple[int, int]]:
    """Search for the paraphrased question, close the client and return the hits."""
    try:
        with Session(engine_of(client)) as session:
            found = search_segments(session, course_id, QUESTION, ai_client=ai)
    finally:
        ai.close()
    return [(hit.lecture_id, hit.seg_index) for hit in found]


def test_reranker_scores_the_chunk_that_matched(client: TestClient, course_id: int) -> None:
    """A chunk whose first segment also ends the previous chunk is judged by its own text."""
    texts = ["a" * 500, "b" * 400, "target " * 70]
    lec = add_lecture(engine_of(client), course_id, texts)
    handler = SearchAI(
        embed=_embed, rerank=lambda _q, docs: [0.9 if "target" in d else 0.0 for d in docs]
    )

    assert _hits(client, course_id, fake(handler)) == [(lec, 2)]


@pytest.mark.parametrize("error", [refused, lambda _r: httpx.Response(422)])
def test_a_failed_backfill_keeps_the_chunks_already_embedded(
    client: TestClient, course_id: int, error: httpx.MockTransport
) -> None:
    """A new lecture that cannot be embedded does not hide the lectures that already are."""
    engine = engine_of(client)
    ready = add_lecture(engine, course_id, ["the target text"], title="Ready")
    first = fake(SearchAI(embed=_embed))
    with Session(engine) as session:
        embed_missing_chunks(session, first, course_id)
    first.close()
    add_lecture(engine, course_id, ["brand new text"], title="New")
    working = SearchAI(embed=_embed)

    def handler(request: httpx.Request) -> httpx.Response:
        """Embed the question, fail the new lecture's chunks."""
        return error(request) if b"brand new" in request.content else working(request)

    assert _hits(client, course_id, fake(handler)) == [(ready, 0)]


def test_a_refusal_ends_the_backfill(client: TestClient, course_id: int) -> None:
    """A 400 (no API key) refuses every batch alike, so the remaining batches are not sent."""
    engine = engine_of(client)
    add_lecture(engine, course_id, ["א" * CHUNK_MAX_CHARS] * (EMBED_BATCH_MAX + 1))
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Refuse every embedding call."""
        calls.append(request)
        return httpx.Response(400)

    with Session(engine) as session:
        chunks = session.exec(select(LectureChunk.id)).all()
        embed_missing_chunks(session, fake(handler), course_id)
    assert len(chunks) > EMBED_BATCH_MAX
    assert len(calls) == 1


def test_an_unusable_vector_leaves_its_chunk_out(client: TestClient, course_id: int) -> None:
    """A vector that overflows float32 is not stored, and search goes on without it."""
    engine = engine_of(client)
    add_lecture(engine, course_id, ["the target text"])
    handler = SearchAI(embed=lambda texts: [[1.0 if t == QUESTION else 1e39] for t in texts])

    assert _hits(client, course_id, fake(handler)) == []
    with Session(engine) as session:
        assert session.exec(select(LectureChunk.embedding)).one() is None


def test_a_failed_vector_write_does_not_fail_the_search(client: TestClient, course_id: int) -> None:
    """A database error while saving vectors is logged, and word matches are still returned."""
    engine = engine_of(client)
    lec = add_lecture(engine, course_id, ["a paraphrased sentence"])
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TRIGGER no_vectors BEFORE UPDATE ON lecturechunk"
                " BEGIN SELECT RAISE(ABORT, 'no writes'); END"
            )
        )

    assert _hits(client, course_id, fake(SearchAI(embed=_embed))) == [(lec, 0)]


def test_a_lecture_deleted_during_the_rerank_is_not_returned(
    client: TestClient, course_id: int
) -> None:
    """The results are read again after the AI calls, so no citation links to a missing lecture."""
    engine = engine_of(client)
    gone = add_lecture(engine, course_id, ["target one", "AI"], title="Gone")
    kept = add_lecture(engine, course_id, ["target two"], title="Kept")

    def rerank(_query: str, docs: list[str]) -> list[float]:
        """Delete a lecture while its excerpt is being scored."""
        assert client.delete(f"/lectures/{gone}").status_code == 204
        return [0.9 for _ in docs]

    assert _hits(client, course_id, fake(SearchAI(embed=_embed, rerank=rerank))) == [(kept, 0)]


def test_a_vector_is_never_written_to_a_chunk_that_reused_the_id(
    client: TestClient, course_id: int
) -> None:
    """SQLite reuses ids: a lecture imported during the call must not get the old one's vector."""
    engine = engine_of(client)
    old = add_lecture(engine, course_id, ["old text"], title="Old")

    def swap(texts: list[str]) -> list[list[float]]:
        """Replace the lecture while its chunk is being embedded."""
        assert client.delete(f"/lectures/{old}").status_code == 204
        assert add_lecture(engine, course_id, ["new text"], title="New") == old
        return [[1.0, 0.0] for _ in texts]

    ai = fake(SearchAI(embed=swap))
    with Session(engine) as session:
        embed_missing_chunks(session, ai, course_id)
    ai.close()

    with Session(engine) as session:
        chunk = session.exec(select(LectureChunk)).one()
        assert (chunk.text, chunk.embedding) == ("new text", None)


def test_a_job_renews_its_lease_after_every_call(client: TestClient, course_id: int) -> None:
    """Each backfill batch renews the lease; a renewal that fails stops the backfill."""
    engine = engine_of(client)
    add_lecture(engine, course_id, ["w" * CHUNK_MAX_CHARS] * (EMBED_BATCH_MAX + 1))
    handler = SearchAI(embed=_embed, rerank=lambda _q, docs: [0.9 for _ in docs])
    ai = fake(handler)
    renewals: list[int] = []

    def renew_once() -> None:
        """Accept the question's renewal, then lose the lease."""
        renewals.append(1)
        if len(renewals) > 1:
            raise TimeoutError

    with Session(engine) as session, pytest.raises(TimeoutError):
        search_segments(session, course_id, QUESTION, ai_client=LeaseKeepingAI(ai, renew_once))
    assert len(handler.embed_calls) == 2

    renewals.clear()
    with Session(engine) as session:
        keeping = LeaseKeepingAI(ai, lambda: renewals.append(1))
        assert search_segments(session, course_id, QUESTION, ai_client=keeping)
    ai.close()
    assert len(renewals) == 4
