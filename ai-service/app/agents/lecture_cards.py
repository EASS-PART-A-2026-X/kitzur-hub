"""The practice cards agent: writes 3 to 5 grounded multiple-choice flashcards from a lecture."""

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
from app.offline import offline_model
from app.offline_lecture import offline_cards_args
from app.settings import LECTURE_CARDS_MAX_TOKENS, build_model_settings, get_settings

cards_agent = Agent(
    offline_model(offline_cards_args),
    deps_type=GroundingDeps,
    output_type=PromptedOutput(PracticeCardsDraft),
    instructions=lecture_prompts.CARDS_INSTRUCTIONS,
    retries=LECTURE_ANALYSIS_RETRIES,
    defer_model_check=True,
    model_settings=build_model_settings(get_settings().ai_model, LECTURE_CARDS_MAX_TOKENS),
)


def cards_issues(output: PracticeCardsDraft) -> list[str]:
    """List why a card set breaks the expected card count.

    Args:
        output: The validated cards.

    Returns:
        One retry reason per problem, empty when the set is acceptable.
    """
    issues = []
    count = len(output.cards)
    if not LECTURE_CARDS_MIN <= count <= LECTURE_CARDS_MAX:
        issues.append(
            lecture_prompts.RETRY_CARDS_COUNT.format(
                low=LECTURE_CARDS_MIN, high=LECTURE_CARDS_MAX, count=count
            )
        )
    return issues


@cards_agent.output_validator
def cards_grounded(
    ctx: RunContext[GroundingDeps], output: PracticeCardsDraft
) -> PracticeCardsDraft:
    """Accept a counted set of choice cards, each quoting a provided segment word for word.

    Developer note: a card is grounded by its own ``segment_index`` and quote; the model never
    sees the lecture id, so any grounding it wrote inside the part is dropped. A card on small
    talk or with generic options is dropped too, and the set is retried only when fewer than
    ``LECTURE_CARDS_MIN`` good cards remain, since a retry pays for the whole output again.

    Args:
        ctx: The run context, holding the segments' texts.
        output: The validated cards.

    Returns:
        The good cards with normalized quotes and no part grounding.

    Raises:
        ModelRetry: Too few or too many cards, an unknown segment, an invented quote, or too
            few cards left after the quality gate.
    """
    issues = cards_issues(output)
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
    if len(cards) < LECTURE_CARDS_MIN:
        listed = LIST_SEPARATOR.join(str(index) for index in sorted(weak))
        raise reject(ctx.deps, [lecture_prompts.RETRY_WEAK_CARDS.format(indices=listed)])
    return PracticeCardsDraft(cards=cards)
