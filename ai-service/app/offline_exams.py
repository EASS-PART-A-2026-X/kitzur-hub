"""The keyless offline models of the mock exam agents, as Pydantic AI function models.

They read the request back out of the prompt and return the drafts and solutions built in
``app.offline_exam_drafts``, streamed in chunks so progress events are real.
"""

from collections.abc import AsyncIterator

from kitzur_contracts.exam_stream import GenerateQuestionRequest, SolvePartsRequest
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCalls

from app import exam_prompts
from app.offline import chunked_call, first_user_prompt
from app.offline_exam_drafts import offline_draft, offline_solution


def _generate_args(messages: list[ModelMessage]) -> str:
    """Serialize the offline draft for the prompt's request as output tool arguments."""
    request = exam_prompts.read_request(first_user_prompt(messages), GenerateQuestionRequest)
    return offline_draft(request).model_dump_json()


def _solve_args(messages: list[ModelMessage]) -> str:
    """Serialize the offline solution for the prompt's request as output tool arguments."""
    request = exam_prompts.read_request(first_user_prompt(messages), SolvePartsRequest)
    return offline_solution(request).model_dump_json()


def offline_generate_respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Return the offline draft in one non-streamed output tool call.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, _generate_args(messages))])


async def offline_generate_stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the offline draft as an output tool call.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas of the draft.
    """
    async for delta in chunked_call(_generate_args(messages), info):
        yield delta


def offline_solve_respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Return the offline solution in one non-streamed output tool call.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, _solve_args(messages))])


async def offline_solve_stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the offline solution as an output tool call.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas of the answers.
    """
    async for delta in chunked_call(_solve_args(messages), info):
        yield delta
