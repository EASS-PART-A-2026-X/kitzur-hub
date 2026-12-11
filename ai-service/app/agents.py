"""Pydantic AI agents. The model comes from ``AI_MODEL``."""

import os
import re
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass

from pydantic_ai import Agent, ModelRetry, RunContext
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models import Model
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel
from pydantic_ai.models.openrouter import OpenRouterModelSettings
from pydantic_ai.settings import ModelSettings

from app.schemas import MAX_CITATIONS, QUOTE_MAX, CitationOutput, LectureAnswerOutput

GENERAL_MAX_TOKENS = 1000
LECTURE_MAX_TOKENS = 2000


def resolve_model_name(raw: str | None) -> str:
    """Normalize ``AI_MODEL`` into a Pydantic AI model identifier.

    Developer note: OpenRouter model slugs are written ``vendor/model`` (for example
    ``z-ai/glm-5.3-flash``), whereas Pydantic AI requires a ``provider:`` prefix. Accepting
    a bare ``vendor/model`` slug avoids silent ``UserError`` failures when ``.env`` omits it.

    Args:
        raw: Value of ``AI_MODEL`` from the environment.

    Returns:
        ``"test"`` or a provider-prefixed model identifier.
    """
    name = (raw or "").strip()
    if not name or name == "test":
        return "test"
    if ":" not in name and "/" in name:
        return f"openrouter:{name}"
    return name


def build_model_settings(model: str, max_tokens: int) -> ModelSettings:
    """Build per-agent model settings, capping reasoning effort on OpenRouter.

    Developer note: reasoning models such as ``z-ai/glm-5.3-flash`` require reasoning and
    bill reasoning tokens inside ``max_tokens``. Capping effort to ``low`` with an ample
    token budget prevents ``OutputTokenLimitExceeded`` and mid-word Hebrew truncation.

    Args:
        model: Normalized model name.
        max_tokens: Maximum combined output tokens for the agent.

    Returns:
        Model settings suitable for the configured provider.
    """
    if model.startswith("openrouter:"):
        return OpenRouterModelSettings(
            max_tokens=max_tokens,
            openrouter_reasoning={"effort": "low"},
        )
    return ModelSettings(max_tokens=max_tokens)


# "test" = the built-in TestModel: no network, no key, no cost. A real run uses an
# OpenRouter slug (bare or "openrouter:" prefixed) with OPENROUTER_API_KEY set.
AI_MODEL = resolve_model_name(os.getenv("AI_MODEL"))

# The backend labels this answer as "not from the lectures" and never attaches citations.
general_agent = Agent(
    AI_MODEL,
    output_type=str,
    instructions=(
        "ענה בעברית, בקצרה (עד ארבעה משפטים), על שאלה של סטודנט. "
        "התשובה היא ידע כללי ולא ציטוט של המרצה, לכן אל תייחס אותה להרצאות."
    ),
    # Resolve the model at the first run, so a missing key never breaks imports or tests.
    defer_model_check=True,
    model_settings=build_model_settings(AI_MODEL, GENERAL_MAX_TOKENS),
)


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


# A question containing this marker makes the offline demo model answer "not in the lectures".
OFFLINE_UNSUPPORTED_MARKER = "[offline-unsupported]"
_SEGMENT_LINE = re.compile(r"^\[([^\s|\]]+) \| [^\]]*\] (.+)$", re.MULTILINE)


def _offline_output(prompt: str) -> LectureAnswerOutput:
    """Build a deterministic, citation-valid answer from the first excerpt in the prompt.

    Args:
        prompt: The user prompt built by the ``/answer/lecture`` endpoint.

    Returns:
        A supported answer citing the first excerpt, or an unsupported one with a general answer.
    """
    first = _SEGMENT_LINE.search(prompt)
    if first is None or OFFLINE_UNSUPPORTED_MARKER in prompt:
        return LectureAnswerOutput(
            supported=False,
            general_answer="זו תשובת הדגמה כללית ממצב לא מקוון, ללא מודל שפה אמיתי.",
        )
    ref, text = first.group(1), first.group(2)
    return LectureAnswerOutput(
        supported=True,
        answer=f"תשובת הדגמה ממצב לא מקוון, על בסיס הקטע {ref} מההרצאה.",
        citations=[CitationOutput(segment_ref=ref, quote=text[:QUOTE_MAX])],
    )


def _first_user_prompt(messages: list[ModelMessage]) -> str:
    """Return the text of the first user prompt in the history.

    Args:
        messages: The messages sent to the model so far (retries append to them).

    Returns:
        The prompt text, or an empty string if there is none.
    """
    for message in messages:
        if isinstance(message, ModelRequest):
            for part in message.parts:
                if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                    return part.content
    return ""


def _offline_args(messages: list[ModelMessage]) -> str:
    """Serialize the offline answer as output tool arguments.

    Args:
        messages: The messages sent to the model so far.

    Returns:
        The answer as a JSON object string.
    """
    return _offline_output(_first_user_prompt(messages)).model_dump_json()


def _offline_respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """Answer a non-streamed request by calling the output tool once.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Returns:
        A response holding a single output tool call.
    """
    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, _offline_args(messages))])


async def _offline_stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[DeltaToolCalls]:
    """Stream the output tool call in small chunks, so progress events are real.

    Args:
        messages: The messages sent to the model so far.
        info: The agent's tools, including the output tool.

    Yields:
        Tool call deltas: the tool name first, then the JSON arguments in pieces.
    """
    args = _offline_args(messages)
    yield {0: DeltaToolCall(name=info.output_tools[0].name)}
    for start in range(0, len(args), 40):
        yield {0: DeltaToolCall(json_args=args[start : start + 40])}


# Developer note: TestModel fills every string with "a", which can never pass the citation
# validator, so the keyless demo uses a FunctionModel that cites a real excerpt instead.
_lecture_model: Model | str = (
    FunctionModel(_offline_respond, stream_function=_offline_stream, model_name="test")
    if AI_MODEL == "test"
    else AI_MODEL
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
    model_settings=build_model_settings(AI_MODEL, LECTURE_MAX_TOKENS),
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


# Quote marks and ellipses a model adds around or inside a quote; mirrors the backend.
QUOTE_TRIM = ".…\"'״׳ "


def _normalize(text: str) -> str:
    """Collapse whitespace and strip quote marks so a faithful quote compares equal.

    Args:
        text: Quote or excerpt.

    Returns:
        The normalized text.
    """
    return " ".join(text.split()).strip(QUOTE_TRIM)


def _clip(quote: str) -> str:
    """Cut a quote to ``QUOTE_MAX`` characters, keeping a verbatim prefix.

    Args:
        quote: Quote with whitespace collapsed.

    Returns:
        The quote, shortened at a word boundary when it is too long.
    """
    if len(quote) <= QUOTE_MAX:
        return quote
    head = quote[:QUOTE_MAX]
    space = head.rfind(" ")
    return head[:space] if space > 0 else head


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
            if _normalize(c.quote) not in _normalize(texts[c.segment_ref])
        }
    )
    if invented:
        refs = ", ".join(invented)
        raise _retry(ctx, f"quote for {refs} is not verbatim from that excerpt; copy its words")
    unique: dict[str, CitationOutput] = {}
    for citation in output.citations:
        quote = _clip(" ".join(citation.quote.split()))
        unique.setdefault(citation.segment_ref, citation.model_copy(update={"quote": quote}))
    citations = list(unique.values())[:MAX_CITATIONS]
    return output.model_copy(update={"citations": citations, "general_answer": None})
