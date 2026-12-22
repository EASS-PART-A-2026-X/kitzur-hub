"""The general answer agent: short general knowledge, never attributed to the lectures."""

from pydantic_ai import Agent

from app.mode import ModelPlan
from app.offline import offline_general_args
from app.prompts import GENERAL_INSTRUCTIONS
from app.settings import GENERAL_MAX_TOKENS

GENERAL_PLAN = ModelPlan(GENERAL_MAX_TOKENS, offline_general_args)

# The backend labels this answer as "not from the lectures" and never attaches citations.
general_agent = Agent(
    GENERAL_PLAN.model(),
    output_type=str,
    instructions=GENERAL_INSTRUCTIONS,
    # Resolve the model at the first run, so a missing key never breaks imports or tests.
    defer_model_check=True,
    model_settings=GENERAL_PLAN.model_settings(),
)
