"""The overview agent: one overview paragraph and a glossary over all of a lecture's sections."""

from kitzur_contracts.lecture_summary import SummaryOverviewDraft
from pydantic_ai import Agent, PromptedOutput

from app import summary_prompts
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES
from app.mode import ModelPlan
from app.offline_summary import offline_overview_args
from app.settings import LECTURE_OVERVIEW_MAX_TOKENS

OVERVIEW_PLAN = ModelPlan(LECTURE_OVERVIEW_MAX_TOKENS, offline_overview_args)
overview_agent = Agent(
    OVERVIEW_PLAN.model(),
    output_type=PromptedOutput(SummaryOverviewDraft),
    instructions=summary_prompts.OVERVIEW_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=OVERVIEW_PLAN.model_settings(),
)
