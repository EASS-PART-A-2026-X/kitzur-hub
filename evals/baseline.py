"""The non-AI baseline: what the ask suite scores with keyword search and no model at all.

It stands in for the AI service, so the real pipeline and the same scorers run. Embeddings and
reranking report themselves off, which leaves the backend's keyword search. The answer is always
the strongest excerpt, quoted. A real model has to beat this.
"""

from collections.abc import Sequence

import httpx
from app.ai_client import EMBEDDINGS_PATH, GENERAL_ANSWER_PATH, LECTURE_ANSWER_PATH, RERANK_PATH
from kitzur_contracts.ai_stream import (
    Citation,
    LectureAnswerRequest,
    LectureResult,
    Result,
    Started,
)
from kitzur_contracts.quotes import clip_quote, normalize_quote
from kitzur_contracts.search import EmbedResponse, RerankResponse
from pydantic import BaseModel

from evals import messages
from evals.recording_files import LINE_BREAK
from evals.transport import CONTENT_TYPE, CaseTransport

BASELINE_MODEL = "keyword-baseline"
NDJSON = "application/x-ndjson"


def _lines(events: Sequence[BaseModel]) -> httpx.Response:
    """Answer with one JSON event per line, as the AI service streams them."""
    body = "".join(event.model_dump_json() + LINE_BREAK for event in events)
    return httpx.Response(httpx.codes.OK, headers={CONTENT_TYPE: NDJSON}, content=body)


def _quote_first_excerpt(request: LectureAnswerRequest) -> LectureResult:
    """Return the strongest excerpt as a supported answer that cites its own opening words."""
    first = request.segments[0]
    text = normalize_quote(first.text)
    citation = Citation(segment_ref=first.ref, quote=clip_quote(text))
    return LectureResult(supported=True, answer=text, citations=[citation])


class BaselineTransport(CaseTransport):
    """Answers the ask pipeline's calls without a model; any other call gets a 404."""

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        """Answer one AI service call deterministically."""
        content = request.read()
        self.sent.append(request)
        started = Started(model=BASELINE_MODEL)
        path = request.url.path
        if path == EMBEDDINGS_PATH:
            off = EmbedResponse(enabled=False, model=BASELINE_MODEL, vectors=[])
            return httpx.Response(httpx.codes.OK, json=off.model_dump())
        if path == RERANK_PATH:
            no_scores = RerankResponse(enabled=False, model=BASELINE_MODEL, scores=[])
            return httpx.Response(httpx.codes.OK, json=no_scores.model_dump())
        if path == LECTURE_ANSWER_PATH:
            asked = LectureAnswerRequest.model_validate_json(content)
            return _lines([started, _quote_first_excerpt(asked)])
        if path == GENERAL_ANSWER_PATH:
            return _lines([started, Result(answer=messages.BASELINE_GENERAL_ANSWER)])
        return httpx.Response(httpx.codes.NOT_FOUND)
