"""Mock exam agent runs as NDJSON event streams: question generation and independent solving."""

from collections.abc import AsyncIterator, Callable

from kitzur_contracts.ai_stream import Progress, Started, ValidatorRetry
from kitzur_contracts.exam_stream import (
    GenerateQuestionRequest,
    GenerateQuestionResult,
    SolvePartsRequest,
    SolvePartsResult,
)
from pydantic import BaseModel
from pydantic_ai import Agent, AgentRunResultEvent

from app import messages
from app.agents.exam_generate import GENERATE_RETRIES, GenerateAgentDeps, generate_agent
from app.agents.exam_solve import SOLVE_RETRIES, SolveAgentDeps, solve_agent
from app.exam_prompts import generate_prompt, solve_prompt
from app.settings import get_settings
from app.streams import failure_event, line, received_chars, rejected_output_reason


class RetryLog:
    """Rejected outputs of one run, numbered against the agent's retry budget.

    Developer note: an output is rejected in two ways that share one budget: the contract model
    fails to parse it (seen as an output tool result holding the errors) or the agent's validator
    raises ``ModelRetry`` (reported through ``add``). Only the first ``max_retries`` become
    ``validator_retry`` events, because the rejection after them ends the run with a
    ``validation`` error instead of a retry.
    """

    def __init__(self, max_retries: int) -> None:
        """Start an empty log for an agent with ``max_retries`` output retries."""
        self.max_retries = max_retries
        self.reported = 0
        self.pending: list[str] = []

    def add(self, reason: str) -> None:
        """Queue one rejection reason."""
        self.pending.append(reason)

    def drain(self) -> list[str]:
        """Return the queued rejections still within the budget as NDJSON lines."""
        lines: list[str] = []
        for reason in self.pending:
            if self.reported < self.max_retries:
                self.reported += 1
                lines.append(line(ValidatorRetry(retry=self.reported, reason=reason)))
        self.pending.clear()
        return lines


async def _checked_run_events[D, O](
    agent: Agent[D, O],
    prompt: str,
    deps: D,
    log: RetryLog,
    wrap: Callable[[O], BaseModel],
) -> AsyncIterator[str]:
    """Run a structured-output agent and yield its stream events.

    Args:
        agent: The agent to run.
        prompt: The user prompt.
        deps: The run's dependencies; their ``on_retry`` is ``log.add``.
        log: The run's rejections, drained between model events.
        wrap: Builds the ``result`` event from the output.

    Yields:
        NDJSON lines: ``started``, ``progress`` and ``validator_retry`` events, then ``result``
        or ``error``.
    """
    yield line(Started(model=get_settings().ai_model))
    chars = 0
    output: O | None = None
    try:
        async with agent.run_stream_events(prompt, deps=deps) as stream:
            async for event in stream:
                for retry_line in log.drain():
                    yield retry_line
                if added := received_chars(event):
                    chars += added
                    yield line(Progress(chars=chars))
                if (reason := rejected_output_reason(event)) is not None:
                    log.add(reason)
                if isinstance(event, AgentRunResultEvent):
                    output = event.result.output
        if output is None:
            raise RuntimeError(messages.NO_RESULT)
        last = wrap(output)
    except Exception as exc:
        last = failure_event(exc)
    for retry_line in log.drain():
        yield retry_line
    yield line(last)


async def generate_question_events(body: GenerateQuestionRequest) -> AsyncIterator[str]:
    """Run the question agent for one template question and yield its stream events.

    Args:
        body: The validated generation request.

    Yields:
        NDJSON ``GenerateQuestionStreamEvent`` lines.
    """
    log = RetryLog(GENERATE_RETRIES)
    deps = GenerateAgentDeps(template_question=body.template_question, on_retry=log.add)
    async for event in _checked_run_events(
        generate_agent,
        generate_prompt(body),
        deps,
        log,
        lambda draft: GenerateQuestionResult(draft=draft),
    ):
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
    async for event in _checked_run_events(
        solve_agent,
        solve_prompt(body),
        deps,
        log,
        lambda solution: SolvePartsResult(solution=solution),
    ):
        yield event
