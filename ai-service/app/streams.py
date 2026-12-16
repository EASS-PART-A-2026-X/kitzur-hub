"""Agent runs as NDJSON event streams, one function per endpoint."""

import logging
from collections.abc import AsyncIterator
from contextvars import ContextVar

from kitzur_contracts.ai_stream import (
    Failed,
    LectureAnswerRequest,
    LectureResult,
    Result,
    Started,
)
from kitzur_contracts.exam_stream import (
    GenerateQuestionRequest,
    GenerateQuestionResult,
    SolvePartsRequest,
    SolvePartsResult,
)
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    PracticeCardsRequest,
    PracticeCardsResult,
    RadarClassifyRequest,
    RadarClassifyResult,
)
from kitzur_contracts.template_stream import TemplateExtractRequest, TemplateResult

from app import messages
from app.agents.exam_generate import GENERATE_RETRIES, GenerateAgentDeps, generate_agent
from app.agents.exam_solve import SOLVE_RETRIES, SolveAgentDeps, solve_agent
from app.agents.general import general_agent
from app.agents.lecture import LECTURE_RETRIES, LectureAgentDeps, lecture_agent
from app.agents.lecture_cards import cards_agent
from app.agents.lecture_grounding import LECTURE_ANALYSIS_RETRIES, GroundingDeps
from app.agents.lecture_radar import radar_agent
from app.agents.lecture_summary import summary_agent
from app.agents.template import TEMPLATE_RETRIES, template_agent
from app.exam_prompts import generate_prompt, solve_prompt
from app.lecture_prompts import cards_prompt, radar_prompt, summary_prompt
from app.offline_exam_drafts import GENERATE_REQUEST, SOLVE_REQUEST
from app.offline_lecture import CARDS_REQUEST, RADAR_REQUEST, SUMMARY_REQUEST
from app.prompts import lecture_prompt, template_prompt
from app.run_events import ProgressThrottle, RetryLog, checked_run_events, line
from app.settings import get_settings

NDJSON = "application/x-ndjson"
# Joins merge-mode chunk quotes per index; a newline keeps one quote from spanning two.
QUOTES_JOIN = "\n"

logger = logging.getLogger(__name__)


async def general_answer_events(question: str) -> AsyncIterator[str]:
    """Run the general-answer agent and yield its stream events.

    Developer note: once the first line is sent the HTTP status is already 200, so a
    model failure after that point can only be reported as a final ``error`` event.

    Args:
        question: The validated student question.

    Yields:
        NDJSON lines: ``started``, zero or more ``progress``, then ``result`` or ``error``.
    """
    yield line(Started(model=get_settings().ai_model))
    progress = ProgressThrottle()
    try:
        async with general_agent.run_stream(question) as run:
            async for delta in run.stream_text(delta=True):
                if progress_line := progress.add(len(delta)):
                    yield progress_line
            answer = await run.get_output()
    except Exception:
        logger.exception("general answer run failed")
        yield line(Failed(detail=messages.RUN_FAILED))
        return
    if final_progress := progress.flush():
        yield final_progress
    yield line(Result(answer=answer))


async def lecture_answer_events(body: LectureAnswerRequest) -> AsyncIterator[str]:
    """Run the grounded lecture agent and yield its stream events.

    Args:
        body: The validated question and lecture excerpts.

    Yields:
        NDJSON ``LectureStreamEvent`` lines.
    """
    log = RetryLog(LECTURE_RETRIES)
    deps = LectureAgentDeps(texts={s.ref: s.text for s in body.segments}, on_retry=log.add)
    async for event in checked_run_events(
        lecture_agent,
        lecture_prompt(body),
        deps,
        log,
        lambda output: LectureResult(**output.model_dump()),
    ):
        yield event


async def template_extract_events(body: TemplateExtractRequest) -> AsyncIterator[str]:
    """Run the template agent over the past exams and yield its stream events.

    Args:
        body: The validated course name and past exams, newest first.

    Yields:
        NDJSON ``TemplateStreamEvent`` lines.
    """
    async for event in checked_run_events(
        template_agent,
        template_prompt(body),
        None,
        RetryLog(TEMPLATE_RETRIES),
        lambda template: TemplateResult(template=template),
    ):
        yield event


async def _with_request[R](
    var: ContextVar[R | None], request: R, events: AsyncIterator[str]
) -> AsyncIterator[str]:
    """Yield a run's events while ``var`` holds its request, then clear it.

    Developer note: the keyless offline models build their output from the typed request, and a
    Pydantic AI function model sees only the messages, never the run's deps. The run's tasks
    copy this context when they start, so they read the request set here.

    Args:
        var: The context variable the offline model reads.
        request: The validated request of this run.
        events: The run's stream events.

    Yields:
        The run's NDJSON lines unchanged.
    """
    token = var.set(request)
    try:
        async for event in events:
            yield event
    finally:
        var.reset(token)


async def generate_question_events(body: GenerateQuestionRequest) -> AsyncIterator[str]:
    """Run the question agent for one template question and yield its stream events.

    Args:
        body: The validated generation request.

    Yields:
        NDJSON ``GenerateQuestionStreamEvent`` lines.
    """
    log = RetryLog(GENERATE_RETRIES)
    deps = GenerateAgentDeps(template_question=body.template_question, on_retry=log.add)
    run = checked_run_events(
        generate_agent,
        generate_prompt(body),
        deps,
        log,
        lambda draft: GenerateQuestionResult(draft=draft),
    )
    async for event in _with_request(GENERATE_REQUEST, body, run):
        yield event


async def solve_parts_events(body: SolvePartsRequest) -> AsyncIterator[str]:
    """Run the solve agent on a question without keys and yield its stream events.

    Args:
        body: The validated solve request.

    Yields:
        NDJSON ``SolvePartsStreamEvent`` lines.
    """
    log = RetryLog(SOLVE_RETRIES)
    deps = SolveAgentDeps(request=body, on_retry=log.add)
    run = checked_run_events(
        solve_agent,
        solve_prompt(body),
        deps,
        log,
        lambda solution: SolvePartsResult(solution=solution),
    )
    async for event in _with_request(SOLVE_REQUEST, body, run):
        yield event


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
        radar_agent,
        radar_prompt(body),
        GroundingDeps(texts=texts, on_retry=log.add),
        log,
        lambda radar: RadarClassifyResult(radar=radar),
    )
    async for event in _with_request(RADAR_REQUEST, body, run):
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
        summary_agent,
        summary_prompt(body),
        GroundingDeps(texts=_summary_texts(body), on_retry=log.add),
        log,
        lambda summary: LectureSummaryResult(summary=summary),
    )
    async for event in _with_request(SUMMARY_REQUEST, body, run):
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
        cards_agent,
        cards_prompt(body),
        GroundingDeps(texts={s.segment_index: s.text for s in body.segments}, on_retry=log.add),
        log,
        lambda cards: PracticeCardsResult(cards=cards),
    )
    async for event in _with_request(CARDS_REQUEST, body, run):
        yield event
