"""The summary agent: turns one transcript chunk into Kitzur-style sections.

Developer note: there is no output validator. A verbatim-quote check made the model rerun whole
calls on noisy transcripts; the backend places each section at a sent segment instead.
"""

from kitzur_contracts.lecture_summary import ChunkSectionsDraft
from pydantic_ai import Agent, PromptedOutput

from app import summary_prompts
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES
from app.mode import ModelPlan
from app.offline_summary import offline_summary_args
from app.settings import LECTURE_SUMMARY_MAX_TOKENS

SUMMARY_PLAN = ModelPlan(LECTURE_SUMMARY_MAX_TOKENS, offline_summary_args)
summary_agent = Agent(
    SUMMARY_PLAN.model(),
    output_type=PromptedOutput(ChunkSectionsDraft),
    instructions=summary_prompts.SUMMARY_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=SUMMARY_PLAN.model_settings(),
)
