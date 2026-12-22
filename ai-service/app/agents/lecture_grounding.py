"""The grounding check shared by the lecture analysis agents: real segments, verbatim quotes."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.quotes import grounded_quote
from pydantic_ai import ModelRetry, RunContext

from app import lecture_prompts

# One retry: a wrong index or a paraphrased quote is usually fixed at once, and each retry pays
# for the whole output again.
LECTURE_ANALYSIS_RETRIES = 1


@dataclass
class GroundingDeps:
    """Per-run data a lecture analysis validator needs.

    Attributes:
        texts: The text each ``segment_index`` may be quoted from in this request.
        on_retry: Called with the reason before the validator asks for a retry.
        target_count: Most cards an on-demand practice request asked for; ``None`` for the
            lecture analysis card set.
    """

    texts: dict[int, str]
    on_retry: Callable[[str], None]
    target_count: int | None = None


def reject(deps: GroundingDeps, issues: list[str]) -> ModelRetry:
    """Report a rejected output and build the exception that asks the model to try again.

    Args:
        deps: The run's dependencies.
        issues: Every reason the output was rejected; also sent to the model.

    Returns:
        The ``ModelRetry`` for the caller to raise.
    """
    reason = lecture_prompts.RETRY_REASON_SEPARATOR.join(issues)
    deps.on_retry(reason)
    return ModelRetry(reason)


def _check_quotes(
    deps: GroundingDeps, refs: list[tuple[int, str]], limit: int
) -> tuple[list[str | None], str | None]:
    """Ground each (segment_index, quote) pair in its segment.

    Returns:
        The normalized quotes in order, None for an ungrounded pair, and the retry reason when
        any pair is ungrounded (unknown segments first, since they are the plainer mistake).
    """
    quotes = [
        grounded_quote(quote, deps.texts[index], limit) if index in deps.texts else None
        for index, quote in refs
    ]
    unknown = sorted({index for index, _ in refs} - deps.texts.keys())
    if unknown:
        listed = LIST_SEPARATOR.join(str(index) for index in unknown)
        return quotes, lecture_prompts.RETRY_UNKNOWN_SEGMENT.format(unknown=listed)
    invented = {index for (index, _), quote in zip(refs, quotes, strict=True) if quote is None}
    if invented:
        listed = LIST_SEPARATOR.join(str(index) for index in sorted(invented))
        return quotes, lecture_prompts.RETRY_NOT_VERBATIM.format(indices=listed)
    return quotes, None


def grounded_quotes(
    deps: GroundingDeps, refs: list[tuple[int, str]], limit: int = QUOTE_MAX
) -> list[str]:
    """Check that every (segment_index, quote) pair cites a provided segment word for word.

    Args:
        deps: The run's dependencies, holding the quotable texts.
        refs: The output's segment indices and quotes, in output order.
        limit: Longest quote kept.

    Returns:
        The normalized quotes, in the same order.

    Raises:
        ModelRetry: An index was not provided, or a quote is not in its segment.
    """
    quotes, issue = _check_quotes(deps, refs, limit)
    if issue is not None:
        raise reject(deps, [issue])
    return [quote for quote in quotes if quote is not None]


def grounded_or_dropped(
    ctx: RunContext[GroundingDeps], refs: list[tuple[int, str]], limit: int = QUOTE_MAX
) -> list[str | None]:
    """Check quotes like ``grounded_quotes``, but give up on single pairs once no retry is left.

    Developer note: radar and tasks are side features of an analysis, so an item the model still
    misquotes after its retry costs that item, never the run (and with it the summary).

    Args:
        ctx: The run context, holding the quotable texts and the retries used.
        refs: The output's segment indices and quotes, in output order.
        limit: Longest quote kept.

    Returns:
        The normalized quotes, in the same order; None marks an item the caller must drop.

    Raises:
        ModelRetry: A pair is ungrounded and the model has a retry left.
    """
    quotes, issue = _check_quotes(ctx.deps, refs, limit)
    if issue is not None and not ctx.last_attempt:
        raise reject(ctx.deps, [issue])
    return quotes
