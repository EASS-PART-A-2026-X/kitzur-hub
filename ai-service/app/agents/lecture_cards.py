"""The practice cards agent: writes grounded multiple-choice flashcards from a lecture."""

from kitzur_contracts.card_quality import card_flaws
from kitzur_contracts.lecture_analysis import PracticeCardDraft, PracticeCardsDraft
from kitzur_contracts.messages import LIST_SEPARATOR
from pydantic_ai import Agent, PromptedOutput, RunContext

from app import lecture_prompts
from app.agents.lecture_grounding import (
    LECTURE_ANALYSIS_RETRIES,
    GroundingDeps,
    grounded_or_dropped,
)
from app.agents.retry import rejected
from app.mode import ModelPlan
from app.offline_lecture import offline_cards_args
from app.settings import LECTURE_CARDS_MAX_TOKENS

# Marks that end a question; two prompts differing only in them ask the same thing.
PROMPT_END_MARKS = "?.!: "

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


def _prompt_key(prompt: str) -> str:
    """Return a card question without case, spacing and end marks, to spot repeats."""
    return " ".join(prompt.casefold().split()).rstrip(PROMPT_END_MARKS)


@cards_agent.output_validator
def cards_grounded(
    ctx: RunContext[GroundingDeps], output: PracticeCardsDraft
) -> PracticeCardsDraft:
    """Keep the choice cards that quote a provided segment word for word, each question once.

    Developer note: a card is grounded by its own ``segment_index`` and quote; the model never
    sees the lecture id, so any grounding it wrote inside the part is dropped. A card on small
    talk or with generic options, or one repeating an earlier question, is dropped without a
    retry, since a retry pays for the whole output again. On the last attempt misquoted and
    surplus cards are dropped too, so one bad card never costs the good ones.

    Args:
        ctx: The run context, holding the segments' texts and the requested count.
        output: The validated cards.

    Returns:
        The good cards with normalized quotes and no part grounding, at most the requested count.

    Raises:
        ModelRetry: Too many cards, an unknown segment or an invented quote while a retry is
            left, or no good card.
    """
    limit = ctx.deps.target_count
    count = len(output.cards)
    if limit is not None and count > limit and not ctx.last_attempt:
        reason = lecture_prompts.RETRY_CARDS_COUNT.format(limit=limit, count=count)
        raise rejected(ctx.deps.on_retry, reason)
    refs = [(card.segment_index, card.quote) for card in output.cards]
    quotes = grounded_or_dropped(ctx, refs, need_one=True)
    cards: dict[str, PracticeCardDraft] = {}
    weak: set[int] = set()
    for card, quote in zip(output.cards, quotes, strict=True):
        if quote is None:
            continue
        text = ctx.deps.texts[card.segment_index]
        if card_flaws(card.prompt, card.part.options, quote, text):
            weak.add(card.segment_index)
            continue
        part = card.part.model_copy(update={"grounding": None})
        good = card.model_copy(update={"quote": quote, "part": part})
        cards.setdefault(_prompt_key(card.prompt), good)
    if not cards:
        listed = LIST_SEPARATOR.join(str(index) for index in sorted(weak))
        raise rejected(ctx.deps.on_retry, lecture_prompts.RETRY_WEAK_CARDS.format(indices=listed))
    return PracticeCardsDraft(cards=list(cards.values())[:limit])
