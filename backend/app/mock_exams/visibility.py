"""What a student sees of a mock exam question: its shared stimuli, and parts without spoilers."""

from kitzur_contracts.questions import PartPublic, PartSpec, public_part
from kitzur_contracts.stimuli import Stimulus

from app.models.mock_exam import MockExamQuestion


def shared_stimuli(
    question: MockExamQuestion, by_id: dict[int, MockExamQuestion]
) -> list[Stimulus]:
    """Return the stimuli a question shares, through every earlier question it builds on.

    Developer note: an exam saved before chains were resolved may reuse an id along the chain;
    the nearest question's stimulus is the one its parts meant.

    Args:
        question: Stored question.
        by_id: Every question of the same exam, by id.

    Returns:
        The shared stimuli, the first question's first (empty when it builds on none).
    """
    source = question.shared_stimulus_from_id
    parent = None if source is None else by_id.get(source)
    if parent is None:
        return []
    own = {stimulus.id for stimulus in question.stimuli}
    return [s for s in [*shared_stimuli(parent, by_id), *parent.stimuli] if s.id not in own]


def _without_quotes(part: PartPublic) -> PartPublic:
    """Return a part and its sub-parts without the lecture quotes they are grounded in."""
    grounding = part.grounding
    return part.model_copy(
        update={
            "grounding": grounding and grounding.model_copy(update={"quote": None}),
            "sub_parts": [_without_quotes(sub) for sub in part.sub_parts],
        }
    )


def visible_part(part: PartSpec, *, reveal_quotes: bool) -> PartPublic:
    """Strip a part's keys, and its lecture quotes unless they are revealed.

    Args:
        part: Stored part, with its key.
        reveal_quotes: Whether the student has submitted and may read the lecture quotes.

    Returns:
        The part as the student sees it.
    """
    public = public_part(part)
    return public if reveal_quotes else _without_quotes(public)
