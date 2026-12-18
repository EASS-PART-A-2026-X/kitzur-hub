"""The practice cards agent: writes grounded multiple-choice flashcards from a lecture."""

from kitzur_contracts.card_quality import card_flaws
from kitzur_contracts.lecture_analysis import PracticeCardsDraft
from kitzur_contracts.limits import LECTURE_CARDS_MAX, LECTURE_CARDS_MIN
from kitzur_contracts.messages import LIST_SEPARATOR
from pydantic_ai import Agent, PromptedOutput, RunContext

from app import lecture_prompts
from app.agents.lecture_grounding import (
    LECTURE_ANALYSIS_RETRIES,
    GroundingDeps,
    grounded_quotes,
    reject,
)
from app.mode import ModelPlan
from app.offline_lecture import offline_cards_args
from app.settings import LECTURE_CARDS_MAX_TOKENS

CARDS_PLAN = ModelPlan(LECTURE_CARDS_MAX_TOKENS, offline_cards_args)
cards_agent = Agent(
    CARDS_PLAN.model(),
    deps_type=GroundingDeps,
    output_type=PromptedOutput(PracticeCardsDraft),
    instructions=lecture_prompts.CARDS_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=CARDS_PLAN.model_settings(),
)


def card_bounds(target_count: int | None) -> tuple[int, int]:
    """Return the fewest and most cards a set may have.

    Args:
        target_count: The count an on-demand practice request asked for, or ``None``.

    Returns:
        ``1`` to the requested count on demand, else ``LECTURE_CARDS_MIN`` to
        ``LECTURE_CARDS_MAX``.
    """
    if target_count is None:
        return LECTURE_CARDS_MIN, LECTURE_CARDS_MAX
    return 1, target_count


def cards_issues(output: PracticeCardsDraft, target_count: int | None = None) -> list[str]:
    """List why a card set breaks the expected card count.

    Args:
        output: The validated cards.
        target_count: The count an on-demand practice request asked for, or ``None``.

    Returns:
        One retry reason per problem, empty when the set is acceptable.
    """
    issues = []
    low, high = card_bounds(target_count)
    count = len(output.cards)
    if not low <= count <= high:
        issues.append(lecture_prompts.RETRY_CARDS_COUNT.format(low=low, high=high, count=count))
    return issues


@cards_agent.output_validator
def cards_grounded(
    ctx: RunContext[GroundingDeps], output: PracticeCardsDraft
) -> PracticeCardsDraft:
    """Accept a counted set of choice cards, each quoting a provided segment word for word.

    Developer note: a card is grounded by its own ``segment_index`` and quote; the model never
    sees the lecture id, so any grounding it wrote inside the part is dropped. A card on small
    talk or with generic options is dropped too, and the set is retried only when fewer good
    cards remain than the set's minimum (``LECTURE_CARDS_MIN``, or one card for an on-demand
    request), since a retry pays for the whole output again.

    Args:
        ctx: The run context, holding the segments' texts.
        output: The validated cards.

    Returns:
        The good cards with normalized quotes and no part grounding.

    Raises:
        ModelRetry: Too few or too many cards, an unknown segment, an invented quote, or too
            few cards left after the quality gate.
    """
    issues = cards_issues(output, ctx.deps.target_count)
    if issues:
        raise reject(ctx.deps, issues)
    quotes = grounded_quotes(ctx.deps, [(card.segment_index, card.quote) for card in output.cards])
    cards = []
    weak: set[int] = set()
    for card, quote in zip(output.cards, quotes, strict=True):
        text = ctx.deps.texts[card.segment_index]
        if card_flaws(card.prompt, card.part.options, quote, text):
            weak.add(card.segment_index)
            continue
        part = card.part.model_copy(update={"grounding": None})
        cards.append(card.model_copy(update={"quote": quote, "part": part}))
    if len(cards) < card_bounds(ctx.deps.target_count)[0]:
        listed = LIST_SEPARATOR.join(str(index) for index in sorted(weak))
        raise reject(ctx.deps, [lecture_prompts.RETRY_WEAK_CARDS.format(indices=listed)])
    return PracticeCardsDraft(cards=cards)
