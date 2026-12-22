"""Extract student tasks and deadlines mentioned in a lecture: regex pre-filter + AI grounding."""

import re

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_analysis import LectureTaskDraft
from kitzur_contracts.lecture_stream import (
    LectureTasksRequest,
    LectureTasksResult,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import LECTURE_CHUNK_SEGMENTS_MAX

from app.ai_client import AIClient
from app.events import TasksExtracted
from app.models.lecture import Segment
from app.pipelines.ai_stream import relay_with_outage_retries
from app.pipelines.lecture_analysis.grounding import grounded_tasks
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET, segment_input, text_size
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.registry import Context

# Neighbouring segments around a task mention often hold its due date or grade weight.
TASK_CONTEXT_RADIUS = 1

TASK_CUE_PATTERN = re.compile(
    r"(?:"
    r"תרגיל(?:י)?\s*בית"
    r"|שיעורי\s*בית"
    r"|מטל(?:ה|ות)"
    r"|משימ(?:ה|ות)"
    r"|להגיש|להגשה|הגשה|הגשות"
    r"|פרויקט"
    r"|בוחן|בחנים"
    r"|דדליין"
    r"|חובת\s*קריאה"
    r"|homework|assignment|deadline|submit|project|quiz"
    r")",
    re.IGNORECASE,
)


def scan_task_candidates(segments: list[Segment]) -> list[TranscriptSegmentInput]:
    """Collect segments that mention a task or submission cue, with +-1 neighbour context.

    Args:
        segments: Full transcript of one lecture.

    Returns:
        Time-ordered candidate segments within the AI text and segment budgets; empty when no
        task cue appears in the transcript.
    """
    matched = [i for i, seg in enumerate(segments) if TASK_CUE_PATTERN.search(seg.text)]
    if not matched:
        return []
    last = len(segments) - 1
    indices = sorted(
        {
            neighbour
            for idx in matched
            for neighbour in range(idx - TASK_CONTEXT_RADIUS, idx + TASK_CONTEXT_RADIUS + 1)
            if 0 <= neighbour <= last
        }
    )
    chosen: list[TranscriptSegmentInput] = []
    size = 0
    for index in indices:
        if len(chosen) >= LECTURE_CHUNK_SEGMENTS_MAX:
            break
        item = segment_input(index, segments[index])
        if size + text_size(item) > AI_TEXT_BUDGET:
            break
        chosen.append(item)
        size += text_size(item)
    return chosen


def extract_tasks(ctx: Context, ai: AIClient, lecture: LectureSnapshot) -> list[LectureTaskDraft]:
    """Pre-filter task-mention segments by regex, then let the AI extract grounded tasks.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.

    Returns:
        The grounded tasks; empty without an AI call when no segment has a task cue.

    Raises:
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    candidates = scan_task_candidates(lecture.segments)
    if not candidates:
        ctx.event(TasksExtracted(candidates=0, tasks=0))
        return []
    body = LectureTasksRequest(
        course_name=lecture.course_name,
        lecture_title=lecture.title,
        held_on=lecture.held_on,
        segments=candidates,
    )
    draft = relay_with_outage_retries(
        ctx, lambda: ai.stream_lecture_tasks(body), AnswerMode.LECTURE_TASKS, LectureTasksResult
    ).tasks
    sent = {item.segment_index for item in candidates}
    tasks = grounded_tasks(lecture.segments, draft.tasks, sent)
    ctx.event(TasksExtracted(candidates=len(candidates), tasks=len(tasks)))
    return tasks
