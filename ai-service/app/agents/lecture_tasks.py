"""The lecture tasks agent: extracts grounded student assignments and deadlines from a lecture."""

from kitzur_contracts.lecture_analysis import LectureTasksDraft
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX
from pydantic_ai import Agent, PromptedOutput, RunContext

from app import lecture_prompts
from app.agents.lecture_grounding import (
    LECTURE_ANALYSIS_RETRIES,
    GroundingDeps,
    grounded_quotes,
)
from app.offline import offline_model
from app.offline_lecture import offline_tasks_args
from app.settings import LECTURE_TASKS_MAX_TOKENS, build_model_settings, get_settings

tasks_agent = Agent(
    offline_model(offline_tasks_args),
    deps_type=GroundingDeps,
    output_type=PromptedOutput(LectureTasksDraft),
    instructions=lecture_prompts.TASKS_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, LECTURE_TASKS_MAX_TOKENS),
)


@tasks_agent.output_validator
def tasks_grounded(ctx: RunContext[GroundingDeps], output: LectureTasksDraft) -> LectureTasksDraft:
    """Accept only tasks whose quote appears verbatim in their named transcript segment.

    Args:
        ctx: The run context, holding the segments' texts.
        output: The extracted tasks.

    Returns:
        The tasks with normalized verbatim quotes.

    Raises:
        ModelRetry: Any task cites an unknown segment or an invented quote.
    """
    refs = [(task.segment_index, task.quote) for task in output.tasks]
    quotes = grounded_quotes(ctx.deps, refs, GROUNDING_QUOTE_MAX)
    tasks = [
        task.model_copy(update={"quote": quote})
        for task, quote in zip(output.tasks, quotes, strict=True)
    ]
    return LectureTasksDraft(tasks=tasks)
