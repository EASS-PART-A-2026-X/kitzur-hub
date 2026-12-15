"""The template agent: extracts an exam template from a course's past exams."""

from kitzur_contracts.templates import ExamTemplateSpec
from pydantic_ai import Agent
from pydantic_ai.models import Model
from pydantic_ai.models.function import FunctionModel

from app import prompts
from app.offline import offline_template_respond, offline_template_stream
from app.settings import OFFLINE_MODEL, TEMPLATE_MAX_TOKENS, build_model_settings, get_settings

# Developer note: the output type is the contract model itself, so every template invariant
# (point sums, solver formats, shared stimulus order, the cap) is checked by Pydantic AI and a
# broken template is sent back to the model once, with the validation errors.
_template_model: Model | str = (
    FunctionModel(
        offline_template_respond,
        stream_function=offline_template_stream,
        model_name=OFFLINE_MODEL,
    )
    if get_settings().ai_model == OFFLINE_MODEL
    else get_settings().ai_model
)

TEMPLATE_RETRIES = 2

template_agent = Agent(
    _template_model,
    output_type=ExamTemplateSpec,
    instructions=prompts.TEMPLATE_INSTRUCTIONS,
    retries=TEMPLATE_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, TEMPLATE_MAX_TOKENS),
)
