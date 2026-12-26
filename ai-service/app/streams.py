"""Agent runs as NDJSON event streams, one function per endpoint."""

import asyncio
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
from kitzur_contracts.template_stream import TemplateExtractRequest, TemplateResult
from pydantic import BaseModel

from app import messages
from app.agents.exam_generate import (
    GENERATE_PLAN,
    GENERATE_RETRIES,
    GenerateAgentDeps,
    generate_agent,
)
from app.agents.exam_solve import SOLVE_PLAN, SOLVE_RETRIES, SolveAgentDeps, solve_agent
from app.agents.general import GENERAL_PLAN, general_agent
from app.agents.lecture import LECTURE_PLAN, LECTURE_RETRIES, LectureAgentDeps, lecture_agent
from app.agents.template import TEMPLATE_PLAN, TEMPLATE_RETRIES, template_agent
from app.exam_prompts import generate_prompt, solve_prompt
from app.mode import PlannedAgent, is_offline
from app.offline_exam_drafts import GENERATE_REQUEST, SOLVE_REQUEST
from app.prompts import lecture_prompt, template_prompt
from app.recorded import RUN_REQUEST
from app.run_events import ProgressThrottle, RetryLog, checked_run_events, line
from app.settings import MS_PER_SECOND, get_settings

NDJSON = "application/x-ndjson"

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
    settings = get_settings()
    yield line(Started(model=GENERAL_PLAN.model_name()))
    progress = ProgressThrottle()
    delay_ms = settings.offline_stream_delay_ms if is_offline(settings) else 0
    try:
        async with general_agent.run_stream(
            question, model=GENERAL_PLAN.model(), model_settings=GENERAL_PLAN.model_settings()
        ) as run:
            first = True
            async for delta in run.stream_text(delta=True):
                if not first and delay_ms > 0:
                    await asyncio.sleep(delay_ms / MS_PER_SECOND)
                first = False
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
        PlannedAgent(lecture_agent, LECTURE_PLAN),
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
        PlannedAgent(template_agent, TEMPLATE_PLAN),
        template_prompt(body),
        None,
        RetryLog(TEMPLATE_RETRIES),
        lambda template: TemplateResult(template=template),
    ):
        yield event


async def with_request[R: BaseModel](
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
    run_token = RUN_REQUEST.set(request)
    try:
        async for event in events:
            yield event
    finally:
        RUN_REQUEST.reset(run_token)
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
        PlannedAgent(generate_agent, GENERATE_PLAN),
        generate_prompt(body),
        deps,
        log,
        lambda draft: GenerateQuestionResult(draft=draft),
    )
    async for event in with_request(GENERATE_REQUEST, body, run):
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
        PlannedAgent(solve_agent, SOLVE_PLAN),
        solve_prompt(body),
        deps,
        log,
        lambda solution: SolvePartsResult(solution=solution),
    )
    async for event in with_request(SOLVE_REQUEST, body, run):
        yield event
