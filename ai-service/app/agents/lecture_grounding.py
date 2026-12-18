"""The grounding check shared by the lecture analysis agents: real segments, verbatim quotes."""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.quotes import grounded_quote
from pydantic_ai import ModelRetry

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
    unknown = sorted({index for index, _ in refs} - deps.texts.keys())
    if unknown:
        listed = LIST_SEPARATOR.join(str(index) for index in unknown)
        raise reject(deps, [lecture_prompts.RETRY_UNKNOWN_SEGMENT.format(unknown=listed)])
    quotes: list[str] = []
    invented: set[int] = set()
    for index, quote in refs:
        grounded = grounded_quote(quote, deps.texts[index], limit)
        if grounded is None:
            invented.add(index)
        else:
            quotes.append(grounded)
    if invented:
        listed = LIST_SEPARATOR.join(str(index) for index in sorted(invented))
        raise reject(deps, [lecture_prompts.RETRY_NOT_VERBATIM.format(indices=listed)])
    return quotes
