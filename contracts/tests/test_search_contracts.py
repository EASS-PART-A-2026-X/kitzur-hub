"""Search v2 contracts: request bounds and the enabled/disabled response invariants."""

import pytest
from pydantic import ValidationError

from kitzur_contracts.limits import (
    EMBED_BATCH_MAX,
    EMBED_TEXT_MAX,
    RERANK_DOCS_MAX,
    RERANK_QUERY_MAX,
)
from kitzur_contracts.search import EmbedRequest, EmbedResponse, RerankRequest, RerankResponse

MODEL = "baai/bge-m3"


def test_embed_request_accepts_a_batch() -> None:
    """A batch of short texts is a valid request."""
    assert EmbedRequest(texts=["גרף", "graph"]).texts == ["גרף", "graph"]


@pytest.mark.parametrize(
    "texts",
    [[], [""], ["x" * (EMBED_TEXT_MAX + 1)], ["x"] * (EMBED_BATCH_MAX + 1)],
)
def test_embed_request_bounds(texts: list[str]) -> None:
    """Empty batches, empty or oversized texts and oversized batches are rejected."""
    with pytest.raises(ValidationError):
        EmbedRequest(texts=texts)


def test_embed_request_forbids_extra_fields() -> None:
    """Unknown fields are a contract break."""
    with pytest.raises(ValidationError):
        EmbedRequest.model_validate({"texts": ["a"], "model": MODEL})


def test_embed_response_disabled_is_empty() -> None:
    """A disabled response has no vectors."""
    assert EmbedResponse(enabled=False, model="test", vectors=[]).vectors == []
    with pytest.raises(ValidationError):
        EmbedResponse(enabled=False, model="test", vectors=[[0.1]])


@pytest.mark.parametrize("vectors", [[], [[]], [[0.1, 0.2], [0.3]], [[float("nan")]]])
def test_embed_response_enabled_needs_uniform_vectors(vectors: list[list[float]]) -> None:
    """An enabled response needs finite, non-empty vectors of one dimension."""
    with pytest.raises(ValidationError):
        EmbedResponse(enabled=True, model=MODEL, vectors=vectors)


def test_embed_response_enabled_accepts_vectors() -> None:
    """Uniform vectors are accepted."""
    response = EmbedResponse(enabled=True, model=MODEL, vectors=[[0.1, 0.2], [0.3, 0.4]])
    assert len(response.vectors) == 2


@pytest.mark.parametrize(
    ("query", "documents"),
    [
        ("", ["a"]),
        ("x" * (RERANK_QUERY_MAX + 1), ["a"]),
        ("q", []),
        ("q", [""]),
        ("q", ["a"] * (RERANK_DOCS_MAX + 1)),
    ],
)
def test_rerank_request_bounds(query: str, documents: list[str]) -> None:
    """Empty or oversized queries and document lists are rejected."""
    with pytest.raises(ValidationError):
        RerankRequest(query=query, documents=documents)


def test_rerank_response_invariants() -> None:
    """Disabled carries no scores, enabled needs scores, and every score is in [0, 1]."""
    assert RerankResponse(enabled=True, model="m", scores=[0.0, 0.97, 1.0]).scores[1] == 0.97
    assert RerankResponse(enabled=False, model="m", scores=[]).scores == []
    for enabled, scores in ((False, [0.5]), (True, []), (True, [1.2]), (True, [-0.1])):
        with pytest.raises(ValidationError):
            RerankResponse(enabled=enabled, model="m", scores=scores)
