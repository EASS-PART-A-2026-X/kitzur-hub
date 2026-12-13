"""The keyless offline model: answers from the given excerpts without a network call."""

import re
from collections.abc import AsyncIterator

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import QUOTE_MAX
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls

# A question containing this marker makes the offline demo model answer "not in the lectures".
OFFLINE_UNSUPPORTED_MARKER = "[offline-unsupported]"


_SEGMENT_LINE = re.compile(r"^\[([^\s|\]]+) \| [^\]]*\] (.+)$", re.MULTILINE)


def _offline_output(prompt: str) -> LectureAnswerOutput:
    """Build a deterministic, citation-valid answer from the first excerpt in the prompt.

    Args:
        prompt: The user prompt built by the ``/answer/lecture`` endpoint.

    Returns:
        A supported answer citing the first excerpt, or an unsupported one with a general answer.
    """
    first = _SEGMENT_LINE.search(prompt)
    if first is None or OFFLINE_UNSUPPORTED_MARKER in prompt:
        return LectureAnswerOutput(
            supported=False,
            general_answer="זו תשובת הדגמה כללית ממצב לא מקוון, ללא מודל שפה אמיתי.",
        )
    ref, text = first.group(1), first.group(2)
    return LectureAnswerOutput(
        supported=True,
        answer=f"תשובת הדגמה ממצב לא מקוון, על בסיס הקטע {ref} מההרצאה.",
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


def _offline_respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Answer a non-streamed request by calling the output tool once.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, _offline_args(messages))])


async def _offline_stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the output tool call in small chunks, so progress events are real.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas: the tool name first, then the JSON arguments in pieces.
    """
    args = _offline_args(messages)
    yield {0: DeltaToolCall(name=info.output_tools[0].name)}
    for start in range(0, len(args), 40):
        yield {0: DeltaToolCall(json_args=args[start : start + 40])}
