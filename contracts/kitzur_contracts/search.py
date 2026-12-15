"""Search v2 (stage 3.8c): the embedding and rerank calls between the backend and the AI service.

Both answers say whether the feature ran. ``enabled=False`` (offline model, or the reranker
switched off) carries no vectors or scores, and the backend falls back to lexical search.
"""

from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.limits import (
    EMBED_BATCH_MAX,
    EMBED_DIM_MAX,
    EMBED_TEXT_MAX,
    RERANK_DOC_MAX,
    RERANK_DOCS_MAX,
    RERANK_QUERY_MAX,
    RETRIEVAL_MODEL_MAX,
)

FORBID = ConfigDict(extra="forbid")

EmbedText = Annotated[str, Field(min_length=1, max_length=EMBED_TEXT_MAX)]
Vector = Annotated[
    list[Annotated[float, Field(allow_inf_nan=False)]],
    Field(min_length=1, max_length=EMBED_DIM_MAX),
]
RerankDoc = Annotated[str, Field(min_length=1, max_length=RERANK_DOC_MAX)]
Score = Annotated[float, Field(ge=0.0, le=1.0, allow_inf_nan=False)]
ModelName = Annotated[str, Field(min_length=1, max_length=RETRIEVAL_MODEL_MAX)]


class EmbedRequest(BaseModel):
    """Texts to turn into vectors, in order."""

    model_config = FORBID

    texts: list[EmbedText] = Field(min_length=1, max_length=EMBED_BATCH_MAX)


class EmbedResponse(BaseModel):
    """One vector per requested text, in request order, or nothing when embeddings are off."""

    model_config = FORBID

    enabled: bool
    model: ModelName
    vectors: list[Vector] = Field(max_length=EMBED_BATCH_MAX)

    @model_validator(mode="after")
    def _check_vectors(self) -> Self:
        """Require no vectors when disabled, and non-empty vectors of one size when enabled."""
        if not self.enabled:
            if self.vectors:
                raise ValueError(messages.EMBED_DISABLED_HAS_VECTORS)
            return self
        if not self.vectors or len({len(v) for v in self.vectors}) != 1:
            raise ValueError(messages.EMBED_ENABLED_NEEDS_VECTORS)
        return self


class RerankRequest(BaseModel):
    """A question and the candidate excerpts to score against it."""

    model_config = FORBID

    query: str = Field(min_length=1, max_length=RERANK_QUERY_MAX)
    documents: list[RerankDoc] = Field(min_length=1, max_length=RERANK_DOCS_MAX)


class RerankResponse(BaseModel):
    """One relevance score in ``[0, 1]`` per document, in request order, or none when off."""

    model_config = FORBID

    enabled: bool
    model: ModelName
    scores: list[Score] = Field(max_length=RERANK_DOCS_MAX)

    @model_validator(mode="after")
    def _check_scores(self) -> Self:
        """Require no scores when disabled and at least one when enabled."""
        if not self.enabled and self.scores:
            raise ValueError(messages.RERANK_DISABLED_HAS_SCORES)
        if self.enabled and not self.scores:
            raise ValueError(messages.RERANK_ENABLED_NEEDS_SCORES)
        return self
