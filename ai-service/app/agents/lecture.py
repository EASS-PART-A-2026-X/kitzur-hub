"""The lecture agent and its grounding validator."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.ai_stream import CitationOutput, LectureAnswerOutput
from kitzur_contracts.limits import MAX_CITATIONS, QUOTE_MAX
from kitzur_contracts.quotes import clip_quote, normalize_quote
from pydantic_ai import Agent, ModelRetry, RunContext
from pydantic_ai.models import Model
from pydantic_ai.models.function import FunctionModel

from app.offline import offline_respond, offline_stream
from app.settings import LECTURE_MAX_TOKENS, build_model_settings, get_settings


@dataclass
class LectureAgentDeps:
    """Per-run data the lecture output validator needs.

    Attributes:
        texts: Excerpt text per segment ref sent in this request; citations may use only these
            refs, and each quote must appear verbatim in its excerpt.
        on_retry: Called with the retry number and reason before the validator asks for a retry.
    """

    texts: dict[str, str]
    on_retry: Callable[[int, str], None] | None = None


# Developer note: TestModel fills every string with "a", which can never pass the citation
# validator, so the keyless demo uses a FunctionModel that cites a real excerpt instead.
_lecture_model: Model | str = (
    FunctionModel(offline_respond, stream_function=offline_stream, model_name="test")
    if get_settings().ai_model == "test"
    else get_settings().ai_model
)


lecture_agent = Agent(
    _lecture_model,
    deps_type=LectureAgentDeps,
    output_type=LectureAnswerOutput,
    instructions=(
        "ענה על שאלת הסטודנט רק מתוך קטעי ההרצאה שסופקו, בפורמט [S1 | 12:30 | מרצה] טקסט. "
        "אם התשובה נמצאת בקטעים: supported=true, answer בעברית בשלושה עד חמישה משפטים, "
        f"citations עם 1 עד {MAX_CITATIONS} פריטים שמשתמשים רק במזהי segment_ref שסופקו "
        f"וציטוט מילולי קצר מהקטע (עד {QUOTE_MAX} תווים), general_answer=null. "
        "אם התשובה לא נמצאת בקטעים: supported=false, answer=null, citations=[], "
        "ו-general_answer תשובת ידע כללי קצרה בעברית (שניים עד שלושה משפטים) שלא מזכירה את ההרצאות."
    ),
    retries=1,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, LECTURE_MAX_TOKENS),
)


def _retry(ctx: RunContext[LectureAgentDeps], reason: str) -> ModelRetry:
    """Report a validator retry and build the exception that asks the model to try again.

    Developer note: on the last attempt no retry follows, so reporting one would mislead the
    client; the run then fails with an error event instead.

    Args:
        ctx: The run context of the output validator.
        reason: Why the output was rejected; also sent to the model.

    Returns:
        The ``ModelRetry`` for the caller to raise.
    """
    if ctx.deps.on_retry is not None and ctx.retry < ctx.max_retries:
        ctx.deps.on_retry(ctx.retry + 1, reason)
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
            raise _retry(ctx, "supported=false requires a non-empty general_answer")
        return output.model_copy(update={"answer": None, "citations": []})

    if not (output.answer or "").strip():
        raise _retry(ctx, "supported=true requires a non-empty answer")
    if not output.citations:
        raise _retry(ctx, "supported=true requires at least one citation")
    texts = ctx.deps.texts
    unknown = sorted({c.segment_ref for c in output.citations} - texts.keys())
    if unknown:
        allowed = ", ".join(sorted(texts))
        raise _retry(ctx, f"unknown segment_ref {', '.join(unknown)}; use only: {allowed}")
    invented = sorted(
        {
            c.segment_ref
            for c in output.citations
            if normalize_quote(c.quote) not in normalize_quote(texts[c.segment_ref])
        }
    )
    if invented:
        refs = ", ".join(invented)
        raise _retry(ctx, f"quote for {refs} is not verbatim from that excerpt; copy its words")
    unique: dict[str, CitationOutput] = {}
    for citation in output.citations:
        quote = clip_quote(" ".join(citation.quote.split()))
        unique.setdefault(citation.segment_ref, citation.model_copy(update={"quote": quote}))
    citations = list(unique.values())[:MAX_CITATIONS]
    return output.model_copy(update={"citations": citations, "general_answer": None})
