"""The keyless offline models of the lecture analysis agents, grounded in the real request.

Every hit and card cites a real ``segment_index`` of the request with a verbatim slice of
that segment's text, so the offline outputs pass the same grounding validators as a live model.
The streams set the typed request of each run in a context variable that the models read here.
"""

from contextvars import ContextVar

from kitzur_contracts.card_quality import is_small_talk
from kitzur_contracts.enums import RadarSignalKind, SpeakerRole
from kitzur_contracts.lecture_analysis import (
    PracticeCardDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
    RadarHitDraft,
)
from kitzur_contracts.lecture_stream import (
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import QUOTE_MAX, RADAR_HITS_MAX, TOPIC_MAX
from kitzur_contracts.questions import AnswerType, PartSpec
from kitzur_contracts.quotes import clip_quote
from pydantic_ai.messages import ModelMessage

from app import lecture_prompts, messages
from app.offline_quotes import cue_quote, spoken_sentences
from app.offline_tasks import offline_tasks

RADAR_REQUEST: ContextVar[RadarClassifyRequest | None] = ContextVar("radar_request", default=None)
CARDS_REQUEST: ContextVar[PracticeCardsRequest | None] = ContextVar("cards_request", default=None)
TASKS_REQUEST: ContextVar[LectureTasksRequest | None] = ContextVar("tasks_request", default=None)


def segment_quote(segment: TranscriptSegmentInput) -> str:
    """Return a verbatim prefix of a segment's text, short enough for a grounding quote."""
    return clip_quote(" ".join(segment.text.split()))


def _topic(text: str) -> str:
    """Cut a title to a valid topic."""
    return text[:TOPIC_MAX].strip()


def offline_radar(request: RadarClassifyRequest) -> RadarClassifyDraft:
    """Keep the matched segments that contain a radar cue, one hit per segment.

    Args:
        request: The radar request.

    Returns:
        The hits on real matched segments, empty when no window has an exam cue.
    """
    hits: dict[int, RadarHitDraft] = {}
    for window in request.candidates:
        segments = {s.segment_index: s for s in window.segments}
        for index in window.matched_indices:
            segment = segments.get(index)
            if segment is None or index in hits:
                continue
            sentences = spoken_sentences(segment.text)
            cues = ((c, s) for c in lecture_prompts.OFFLINE_RADAR_CUES for s in sentences if c in s)
            found = next(cues, None)
            if found is None:
                continue
            cue, sentence = found
            kind = lecture_prompts.OFFLINE_RADAR_CUES[cue]
            if segment.speaker == SpeakerRole.STUDENT:
                kind = RadarSignalKind.STUDENT_QA
            hits[index] = RadarHitDraft(
                segment_index=index,
                topic=_topic(request.lecture_title),
                signal_kind=kind,
                reason=lecture_prompts.OFFLINE_RADAR_REASON.format(cue=cue),
                quote=cue_quote(sentence, cue, QUOTE_MAX),
            )
    return RadarClassifyDraft(hits=list(hits.values())[:RADAR_HITS_MAX])


def _card_sources(request: PracticeCardsRequest) -> list[TranscriptSegmentInput]:
    """Pick the card segments in lecture order: one per distinct quote, at most the count.

    Developer note: small talk is skipped. A lecture that is all small talk still gets cards
    on it, so the quality gate rejects them as it would a live model's.
    """
    content = [s for s in request.segments if not is_small_talk(s.text)]
    by_quote: dict[str, TranscriptSegmentInput] = {}
    for segment in content or request.segments:
        by_quote.setdefault(segment_quote(segment), segment)
    return list(by_quote.values())[: request.count]


def _choice_part(segment: TranscriptSegmentInput, quotes: list[str], number: int) -> PartSpec:
    """Build a demo choice part: which quote was said at this segment's time.

    Args:
        segment: The segment the card asks about.
        quotes: Distinct quotes of the lecture, content first; the others become distractors.
        number: The card's position, which rotates where the correct option sits.

    Returns:
        A choice part whose wrong options are other quotes of the lecture, then canned ones when
        the lecture is too short to fill them.
    """
    quote = segment_quote(segment)
    candidates = [*quotes, *lecture_prompts.OFFLINE_FALLBACK_DISTRACTORS]
    distractors = [q for q in candidates if q != quote][: lecture_prompts.FLASHCARD_OPTIONS - 1]
    correct = number % (len(distractors) + 1)
    options = [*distractors[:correct], quote, *distractors[correct:]]
    return PartSpec(
        id=lecture_prompts.CARD_PART_ID,
        label=lecture_prompts.CARD_PART_LABEL,
        points=lecture_prompts.CARD_POINTS,
        answer_type=AnswerType.CHOICE,
        options=options,
        correct_index=correct,
        explanation=lecture_prompts.OFFLINE_CHOICE_EXPLANATION.format(timestamp=segment.timestamp),
    )


def offline_cards(request: PracticeCardsRequest) -> PracticeCardsDraft:
    """Write choice flashcards: the requested count, or fewer for a short lecture.

    Args:
        request: The cards request.

    Returns:
        Grounded choice cards on real segments of the request, each asking which real quote
        was said at its segment's time.
    """
    ordered = sorted(request.segments, key=lambda s: is_small_talk(s.text))
    quotes = list(dict.fromkeys(segment_quote(s) for s in ordered))
    cards = [
        PracticeCardDraft(
            # Plain text imports put every segment at time 0, so the number tells them apart.
            prompt=lecture_prompts.OFFLINE_CHOICE_PROMPT.format(
                timestamp=segment.timestamp, number=segment.segment_index + 1
            ),
            topic=_topic(request.lecture_title),
            segment_index=segment.segment_index,
            quote=segment_quote(segment),
            part=_choice_part(segment, quotes, number),
        )
        for number, segment in enumerate(_card_sources(request))
    ]
    return PracticeCardsDraft(cards=cards)


def running[R](var: ContextVar[R | None]) -> R:
    """Return the request of the running stream.

    Raises:
        RuntimeError: No request is running in this context.
    """
    request = var.get()
    if request is None:
        raise RuntimeError(messages.NO_REQUEST)
    return request


def offline_radar_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline radar hits of the running request as JSON text."""
    return offline_radar(running(RADAR_REQUEST)).model_dump_json()


def offline_cards_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline practice cards of the running request as JSON text."""
    return offline_cards(running(CARDS_REQUEST)).model_dump_json()


def offline_tasks_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline extracted tasks of the running request as JSON text."""
    return offline_tasks(running(TASKS_REQUEST)).model_dump_json()
