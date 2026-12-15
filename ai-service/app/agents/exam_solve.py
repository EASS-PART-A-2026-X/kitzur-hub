"""The solve agent: answers a question's choice and final parts without seeing their keys."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.exam_stream import SolvePartsRequest
from kitzur_contracts.mock_exams import SolvedPartAnswer, SolvePartsDraft
from kitzur_contracts.questions import PartPublic
from pydantic_ai import Agent, ModelRetry, RunContext
from pydantic_ai.models import Model
from pydantic_ai.models.function import FunctionModel

from app import exam_prompts
from app.exam_shapes import public_leaves
from app.offline_exams import offline_solve_respond, offline_solve_stream
from app.settings import EXAM_SOLVE_MAX_TOKENS, OFFLINE_MODEL, build_model_settings, get_settings

SOLVE_RETRIES = 2


@dataclass
class SolveAgentDeps:
    """Per-run data the answer validator needs.

    Attributes:
        request: The solve request: the parts and which of them to answer.
        on_retry: Called with the reason before the validator asks for a retry.
    """

    request: SolvePartsRequest
    on_retry: Callable[[str], None]


_solve_model: Model | str = (
    FunctionModel(
        offline_solve_respond, stream_function=offline_solve_stream, model_name=OFFLINE_MODEL
    )
    if get_settings().ai_model == OFFLINE_MODEL
    else get_settings().ai_model
)

solve_agent = Agent(
    _solve_model,
    deps_type=SolveAgentDeps,
    output_type=SolvePartsDraft,
    instructions=exam_prompts.SOLVE_INSTRUCTIONS,
    retries=SOLVE_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, EXAM_SOLVE_MAX_TOKENS),
)


def _answer_issue(answer: SolvedPartAnswer, leaf: PartPublic) -> str | None:
    """Return why one answer does not fit its part, or None."""
    if answer.answer_type != leaf.answer_type:
        return exam_prompts.RETRY_ANSWER_TYPE.format(
            part_id=leaf.id, expected=leaf.answer_type, got=answer.answer_type
        )
    if answer.chosen_index is not None and answer.chosen_index >= len(leaf.options):
        return exam_prompts.RETRY_CHOICE_INDEX.format(part_id=leaf.id, count=len(leaf.options))
    if answer.final_key is not None and answer.final_key.format != leaf.final_format:
        return exam_prompts.RETRY_FINAL_FORMAT.format(part_id=leaf.id, expected=leaf.final_format)
    return None


def answer_issues(request: SolvePartsRequest, solution: SolvePartsDraft) -> list[str]:
    """List every way a solution misses its target parts.

    Args:
        request: The solve request.
        solution: The model's answers.

    Returns:
        One retry reason per problem, empty when every target part is answered in its shape.
    """
    expected = sorted(request.target_part_ids)
    got = sorted(answer.part_id for answer in solution.answers)
    if expected != got:
        return [exam_prompts.RETRY_ANSWER_TARGETS.format(expected=expected, got=got)]
    leaves = public_leaves(request.parts)
    return [
        issue
        for answer in solution.answers
        if (issue := _answer_issue(answer, leaves[answer.part_id])) is not None
    ]


@solve_agent.output_validator
def answers_targets(ctx: RunContext[SolveAgentDeps], output: SolvePartsDraft) -> SolvePartsDraft:
    """Accept a solution only when it answers exactly the target parts, each in its shape.

    Args:
        ctx: The run context, holding the request.
        output: The validated answers.

    Returns:
        The answers unchanged.

    Raises:
        ModelRetry: A target is missing or extra, or an answer does not fit its part.
    """
    issues = answer_issues(ctx.deps.request, output)
    if issues:
        reason = exam_prompts.RETRY_REASON_SEPARATOR.join(issues)
        ctx.deps.on_retry(reason)
        raise ModelRetry(reason)
    return output
