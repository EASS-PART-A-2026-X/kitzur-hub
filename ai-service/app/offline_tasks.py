"""The keyless offline task extractor: demo tasks grounded in the lecturer's own sentences."""

import re

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.lecture_analysis import LectureTaskDraft, LectureTasksDraft
from kitzur_contracts.lecture_stream import LectureTasksRequest, TranscriptSegmentInput
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX, LECTURE_TASKS_MAX
from kitzur_contracts.quotes import clip_quote

from app import lecture_prompts

# Transcript blocks run for minutes and a period often marks only a pause, so the sentence next to
# a task cue usually carries the rest of the spoken task.
SENTENCE_BREAK = re.compile(r"(?<=[.?!])\s+")
TASK_SENTENCE_RADIUS = 1
# Long enough to say what the task is, short enough for one task row.
OFFLINE_TASK_TITLE_MAX = 80
TITLE_TRIM = ".?!, "


def _task_draft(segment: TranscriptSegmentInput) -> LectureTaskDraft | None:
    """Turn the first lecturer sentence with a task cue into a demo task.

    The quote is that sentence with its neighbours when they fit, so it shows the task itself and
    not the start of the block; the title runs from the cue to the end of the sentence.

    Args:
        segment: One candidate segment.

    Returns:
        The grounded demo task, or None when the lecturer gives no task in this segment.
    """
    if segment.speaker != SpeakerRole.LECTURER:
        return None
    sentences = SENTENCE_BREAK.split(" ".join(segment.text.split()))
    for number, sentence in enumerate(sentences):
        cue = next((c for c in lecture_prompts.OFFLINE_TASK_CUES if c in sentence), None)
        if cue is None:
            continue
        around = " ".join(
            sentences[max(number - TASK_SENTENCE_RADIUS, 0) : number + TASK_SENTENCE_RADIUS + 1]
        )
        quote = around if len(around) <= GROUNDING_QUOTE_MAX else sentence
        title = sentence[sentence.index(cue) :].rstrip(TITLE_TRIM)
        return LectureTaskDraft(
            title=clip_quote(title, OFFLINE_TASK_TITLE_MAX),
            kind=lecture_prompts.OFFLINE_TASK_CUES[cue],
            segment_index=segment.segment_index,
            quote=clip_quote(quote, GROUNDING_QUOTE_MAX),
        )
    return None


def offline_tasks(request: LectureTasksRequest) -> LectureTasksDraft:
    """Extract one demo task per segment in which the lecturer assigns work.

    Args:
        request: The lecture tasks request.

    Returns:
        Grounded demo tasks, empty when no cue appears.
    """
    drafts = (_task_draft(segment) for segment in request.segments)
    tasks = [draft for draft in drafts if draft is not None]
    return LectureTasksDraft(tasks=tasks[:LECTURE_TASKS_MAX])
