"""FastAPI entry point: health and streamed agent runs."""

import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from kitzur_contracts.ai_stream import (
    Failed,
    GeneralAnswerRequest,
    LectureAnswerOutput,
    LectureAnswerRequest,
    LectureResult,
    Progress,
    Result,
    Started,
    ValidatorRetry,
)
from kitzur_contracts.enums import FailureCode
from kitzur_contracts.speakers import SPEAKER_LABELS
from pydantic import BaseModel
from pydantic_ai import (
    AgentRunResultEvent,
    AgentStreamEvent,
    PartDeltaEvent,
    PartStartEvent,
    UnexpectedModelBehavior,
)
from pydantic_ai.messages import TextPart, TextPartDelta, ToolCallPart, ToolCallPartDelta

from app.agents import AI_MODEL, LectureAgentDeps, general_agent, lecture_agent

NDJSON = "application/x-ndjson"
# Start of pydantic-ai's message once the output retries (schema or validator) are used up.
OUTPUT_RETRIES_EXHAUSTED = "Exceeded maximum output retries"

logger = logging.getLogger(__name__)

app = FastAPI(title="Kitzur Hub AI service", version="0.1.0")


def line(event: BaseModel) -> str:
    """Serialize one stream event as an NDJSON line.

    Args:
        event: A stream event from ``kitzur_contracts.ai_stream``.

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


def lecture_prompt(body: LectureAnswerRequest) -> str:
    """Format the question and excerpts as compact prompt lines.

    Args:
        body: The validated question and lecture excerpts.

    Returns:
        The user prompt, one ``[ref | time | speaker] text`` line per excerpt.
    """
    lines = [f"[{s.ref} | {s.time} | {SPEAKER_LABELS[s.speaker]}] {s.text}" for s in body.segments]
    return f"שאלה: {body.question}\n\nקטעי הרצאה:\n" + "\n".join(lines)


def received_chars(event: AgentStreamEvent | AgentRunResultEvent) -> int:
    """Count the output characters a stream event adds.

    Args:
        event: One event from ``lecture_agent.run_stream_events``.

    Returns:
        The number of new text or tool argument characters, 0 for other events.
    """
    if isinstance(event, PartStartEvent):
        part = event.part
        if isinstance(part, ToolCallPart):
            return len(part.args_as_json_str()) if part.args else 0
        return len(part.content) if isinstance(part, TextPart) else 0
    if isinstance(event, PartDeltaEvent):
        delta = event.delta
        if isinstance(delta, ToolCallPartDelta) and isinstance(delta.args_delta, str):
            return len(delta.args_delta)
        return len(delta.content_delta) if isinstance(delta, TextPartDelta) else 0
    return 0


async def lecture_answer_events(body: LectureAnswerRequest) -> AsyncIterator[str]:
    """Run the grounded lecture agent and yield its stream events.

    Developer note: ``run_stream()`` cannot retry after an output validator rejects the
    streamed output, so this uses ``run_stream_events()``, which streams the same deltas
    and runs the whole graph, retries included. The validator reports retries through a
    callback that only queues them; they are drained here between model events.

    Args:
        body: The validated question and lecture excerpts.

    Yields:
        NDJSON lines: ``started``, ``progress`` and ``validator_retry`` events, then
        ``result`` or ``error`` (``code="validation"`` once the retries are used up).
    """
    yield line(Started(model=AI_MODEL))
    retries: list[ValidatorRetry] = []
    deps = LectureAgentDeps(
        texts={s.ref: s.text for s in body.segments},
        on_retry=lambda n, reason: retries.append(ValidatorRetry(retry=n, reason=reason)),
    )
    chars = 0
    output: LectureAnswerOutput | None = None
    try:
        async with lecture_agent.run_stream_events(lecture_prompt(body), deps=deps) as stream:
            async for event in stream:
                while retries:
                    yield line(retries.pop(0))
                if added := received_chars(event):
                    chars += added
                    yield line(Progress(chars=chars))
                if isinstance(event, AgentRunResultEvent):
                    output = event.result.output
        if output is None:
            raise RuntimeError("run ended without a result")
    except UnexpectedModelBehavior as exc:
        # Only spent output retries mean the model keeps giving rejected answers; retrying
        # the job would pay for that again. Empty, garbled or filtered responses are
        # provider faults that a later attempt can survive.
        if exc.message.startswith(OUTPUT_RETRIES_EXHAUSTED):
            logger.exception("lecture answer failed validation")
            failure = Failed(detail="model output validation failed", code=FailureCode.VALIDATION)
        else:
            logger.exception("lecture answer got an unusable model response")
            failure = Failed(detail="unusable model response", code=FailureCode.PROVIDER)
    except Exception:
        logger.exception("lecture answer run failed")
        failure = Failed(detail="model run failed", code=FailureCode.PROVIDER)
    else:
        yield line(LectureResult(**output.model_dump()))
        return
    for retry in retries:
        yield line(retry)
    yield line(failure)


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
