"""The AI calls search makes, and the client a queued job makes them through."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from kitzur_contracts.search import EmbedResponse, RerankResponse


class RetrievalAI(Protocol):
    """What search needs from an AI client; ``AIClient`` provides it."""

    def embed_texts(self, texts: list[str]) -> EmbedResponse:
        """Embed texts, one vector per text."""
        ...

    def rerank_documents(self, query: str, documents: list[str]) -> RerankResponse:
        """Score excerpts for a question."""
        ...


@dataclass(frozen=True)
class LeaseKeepingAI:
    """A job's AI client that renews the job's lease after every search call.

    Developer note: the first search of a large course embeds many batches before the job records
    any event. Without a renewal in between, another worker would take over the running job.

    Attributes:
        client: The client that makes the calls.
        renew: Renews the lease; what it raises (a lost lease, a timeout) ends the search.
    """

    client: RetrievalAI
    renew: Callable[[], None]

    def embed_texts(self, texts: list[str]) -> EmbedResponse:
        """Embed texts, then renew the lease, also when the call failed."""
        try:
            return self.client.embed_texts(texts)
        finally:
            self.renew()

    def rerank_documents(self, query: str, documents: list[str]) -> RerankResponse:
        """Score excerpts for a question, then renew the lease, also when the call failed."""
        try:
            return self.client.rerank_documents(query, documents)
        finally:
            self.renew()
