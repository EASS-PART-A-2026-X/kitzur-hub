"""The general answer agent: short general knowledge, never attributed to the lectures."""

from pydantic_ai import Agent

from app.prompts import GENERAL_INSTRUCTIONS
from app.settings import GENERAL_MAX_TOKENS, build_model_settings, get_settings

# The backend labels this answer as "not from the lectures" and never attaches citations.
general_agent = Agent(
    get_settings().ai_model,
    output_type=str,
    instructions=GENERAL_INSTRUCTIONS,
    # Resolve the model at the first run, so a missing key never breaks imports or tests.
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, GENERAL_MAX_TOKENS),
)
