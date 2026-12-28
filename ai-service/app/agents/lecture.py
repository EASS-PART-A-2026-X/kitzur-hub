"""The lecture agent and its grounding validator."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import MAX_CITATIONS
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.quotes import clip_quote, grounded_quote, has_foreign_script
from pydantic_ai import Agent, RunContext

from app import prompts
from app.agents.retry import rejected
from app.mode import ModelPlan
from app.offline import offline_lecture_args
from app.settings import LECTURE_MAX_TOKENS

# One retry: a grounding miss is usually fixed at once, and each retry pays for a full answer.
LECTURE_RETRIES = 1


@dataclass
class LectureAgentDeps:
    """Per-run data the lecture output validator needs.

    Attributes:
        texts: Excerpt text per segment ref sent in this request; citations may use only these
            refs, and each quote must appear verbatim in its excerpt.
        on_retry: Called with the reason before the validator asks for a retry.
    """

    texts: dict[str, str]
    on_retry: Callable[[str], None]


LECTURE_PLAN = ModelPlan(LECTURE_MAX_TOKENS, offline_lecture_args)
lecture_agent = Agent(
    LECTURE_PLAN.model(),
    deps_type=LectureAgentDeps,
    output_type=LectureAnswerOutput,
    instructions=prompts.LECTURE_INSTRUCTIONS,
    retries=LECTURE_RETRIES,
    defer_model_check=True,
    model_settings=LECTURE_PLAN.model_settings(),
)


def _citation_issue(citations: list[CitationOutput], texts: dict[str, str]) -> str | None:
    """Return why some citations are not grounded (unknown refs first), or None."""
    unknown = {c.segment_ref for c in citations} - texts.keys()
    if unknown:
        return prompts.RETRY_UNKNOWN_REF.format(
            unknown=LIST_SEPARATOR.join(sorted(unknown)),
            allowed=LIST_SEPARATOR.join(sorted(texts)),
        )
    invented = {c.segment_ref for c in citations if not _is_grounded(c, texts)}
    if invented:
        return prompts.RETRY_NOT_VERBATIM.format(refs=LIST_SEPARATOR.join(sorted(invented)))
    return None


def _is_grounded(citation: CitationOutput, texts: dict[str, str]) -> bool:
    """Tell whether a citation quotes a provided excerpt word for word.

    Developer note: the same check as the backend's guard. A quote that normalizes to nothing
    (such as "...") is a substring of every excerpt, so a plain "in" test would wave it through
    here and the backend would drop it as a citation the model never got to retry.
    """
    text = texts.get(citation.segment_ref)
    return text is not None and grounded_quote(citation.quote, text) is not None


@lecture_agent.output_validator
def check_grounding(
    ctx: RunContext[LectureAgentDeps], output: LectureAnswerOutput
) -> LectureAnswerOutput:
    """Check the answer shape and that every citation points at a provided excerpt.

    Citations still ungrounded on the last attempt are dropped, as long as one good one is left.

    Args:
        ctx: The run context, holding the allowed segment refs.
        output: The structured output from the model.

    Returns:
        The normalized output.

    Raises:
        ModelRetry: The output is missing required parts, or a citation is ungrounded and the
            model has a retry left or no grounded citation.
    """
    if not output.supported:
        if not (output.general_answer or "").strip():
            raise rejected(ctx.deps.on_retry, prompts.RETRY_NO_GENERAL_ANSWER)
        if has_foreign_script(output.general_answer or ""):
            raise rejected(ctx.deps.on_retry, prompts.RETRY_FOREIGN_SCRIPT)
        return output.model_copy(update={"answer": None, "citations": []})

    if not (output.answer or "").strip():
        raise rejected(ctx.deps.on_retry, prompts.RETRY_NO_ANSWER)
    if has_foreign_script(output.answer or ""):
        raise rejected(ctx.deps.on_retry, prompts.RETRY_FOREIGN_SCRIPT)
    if not output.citations:
        raise rejected(ctx.deps.on_retry, prompts.RETRY_NO_CITATIONS)
    texts = ctx.deps.texts
    grounded = [c for c in output.citations if _is_grounded(c, texts)]
    issue = _citation_issue(output.citations, texts)
    if issue is not None and not (ctx.last_attempt and grounded):
        raise rejected(ctx.deps.on_retry, issue)
    unique: dict[str, CitationOutput] = {}
    for citation in grounded:
        quote = clip_quote(" ".join(citation.quote.split()))
        unique.setdefault(citation.segment_ref, citation.model_copy(update={"quote": quote}))
    citations = list(unique.values())[:MAX_CITATIONS]
    return output.model_copy(update={"citations": citations, "general_answer": None})
