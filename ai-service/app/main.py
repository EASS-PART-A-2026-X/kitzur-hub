"""FastAPI entry point: health and streamed agent runs."""

import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.agents import AI_MODEL, general_agent
from app.schemas import Failed, GeneralAnswerRequest, Progress, Result, Started

NDJSON = "application/x-ndjson"

logger = logging.getLogger(__name__)

app = FastAPI(title="Kitzur Hub AI service", version="0.1.0")


def line(event: BaseModel) -> str:
    """Serialize one stream event as an NDJSON line.

    Args:
        event: A stream event from ``app.schemas``.

    Returns:
        The event as compact JSON followed by a newline.
    """
    return event.model_dump_json() + "\n"


async def general_answer_events(question: str) -> AsyncIterator[str]:
    """Run the general-answer agent and yield its stream events.

    Developer note: once the first line is sent the HTTP status is already 200, so a
    model failure after that point can only be reported as a final ``error`` event.

    Args:
        question: The validated student question.

    Yields:
        NDJSON lines: ``started``, zero or more ``progress``, then ``result`` or ``error``.
    """
    yield line(Started(model=AI_MODEL))
    chars = 0
    try:
        async with general_agent.run_stream(question) as run:
            async for delta in run.stream_text(delta=True):
                chars += len(delta)
                yield line(Progress(chars=chars))
            answer = await run.get_output()
    except Exception:
        logger.exception("general answer run failed")
        yield line(Failed(detail="model run failed"))
        return
    yield line(Result(answer=answer))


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
        An NDJSON stream of ``app.schemas.StreamEvent`` lines.
    """
    return StreamingResponse(general_answer_events(body.question), media_type=NDJSON)
