"""NDJSON event streams for the four lecture analysis endpoints."""

from collections.abc import AsyncIterator

from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    LectureTasksRequest,
    LectureTasksResult,
    PracticeCardsRequest,
    PracticeCardsResult,
    RadarClassifyRequest,
    RadarClassifyResult,
)

from app.agents.lecture_cards import CARDS_PLAN, cards_agent
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES, GroundingDeps
from app.agents.lecture_radar import RADAR_PLAN, radar_agent
from app.agents.lecture_summary import SUMMARY_PLAN, summary_agent
from app.agents.lecture_tasks import TASKS_PLAN, tasks_agent
from app.lecture_prompts import cards_prompt, radar_prompt, summary_prompt, tasks_prompt
from app.mode import PlannedAgent
from app.offline_lecture import CARDS_REQUEST, RADAR_REQUEST, SUMMARY_REQUEST, TASKS_REQUEST
from app.run_events import RetryLog, checked_run_events
from app.streams import with_request

# Joins merge-mode chunk quotes per index; a newline keeps one quote from spanning two.
QUOTES_JOIN = "\n"


async def radar_classify_events(body: RadarClassifyRequest) -> AsyncIterator[str]:
    """Run the radar agent over the candidate windows and yield its stream events.

    Args:
        body: The validated radar request.

    Yields:
        NDJSON ``RadarStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    texts = {s.segment_index: s.text for window in body.candidates for s in window.segments}
    run = checked_run_events(
        PlannedAgent(radar_agent, RADAR_PLAN),
        radar_prompt(body),
        GroundingDeps(texts=texts, on_retry=log.add),
        log,
        lambda radar: RadarClassifyResult(radar=radar),
    )
    async for event in with_request(RADAR_REQUEST, body, run):
        yield event


def _summary_texts(body: LectureSummaryRequest) -> dict[int, str]:
    """Return what each allowed ``segment_index`` of a summary may quote.

    Developer note: in merge mode the transcript is not sent, so a merged section must reuse the
    index and quote of a chunk section; the quotes of every chunk section on that index stand in
    for the segment text.

    Args:
        body: The validated summary request.

    Returns:
        The segment texts, or the chunk sections' quotes joined per index.
    """
    if body.segments:
        return {s.segment_index: s.text for s in body.segments}
    quotes: dict[int, list[str]] = {}
    for chunk in body.chunk_summaries:
        for section in chunk.sections:
            quotes.setdefault(section.segment_index, []).append(section.quote)
    return {index: QUOTES_JOIN.join(texts) for index, texts in quotes.items()}


async def lecture_summary_events(body: LectureSummaryRequest) -> AsyncIterator[str]:
    """Run the summary agent on segments or chunk summaries and yield its stream events.

    Args:
        body: The validated summary request.

    Yields:
        NDJSON ``LectureSummaryStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    run = checked_run_events(
        PlannedAgent(summary_agent, SUMMARY_PLAN),
        summary_prompt(body),
        GroundingDeps(texts=_summary_texts(body), on_retry=log.add),
        log,
        lambda summary: LectureSummaryResult(summary=summary),
    )
    async for event in with_request(SUMMARY_REQUEST, body, run):
        yield event


async def practice_cards_events(body: PracticeCardsRequest) -> AsyncIterator[str]:
    """Run the practice cards agent and yield its stream events.

    Args:
        body: The validated cards request.

    Yields:
        NDJSON ``PracticeCardsStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    run = checked_run_events(
        PlannedAgent(cards_agent, CARDS_PLAN),
        cards_prompt(body),
        GroundingDeps(texts={s.segment_index: s.text for s in body.segments}, on_retry=log.add),
        log,
        lambda cards: PracticeCardsResult(cards=cards),
    )
    async for event in with_request(CARDS_REQUEST, body, run):
        yield event


async def lecture_tasks_events(body: LectureTasksRequest) -> AsyncIterator[str]:
    """Run the lecture tasks agent and yield its stream events.

    Args:
        body: The validated lecture tasks request.

    Yields:
        NDJSON ``LectureTasksStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    run = checked_run_events(
        PlannedAgent(tasks_agent, TASKS_PLAN),
        tasks_prompt(body),
        GroundingDeps(texts={s.segment_index: s.text for s in body.segments}, on_retry=log.add),
        log,
        lambda tasks: LectureTasksResult(tasks=tasks),
    )
    async for event in with_request(TASKS_REQUEST, body, run):
        yield event
