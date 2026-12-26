"""The keyless offline task extractor: demo tasks grounded in the lecturer's own sentences."""

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.lecture_analysis import LectureTaskDraft, LectureTasksDraft
from kitzur_contracts.lecture_stream import LectureTasksRequest, TranscriptSegmentInput
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX, LECTURE_TASKS_MAX
from kitzur_contracts.quotes import clip_quote

from app import lecture_prompts
from app.offline_quotes import cue_quote, spoken_sentences

# A period often marks only a pause, so the sentence next to a task cue usually carries the rest
# of the spoken task.
TASK_SENTENCE_RADIUS = 1
# Long enough to say what the task is, short enough for one task row.
OFFLINE_TASK_TITLE_MAX = 80
TITLE_TRIM = ".?!, "


def _task_draft(segment: TranscriptSegmentInput) -> LectureTaskDraft | None:
    """Turn the first sentence with a task cue into a demo task.

    Developer note: plain text imports name no speakers, so only a known student is skipped.

    The quote is that sentence with its neighbours when they fit, so it shows the task itself and
    not the start of the block; the title runs from the cue to the end of the sentence.

    Args:
        segment: One candidate segment.

    Returns:
        The grounded demo task, or None when a student speaks or no sentence has a cue.
    """
    if segment.speaker == SpeakerRole.STUDENT:
        return None
    sentences = spoken_sentences(segment.text)
    for number, sentence in enumerate(sentences):
        cue = next((c for c in lecture_prompts.OFFLINE_TASK_CUES if c in sentence), None)
        if cue is None:
            continue
        around = " ".join(
            sentences[max(number - TASK_SENTENCE_RADIUS, 0) : number + TASK_SENTENCE_RADIUS + 1]
        )
        if len(around) > GROUNDING_QUOTE_MAX:
            around = cue_quote(sentence, cue, GROUNDING_QUOTE_MAX)
        title = sentence[sentence.index(cue) :].rstrip(TITLE_TRIM)
        return LectureTaskDraft(
            title=clip_quote(title, OFFLINE_TASK_TITLE_MAX),
            kind=lecture_prompts.OFFLINE_TASK_CUES[cue],
            segment_index=segment.segment_index,
            quote=around,
        )
    return None


def offline_tasks(request: LectureTasksRequest) -> LectureTasksDraft:
    """Extract one demo task per segment that assigns work.

    Args:
        request: The lecture tasks request.

    Returns:
        Grounded demo tasks, empty when no cue appears.
    """
    drafts = (_task_draft(segment) for segment in request.segments)
    tasks = [draft for draft in drafts if draft is not None]
    return LectureTasksDraft(tasks=tasks[:LECTURE_TASKS_MAX])
