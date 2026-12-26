"""NDJSON event streams for the lecture analysis endpoints."""

from collections.abc import AsyncIterator
from dataclasses import replace

from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    LectureTasksRequest,
    LectureTasksResult,
    PracticeCardsRequest,
    PracticeCardsResult,
    RadarClassifyRequest,
    RadarClassifyResult,
    SummaryOverviewRequest,
    SummaryOverviewResult,
)

from app.agents.lecture_cards import CARDS_PLAN, cards_agent
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES, GroundingDeps
from app.agents.lecture_overview import OVERVIEW_PLAN, overview_agent
from app.agents.lecture_radar import RADAR_PLAN, radar_agent
from app.agents.lecture_summary import SUMMARY_PLAN, summary_agent
from app.agents.lecture_tasks import TASKS_PLAN, tasks_agent
from app.lecture_prompts import cards_prompt, radar_prompt, tasks_prompt
from app.mode import PlannedAgent
from app.offline_lecture import CARDS_REQUEST, RADAR_REQUEST, TASKS_REQUEST
from app.offline_summary import OVERVIEW_REQUEST, SUMMARY_REQUEST
from app.run_events import RetryLog, checked_run_events
from app.settings import cards_max_tokens
from app.streams import with_request
from app.summary_prompts import overview_prompt, summary_prompt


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


async def lecture_summary_events(body: LectureSummaryRequest) -> AsyncIterator[str]:
    """Run the summary agent on one transcript chunk and yield its stream events.

    Args:
        body: The validated chunk request.

    Yields:
        NDJSON ``LectureSummaryStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    run = checked_run_events(
        PlannedAgent(summary_agent, SUMMARY_PLAN),
        summary_prompt(body),
        None,
        log,
        lambda sections: LectureSummaryResult(sections=sections),
    )
    async for event in with_request(SUMMARY_REQUEST, body, run):
        yield event


async def summary_overview_events(body: SummaryOverviewRequest) -> AsyncIterator[str]:
    """Run the overview agent over all sections and yield its stream events.

    Args:
        body: The validated overview request.

    Yields:
        NDJSON ``SummaryOverviewStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    run = checked_run_events(
        PlannedAgent(overview_agent, OVERVIEW_PLAN),
        overview_prompt(body),
        None,
        log,
        lambda overview: SummaryOverviewResult(overview=overview),
    )
    async for event in with_request(OVERVIEW_REQUEST, body, run):
        yield event


async def practice_cards_events(body: PracticeCardsRequest) -> AsyncIterator[str]:
    """Run the practice cards agent and yield its stream events.

    Args:
        body: The validated cards request.

    Yields:
        NDJSON ``PracticeCardsStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_ANALYSIS_RETRIES)
    plan = replace(CARDS_PLAN, max_tokens=cards_max_tokens(body.count))
    run = checked_run_events(
        PlannedAgent(cards_agent, plan),
        cards_prompt(body),
        GroundingDeps(
            texts={s.segment_index: s.text for s in body.segments},
            on_retry=log.add,
            target_count=body.count,
        ),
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
