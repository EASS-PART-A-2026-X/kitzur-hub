"""FastAPI entry point: health and streamed agent runs."""

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from kitzur_contracts.ai_stream import (
    GeneralAnswerRequest,
    LectureAnswerRequest,
)

from app.settings import APP_VERSION
from app.streams import NDJSON, general_answer_events, lecture_answer_events

app = FastAPI(title="Kitzur Hub AI service", version=APP_VERSION)


@app.get("/health", tags=["health"])
def health() -> dict[str, str]:
    """Report that the process is up.

    Returns:
        A fixed status payload used by Docker and the backend.
    """
    return {"status": "ok"}


@app.post("/answer/general", tags=["agents"])
async def answer_general(body: GeneralAnswerRequest) -> StreamingResponse:
    """Stream a short general answer to a question the lectures did not cover.

    Args:
        body: The student question.

    Returns:
        An NDJSON stream of ``kitzur_contracts.ai_stream.StreamEvent`` lines.
    """
    return StreamingResponse(general_answer_events(body.question), media_type=NDJSON)


@app.post("/answer/lecture", tags=["agents"])
async def answer_lecture(body: LectureAnswerRequest) -> StreamingResponse:
    """Stream an answer grounded in the given lecture excerpts, with citations.

    Args:
        body: The student question and the retrieved lecture excerpts.

    Returns:
        An NDJSON stream of ``kitzur_contracts.ai_stream.LectureStreamEvent`` lines.
    """
    return StreamingResponse(lecture_answer_events(body), media_type=NDJSON)
