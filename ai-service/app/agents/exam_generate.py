"""The question agent: writes one mock exam question from its template question."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.limits import EXAM_RUBRIC_ITEMS_MAX, EXAM_RUBRIC_ITEMS_MIN
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import AnswerType, leaf_parts
from kitzur_contracts.solver_inputs import SOLVER_INPUT_KIND
from kitzur_contracts.templates import (
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)
from pydantic_ai import Agent, ModelRetry, PromptedOutput, RunContext

from app import exam_prompts
from app.exam_shapes import part_shape, shapes_match
from app.offline import offline_model
from app.offline_exam_drafts import offline_generate_args
from app.settings import EXAM_GENERATE_MAX_TOKENS, build_model_settings, get_settings

# Two retries: a draft fixed here is far cheaper than a backend retry, which regenerates it all.
GENERATE_RETRIES = 2


@dataclass
class GenerateAgentDeps:
    """Per-run data the question validator needs.

    Attributes:
        template_question: The template question the draft must follow.
        on_retry: Called with the reason before the validator asks for a retry.
    """

    template_question: TemplateQuestion
    on_retry: Callable[[str], None]


# Developer note: PromptedOutput (JSON in plain text) instead of the default output tool. On
# OpenRouter GLM models the nested dict of discriminated unions (solver_bundles) made the model
# double-encode it as a JSON string inside the tool arguments and burn the whole token budget
# reasoning; as prompted text the same draft came back in one try.
_EXAM_MODEL = get_settings().resolved_exam_model()
generate_agent = Agent(
    offline_model(offline_generate_args, _EXAM_MODEL),
    deps_type=GenerateAgentDeps,
    output_type=PromptedOutput(GeneratedQuestionDraft),
    instructions=exam_prompts.GENERATE_INSTRUCTIONS,
    retries=GENERATE_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(_EXAM_MODEL, EXAM_GENERATE_MAX_TOKENS),
)


def _solver_issue(
    leaf: TemplatePart, draft: GeneratedQuestionDraft, shown: dict[str, set[str]]
) -> str | None:
    """Return why a solver part's bundle is missing, of the wrong kind or not shown."""
    bundle_id = draft.part_solvers.get(leaf.id)
    if bundle_id is None:
        return exam_prompts.RETRY_NO_BUNDLE.format(part_id=leaf.id, solver=leaf.solver_kind)
    expected = SOLVER_INPUT_KIND[leaf.solver_kind]
    got = draft.solver_bundles[bundle_id].kind
    if got != expected:
        return exam_prompts.RETRY_WRONG_BUNDLE.format(
            part_id=leaf.id, solver=leaf.solver_kind, expected=expected, got=got
        )
    if bundle_id not in shown.get(leaf.id, set()):
        return exam_prompts.RETRY_BUNDLE_NOT_SHOWN.format(part_id=leaf.id, bundle=bundle_id)
    return None


def template_issues(template: TemplateQuestion, draft: GeneratedQuestionDraft) -> list[str]:
    """List every way a draft breaks its template question.

    Developer note: the contract model already checks the draft on its own; this checks it
    against the template (structure, solver bundles, rubric size), so a broken draft is sent
    back to the model here instead of costing a whole backend retry.

    Args:
        template: The template question.
        draft: The generated question.

    Returns:
        One retry reason per problem, empty when the draft follows the template.
    """
    if draft.choose_k != template.choose_k:
        return [exam_prompts.RETRY_CHOOSE_K.format(expected=template.choose_k, got=draft.choose_k)]
    expected = [part_shape(part) for part in template.parts]
    got = [part_shape(part) for part in draft.parts]
    if not shapes_match(expected, got):
        return [exam_prompts.RETRY_PART_SHAPE.format(expected=expected, got=got)]
    shown = {
        sub.id: {*part.stimulus_refs, *sub.stimulus_refs}
        for part in draft.parts
        for sub in (part.sub_parts or [part])
    }
    issues = [
        issue
        for leaf in template_leaf_parts(template.parts)
        if leaf.solver_kind != SolverKind.NONE
        and (issue := _solver_issue(leaf, draft, shown)) is not None
    ]
    issues += [
        exam_prompts.RETRY_RUBRIC_SIZE.format(
            part_id=leaf.id,
            low=EXAM_RUBRIC_ITEMS_MIN,
            high=EXAM_RUBRIC_ITEMS_MAX,
            count=len(leaf.rubric),
        )
        for leaf in leaf_parts(draft.parts)
        if leaf.answer_type == AnswerType.RUBRIC
        and not EXAM_RUBRIC_ITEMS_MIN <= len(leaf.rubric) <= EXAM_RUBRIC_ITEMS_MAX
    ]
    return issues


@generate_agent.output_validator
def follows_template(
    ctx: RunContext[GenerateAgentDeps], output: GeneratedQuestionDraft
) -> GeneratedQuestionDraft:
    """Accept a draft only when it follows its template question.

    Args:
        ctx: The run context, holding the template question.
        output: The validated draft.

    Returns:
        The draft unchanged.

    Raises:
        ModelRetry: The draft breaks the template; the reason lists every problem.
    """
    issues = template_issues(ctx.deps.template_question, output)
    if issues:
        reason = exam_prompts.RETRY_REASON_SEPARATOR.join(issues)
        ctx.deps.on_retry(reason)
        raise ModelRetry(reason)
    return output
