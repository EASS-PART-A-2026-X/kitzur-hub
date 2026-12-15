"""The checks a generated mock exam question must pass before it joins an exam (stage 3.8a).

Each check raises ``QuestionRejected`` with feedback the generator can act on; the pipeline sends
that text back to the AI when it retries the question.
"""

import math
import re
from collections.abc import Iterable

from kitzur_contracts.exam_stream import ExamExcerpt
from kitzur_contracts.limits import EXAM_RUBRIC_ITEMS_MAX, EXAM_RUBRIC_ITEMS_MIN
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import (
    POINTS_TOLERANCE,
    AnswerType,
    PartGrounding,
    PartSpec,
    leaf_parts,
)
from kitzur_contracts.quotes import grounded_quote
from kitzur_contracts.stimuli import TextStimulus
from kitzur_contracts.templates import (
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)

from app import messages

# Five-word phrases: long enough that shared course vocabulary rarely repeats by chance.
NGRAM_WORDS = 5
# Above this share of a draft's phrases found in one past exam, the draft is a copy.
NO_COPY_OVERLAP_MAX = 0.45
# A draft with fewer phrases is too short to call a copy: standard instructions such as
# "explain your answer in full" repeat across every exam.
MIN_NO_COPY_NGRAMS = 4
WORD = re.compile(r"\w+")
# Sub-part ids inside one outline bracket, and the texts joined into one for the no-copy check.
WORD_SEPARATOR = " "

type Phrases = set[tuple[str, ...]]


class QuestionRejected(ValueError):
    """A generated question failed a check.

    Attributes:
        reason: What is wrong, worded as feedback the generator can act on.
    """

    def __init__(self, reason: str) -> None:
        """Keep the reason.

        Args:
            reason: What is wrong.
        """
        super().__init__(reason)
        self.reason = reason


def _outline(parts: Iterable[PartSpec] | Iterable[TemplatePart]) -> str:
    """Write part ids with their sub-part ids in brackets, for a structure mismatch message."""
    return LIST_SEPARATOR.join(
        f"{part.id}[{WORD_SEPARATOR.join(sub.id for sub in part.sub_parts)}]" for part in parts
    )


def check_structure(
    template: TemplateQuestion, draft: GeneratedQuestionDraft, parent_ids: set[str]
) -> None:
    """Check that a draft has the template question's exact shape.

    Args:
        template: The template question.
        draft: The generated question.
        parent_ids: Stimulus ids the shared parent question already uses.

    Raises:
        QuestionRejected: ``choose_k``, part ids, answer types, points or rubric sizes differ,
            or an own stimulus id clashes with a parent one.
    """
    if draft.choose_k != template.choose_k:
        raise QuestionRejected(
            messages.QUESTION_CHOOSE_K_MISMATCH.format(
                expected=template.choose_k, got=draft.choose_k
            )
        )
    expected = [(p.id, [s.id for s in p.sub_parts]) for p in template.parts]
    if [(p.id, [s.id for s in p.sub_parts]) for p in draft.parts] != expected:
        raise QuestionRejected(
            messages.QUESTION_PARTS_MISMATCH.format(
                expected=_outline(template.parts), got=_outline(draft.parts)
            )
        )
    wanted = {leaf.id: leaf for leaf in template_leaf_parts(template.parts)}
    for leaf in leaf_parts(draft.parts):
        spec = wanted[leaf.id]
        if (leaf.answer_type, leaf.final_format) != (spec.answer_type, spec.final_format):
            raise QuestionRejected(
                messages.QUESTION_PART_TYPE_MISMATCH.format(
                    part_id=leaf.id, answer_type=spec.answer_type, final_format=spec.final_format
                )
            )
        if not math.isclose(leaf.points, spec.points, abs_tol=POINTS_TOLERANCE):
            raise QuestionRejected(
                messages.QUESTION_PART_POINTS_MISMATCH.format(
                    part_id=leaf.id, expected=spec.points, got=leaf.points
                )
            )
        size = len(leaf.rubric)
        if leaf.answer_type == AnswerType.RUBRIC and not (
            EXAM_RUBRIC_ITEMS_MIN <= size <= EXAM_RUBRIC_ITEMS_MAX
        ):
            raise QuestionRejected(
                messages.QUESTION_RUBRIC_SIZE.format(
                    part_id=leaf.id,
                    low=EXAM_RUBRIC_ITEMS_MIN,
                    high=EXAM_RUBRIC_ITEMS_MAX,
                    count=size,
                )
            )
    clash = sorted(({s.id for s in draft.stimuli} | draft.solver_bundles.keys()) & parent_ids)
    if clash:
        raise QuestionRejected(
            messages.QUESTION_STIMULUS_CLASH_PARENT.format(ids=LIST_SEPARATOR.join(clash))
        )


def _grounding(
    grounding: PartGrounding | None, excerpts: dict[tuple[int, int], ExamExcerpt]
) -> PartGrounding | None:
    """Return a grounding resolved against its excerpt, or None when its quote is not there."""
    if grounding is None or grounding.quote is None:
        return None
    if grounding.lecture_id is None or grounding.segment_index is None:
        return None
    excerpt = excerpts.get((grounding.lecture_id, grounding.segment_index))
    quote = None if excerpt is None else grounded_quote(grounding.quote, excerpt.text)
    if excerpt is None or quote is None:
        return None
    return PartGrounding(
        lecture_id=excerpt.lecture_id,
        segment_index=excerpt.segment_index,
        timestamp=excerpt.timestamp,
        quote=quote,
    )


def count_citations(parts: list[PartSpec]) -> int:
    """Count the groundings left on a question's parts and sub-parts.

    Args:
        parts: Top-level parts.

    Returns:
        How many parts and sub-parts carry a grounding.
    """
    return sum(item.grounding is not None for part in parts for item in (part, *part.sub_parts))


def ground_parts(parts: list[PartSpec], excerpts: list[ExamExcerpt]) -> list[PartSpec]:
    """Keep only the groundings whose quote appears word for word in their excerpt.

    Developer note: a grounding becomes a "rewatch 34:10" link, so an invented quote or a
    segment the generator was never shown is cleared rather than trusted. The timestamp is
    taken from the excerpt, never from the model.

    Args:
        parts: The draft's parts.
        excerpts: The lecture excerpts the generator was given.

    Returns:
        The parts with checked groundings.

    Raises:
        QuestionRejected: Excerpts were given but no grounding survived.
    """
    by_key = {(e.lecture_id, e.segment_index): e for e in excerpts}

    def checked(part: PartSpec) -> PartSpec:
        """Return the part and its sub-parts with checked groundings."""
        return part.model_copy(
            update={
                "grounding": _grounding(part.grounding, by_key),
                "sub_parts": [checked(sub) for sub in part.sub_parts],
            }
        )

    grounded = [checked(part) for part in parts]
    if excerpts and not count_citations(grounded):
        raise QuestionRejected(messages.QUESTION_NOT_GROUNDED)
    return grounded


def phrases(text: str) -> Phrases:
    """Return a text's normalized five-word phrases.

    Args:
        text: Any text.

    Returns:
        Every run of ``NGRAM_WORDS`` lowercased words.
    """
    words = WORD.findall(text.lower())
    return {tuple(words[i : i + NGRAM_WORDS]) for i in range(len(words) - NGRAM_WORDS + 1)}


def check_no_copy(draft: GeneratedQuestionDraft, past_exams: list[Phrases]) -> None:
    """Reject a draft whose wording is mostly taken from one past exam.

    Developer note: containment (the share of the draft's phrases found in the exam), not
    Jaccard, because a short question copied from a long exam must still count as a copy. The
    stem, part prompts, options and text stimuli are read: a copied scenario is a copy too.
    A draft with fewer than ``MIN_NO_COPY_NGRAMS`` phrases is never rejected.

    Args:
        draft: The generated question.
        past_exams: Each past exam's phrases.

    Raises:
        QuestionRejected: The overlap with a past exam is above ``NO_COPY_OVERLAP_MAX``.
    """
    items = [item for part in draft.parts for item in (part, *part.sub_parts)]
    texts = [
        draft.prompt,
        *(item.prompt for item in items if item.prompt),
        *(option for item in items for option in item.options),
        *(s.body for s in draft.stimuli if isinstance(s, TextStimulus)),
    ]
    own = phrases(WORD_SEPARATOR.join(texts))
    if len(own) < MIN_NO_COPY_NGRAMS:
        return
    overlap = max((len(own & exam) / len(own) for exam in past_exams), default=0.0)
    if overlap > NO_COPY_OVERLAP_MAX:
        raise QuestionRejected(messages.QUESTION_COPIED.format(overlap=overlap))
