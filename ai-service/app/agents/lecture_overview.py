"""The overview agent: one overview paragraph and a glossary over all of a lecture's sections."""

from kitzur_contracts.lecture_summary import SummaryOverviewDraft
from pydantic_ai import Agent, PromptedOutput

from app import summary_prompts
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES
from app.offline import offline_model
from app.offline_summary import offline_overview_args
from app.settings import LECTURE_OVERVIEW_MAX_TOKENS, build_model_settings, get_settings

overview_agent = Agent(
    offline_model(offline_overview_args),
    output_type=PromptedOutput(SummaryOverviewDraft),
    instructions=summary_prompts.OVERVIEW_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, LECTURE_OVERVIEW_MAX_TOKENS),
)
