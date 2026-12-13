"""The lecture agent and its grounding validator."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import MAX_CITATIONS
from kitzur_contracts.quotes import clip_quote, grounded_quote
from pydantic_ai import Agent, ModelRetry, RunContext

from app import prompts
from app.offline import offline_lecture_args, offline_model
from app.settings import LECTURE_MAX_TOKENS, build_model_settings, get_settings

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


lecture_agent = Agent(
    offline_model(offline_lecture_args),
    deps_type=LectureAgentDeps,
    output_type=LectureAnswerOutput,
    instructions=prompts.LECTURE_INSTRUCTIONS,
    retries=LECTURE_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, LECTURE_MAX_TOKENS),
)


def _retry(ctx: RunContext[LectureAgentDeps], reason: str) -> ModelRetry:
    """Report a rejected answer and build the exception that asks the model to try again.

    Args:
        ctx: The run context of the output validator.
        reason: Why the output was rejected; also sent to the model.

    Returns:
        The ``ModelRetry`` for the caller to raise.
    """
    ctx.deps.on_retry(reason)
    return ModelRetry(reason)


@lecture_agent.output_validator
def check_grounding(
    ctx: RunContext[LectureAgentDeps], output: LectureAnswerOutput
) -> LectureAnswerOutput:
    """Check the answer shape and that every citation points at a provided excerpt.

    Args:
        ctx: The run context, holding the allowed segment refs.
        output: The structured output from the model.

    Returns:
        The normalized output.

    Raises:
        ModelRetry: The output is missing required parts, cites an unknown segment, or
            quotes words that are not in the cited excerpt.
    """
    if not output.supported:
        if not (output.general_answer or "").strip():
            raise _retry(ctx, prompts.RETRY_NO_GENERAL_ANSWER)
        return output.model_copy(update={"answer": None, "citations": []})

    if not (output.answer or "").strip():
        raise _retry(ctx, prompts.RETRY_NO_ANSWER)
    if not output.citations:
        raise _retry(ctx, prompts.RETRY_NO_CITATIONS)
    texts = ctx.deps.texts
    unknown = sorted({c.segment_ref for c in output.citations} - texts.keys())
    if unknown:
        allowed = ", ".join(sorted(texts))
        raise _retry(
            ctx, prompts.RETRY_UNKNOWN_REF.format(unknown=", ".join(unknown), allowed=allowed)
        )
    # The same check as the backend's guard: a quote that normalizes to nothing (such as "...")
    # is a substring of every excerpt, so a plain "in" test would wave it through here and the
    # backend would then drop it as an invalid citation that the model never got to retry.
    invented = sorted(
        {
            c.segment_ref
            for c in output.citations
            if grounded_quote(c.quote, texts[c.segment_ref]) is None
        }
    )
    if invented:
        refs = ", ".join(invented)
        raise _retry(ctx, prompts.RETRY_NOT_VERBATIM.format(refs=refs))
    unique: dict[str, CitationOutput] = {}
    for citation in output.citations:
        quote = clip_quote(" ".join(citation.quote.split()))
        unique.setdefault(citation.segment_ref, citation.model_copy(update={"quote": quote}))
    citations = list(unique.values())[:MAX_CITATIONS]
    return output.model_copy(update={"citations": citations, "general_answer": None})
