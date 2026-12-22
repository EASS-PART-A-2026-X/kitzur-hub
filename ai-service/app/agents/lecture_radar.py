"""The radar agent: confirms which regex candidate windows are real exam hints."""

from kitzur_contracts.lecture_analysis import RadarClassifyDraft
from pydantic_ai import Agent, PromptedOutput, RunContext

from app import lecture_prompts
from app.agents.lecture_grounding import (
    LECTURE_ANALYSIS_RETRIES,
    GroundingDeps,
    grounded_or_dropped,
)
from app.mode import ModelPlan
from app.offline_lecture import offline_radar_args
from app.settings import LECTURE_RADAR_MAX_TOKENS

RADAR_PLAN = ModelPlan(LECTURE_RADAR_MAX_TOKENS, offline_radar_args)

# Developer note: PromptedOutput like the question agent: nested lists of objects come back as
# plain JSON text more reliably than as output tool arguments on OpenRouter reasoning models.
radar_agent = Agent(
    RADAR_PLAN.model(),
    deps_type=GroundingDeps,
    output_type=PromptedOutput(RadarClassifyDraft),
    instructions=lecture_prompts.RADAR_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=RADAR_PLAN.model_settings(),
)


@radar_agent.output_validator
def radar_grounded(
    ctx: RunContext[GroundingDeps], output: RadarClassifyDraft
) -> RadarClassifyDraft:
    """Accept hits only on provided window segments, quoting them word for word.

    Hits still ungrounded after the retry are dropped and the rest are kept.

    Args:
        ctx: The run context, holding the window segments' texts.
        output: The validated hits.

    Returns:
        The grounded hits with normalized quotes.

    Raises:
        ModelRetry: A hit names an unknown segment or invents its quote, before the last attempt.
    """
    quotes = grounded_or_dropped(ctx, [(hit.segment_index, hit.quote) for hit in output.hits])
    hits = [
        hit.model_copy(update={"quote": quote})
        for hit, quote in zip(output.hits, quotes, strict=True)
        if quote is not None
    ]
    return RadarClassifyDraft(hits=hits)
