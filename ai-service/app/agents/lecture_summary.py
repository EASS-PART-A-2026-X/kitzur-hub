"""The summary agent: summarizes transcript segments or merges chunk summaries into one."""

from kitzur_contracts.lecture_analysis import LectureSummaryDraft
from pydantic_ai import Agent, PromptedOutput, RunContext

from app import lecture_prompts
from app.agents.lecture_grounding import (
    LECTURE_ANALYSIS_RETRIES,
    GroundingDeps,
    grounded_quotes,
)
from app.mode import ModelPlan
from app.offline_lecture import offline_summary_args
from app.settings import LECTURE_SUMMARY_MAX_TOKENS

SUMMARY_PLAN = ModelPlan(LECTURE_SUMMARY_MAX_TOKENS, offline_summary_args)
summary_agent = Agent(
    SUMMARY_PLAN.model(),
    deps_type=GroundingDeps,
    output_type=PromptedOutput(LectureSummaryDraft),
    instructions=lecture_prompts.SUMMARY_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=SUMMARY_PLAN.model_settings(),
)


@summary_agent.output_validator
def summary_grounded(
    ctx: RunContext[GroundingDeps], output: LectureSummaryDraft
) -> LectureSummaryDraft:
    """Accept sections only on provided segments (or merged sections), quoted word for word.

    Args:
        ctx: The run context, holding the quotable text of each allowed ``segment_index``.
        output: The validated summary.

    Returns:
        The summary with normalized quotes.

    Raises:
        ModelRetry: A section names an unknown segment or invents its quote.
    """
    refs = [(section.segment_index, section.quote) for section in output.sections]
    quotes = grounded_quotes(ctx.deps, refs)
    sections = [
        section.model_copy(update={"quote": quote})
        for section, quote in zip(output.sections, quotes, strict=True)
    ]
    return output.model_copy(update={"sections": sections})
