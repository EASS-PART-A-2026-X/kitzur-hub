"""The keyless offline models: answer from the given excerpts, or return the demo template."""

from collections.abc import AsyncIterator
from pathlib import Path

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.templates import ExamTemplateSpec
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls

from app.prompts import (
    EXCERPT_LINE_PATTERN,
    OFFLINE_GENERAL_ANSWER,
    OFFLINE_LECTURE_ANSWER,
    OFFLINE_UNSUPPORTED_MARKER,
)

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


def _first_user_prompt(messages: list[ModelMessage]) -> str:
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


def _offline_args(messages: list[ModelMessage]) -> str:
    """Serialize the offline answer as output tool arguments.

    Args:
        messages: The messages sent to the model so far.

    Returns:
        The answer as a JSON object string.
    """
    return _offline_output(_first_user_prompt(messages)).model_dump_json()


def offline_respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Answer a non-streamed request by calling the output tool once.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, _offline_args(messages))])


async def _chunked_call(args: str, info: AgentInfo) -> AsyncIterator[DeltaToolCalls]:
    """Stream one output tool call in small chunks, so progress events are real.

    Args:
        args: The output tool arguments as a JSON object string.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas: the tool name first, then the JSON arguments in pieces.
    """
    yield {0: DeltaToolCall(name=info.output_tools[0].name)}
    for start in range(0, len(args), OFFLINE_CHUNK_CHARS):
        yield {0: DeltaToolCall(json_args=args[start : start + OFFLINE_CHUNK_CHARS])}


async def offline_stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the offline lecture answer as an output tool call.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas of the answer.
    """
    async for delta in _chunked_call(_offline_args(messages), info):
        yield delta


def offline_template_respond(_messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Return the demo template in one non-streamed output tool call.

    Args:
        _messages: The messages sent to the model so far (the demo ignores the exams).
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, OFFLINE_TEMPLATE_ARGS)])


async def offline_template_stream(
    _messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the demo template as an output tool call.

    Args:
        _messages: The messages sent to the model so far (the demo ignores the exams).
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas of the template.
    """
    async for delta in _chunked_call(OFFLINE_TEMPLATE_ARGS, info):
        yield delta
