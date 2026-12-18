"""The template agent: extracts an exam template from a course's past exams."""

from kitzur_contracts.templates import ExamTemplateSpec
from pydantic_ai import Agent

from app import prompts
from app.mode import ModelPlan
from app.offline import offline_template_args
from app.settings import TEMPLATE_MAX_TOKENS

# Developer note: the output type is the contract model itself, so every template invariant
# (point sums, solver formats, shared stimulus order, the cap) is checked by Pydantic AI and a
# broken template is sent back to the model, with the validation errors, up to TEMPLATE_RETRIES
# times.
# Two retries: a long exam often breaks one point sum, and fixing it can break another.
TEMPLATE_RETRIES = 2

TEMPLATE_PLAN = ModelPlan(TEMPLATE_MAX_TOKENS, offline_template_args)
template_agent = Agent(
    TEMPLATE_PLAN.model(),
    output_type=ExamTemplateSpec,
    instructions=prompts.TEMPLATE_INSTRUCTIONS,
    retries=TEMPLATE_RETRIES,
    defer_model_check=True,
    model_settings=TEMPLATE_PLAN.model_settings(),
)
