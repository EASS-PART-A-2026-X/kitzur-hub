"""The keyless offline models: one function model factory, the lecture answer and demo template."""

import asyncio
from collections.abc import AsyncIterator, Callable
from pathlib import Path

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.templates import ExamTemplateSpec
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models import Model
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

from app.prompts import (
    EXCERPT_LINE_PATTERN,
    OFFLINE_GENERAL_ANSWER,
    OFFLINE_LECTURE_ANSWER,
    OFFLINE_UNSUPPORTED_MARKER,
)
from app.settings import MS_PER_SECOND, OFFLINE_MODEL, get_settings

# Small enough that the keyless demo streams several progress events per answer.
OFFLINE_CHUNK_CHARS = 40

# The demo template: the synthetic Algorithms 1 exam (4 questions, 105 points capped at 100).
# Validated once at import, so a broken file fails the service at startup, not mid-stream.
OFFLINE_TEMPLATE_FILE = Path(__file__).with_name("offline_template.json")
OFFLINE_TEMPLATE_ARGS = ExamTemplateSpec.model_validate_json(
    OFFLINE_TEMPLATE_FILE.read_text(encoding="utf-8")
).model_dump_json()


def _offline_output(prompt: str) -> LectureAnswerOutput:
    """Build a deterministic, citation-valid answer from the first excerpt in the prompt.

    Args:
        prompt: The user prompt built by the ``/answer/lecture`` endpoint.

    Returns:
        A supported answer citing the first excerpt, or an unsupported one with a general answer.
    """
    first = EXCERPT_LINE_PATTERN.search(prompt)
    if first is None or OFFLINE_UNSUPPORTED_MARKER in prompt:
        return LectureAnswerOutput(
            supported=False,
            general_answer=OFFLINE_GENERAL_ANSWER,
        )
    ref, text = first.group(1), first.group(2)
    return LectureAnswerOutput(
        supported=True,
        answer=OFFLINE_LECTURE_ANSWER.format(ref=ref),
        citations=[CitationOutput(segment_ref=ref, quote=text[:QUOTE_MAX])],
    )


def first_user_prompt(messages: list[ModelMessage]) -> str:
    """Return the text of the first user prompt in the history.

    Args:
        messages: The messages sent to the model so far (retries append to them).

    Returns:
        The prompt text, or an empty string if there is none.
    """
    for message in messages:
        if isinstance(message, ModelRequest):
            for part in message.parts:
                if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                    return part.content
    return ""


def offline_lecture_args(messages: list[ModelMessage]) -> str:
    """Serialize the offline lecture answer as output tool arguments.

    Args:
        messages: The messages sent to the model so far.

    Returns:
        The answer as a JSON object string.
    """
    return _offline_output(first_user_prompt(messages)).model_dump_json()


def offline_general_args(_messages: list[ModelMessage]) -> str:
    """Return the labelled demo answer as the general agent's plain text output.

    Args:
        _messages: The messages sent to the model so far (the demo ignores the question).

    Returns:
        The demo answer.
    """
    return OFFLINE_GENERAL_ANSWER


def offline_template_args(_messages: list[ModelMessage]) -> str:
    """Return the demo template as output tool arguments.

    Args:
        _messages: The messages sent to the model so far (the demo ignores the exams).

    Returns:
        The template as a JSON object string.
    """
    return OFFLINE_TEMPLATE_ARGS


async def _paced_chunks(args: str) -> AsyncIterator[str]:
    """Yield ``args`` in fixed-size slices, sleeping between slices when configured.

    Args:
        args: The output as a JSON object string.

    Yields:
        Consecutive slices of ``args`` of length at most ``OFFLINE_CHUNK_CHARS``.
    """
    delay_ms = get_settings().offline_stream_delay_ms
    for index, start in enumerate(range(0, len(args), OFFLINE_CHUNK_CHARS)):
        if index > 0 and delay_ms > 0:
            await asyncio.sleep(delay_ms / MS_PER_SECOND)
        yield args[start : start + OFFLINE_CHUNK_CHARS]


async def chunked_call(args: str, info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
    """Stream one output in small chunks, so progress events are real.

    Developer note: a ``ToolOutput`` agent exposes an output tool and gets a streamed tool call;
    a ``PromptedOutput`` agent has none and reads the JSON from plain text.

    Args:
        args: The output as a JSON object string.
        info: The agent's tools, including the output tool when there is one.

    Yields:
        Tool call deltas (the tool name first, then the JSON in pieces), or text pieces.
    """
    if not info.output_tools:
        async for chunk in _paced_chunks(args):
            yield chunk
        return
    yield {0: DeltaToolCall(name=info.output_tools[0].name)}
    async for chunk in _paced_chunks(args):
        yield {0: DeltaToolCall(json_args=chunk)}


def offline_model(
    build_args: Callable[[list[ModelMessage]], str], model: str | None = None
) -> Model | str:
    """Return the configured model, or a keyless function model when offline.

    Developer note: ``TestModel`` fills every string with "a", which no validator here accepts,
    so the keyless demo returns real arguments instead, as an output tool call or as text.

    Args:
        build_args: Builds the output tool arguments, as a JSON object string, from the messages.
        model: Optional model override (defaults to ``get_settings().ai_model``).

    Returns:
        A ``FunctionModel`` that returns the output once (streamed in chunks), or the
        configured model name.
    """
    chosen = get_settings().ai_model if model is None else model
    if chosen != OFFLINE_MODEL:
        return chosen

    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        """Answer a non-streamed request with a single output tool call or text part."""
        args = build_args(messages)
        if not info.output_tools:
            return ModelResponse(parts=[TextPart(args)])
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, args)])

    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | DeltaToolCalls]:
        """Stream the output in chunks."""
        async for delta in chunked_call(build_args(messages), info):
            yield delta

    return FunctionModel(respond, stream_function=stream, model_name=OFFLINE_MODEL)
