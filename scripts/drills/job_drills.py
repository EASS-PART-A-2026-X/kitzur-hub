"""Drills around running jobs: a backend crash mid-job, a full queue, and a slow AI service."""

from http import HTTPStatus

from drills.config import (
    BACKEND,
    CRASH_LECTURE_ID,
    EVENT_WINDOW_SECONDS,
    HEALTH_FAST_SECONDS,
    JOB_TIMEOUT_SECONDS,
    QUESTION,
    QUEUE_ENV,
    QUEUE_FILL_LIMIT,
    RECOVER_TIMEOUT_SECONDS,
    SLOW_LECTURE_ID,
    ApiPath,
    JobState,
    Service,
)
from drills.context import Ctx, Outcome
from drills.probe import JsonValue, Probe

BOOT_ID = "boot_id"
RECOVERED = "recovered_on_startup"
QUEUED = "queued"
RUNNING = "running"
QUEUE_MAX = "queue_max"
DETAIL = "detail"
STATUS = "status"
ID = "id"


def _field(probe: Probe, key: str) -> JsonValue:
    """Read one field of a JSON object body, or ``None``."""
    return probe.body.get(key) if isinstance(probe.body, dict) else None


def _job_status(ctx: Ctx, job_id: int) -> JsonValue:
    """Return a job's status, or ``None`` when the backend does not answer."""
    return _field(ctx.api(ApiPath.JOB, id=job_id), STATUS)


def _start_analysis(ctx: Ctx, lecture_id: int) -> int | None:
    """Start a lecture analysis (the offline model's slow job) and wait until it runs.

    Returns:
        The job id, or ``None`` when it did not start running.
    """
    job_id = _field(ctx.post(ApiPath.ANALYZE, id=lecture_id), ID)
    if not isinstance(job_id, int):
        return None
    running = ctx.wait_for(
        lambda: _job_status(ctx, job_id) == JobState.RUNNING, RECOVER_TIMEOUT_SECONDS
    )
    return job_id if running else None


def _finished(ctx: Ctx, job_id: int) -> bool:
    """Wait until the job is done."""
    return ctx.wait_for(lambda: _job_status(ctx, job_id) == JobState.DONE, JOB_TIMEOUT_SECONDS)


def backend_crash(ctx: Ctx) -> Outcome:
    """Crash the backend mid-job: Docker restarts it, startup recovery requeues the job, it ends.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    job_id = _start_analysis(ctx, CRASH_LECTURE_ID)
    if job_id is None:
        return Outcome(passed=False, observed="the analysis job never started running")
    boot = _field(ctx.api(ApiPath.HEALTH), BOOT_ID)
    if boot is None:
        return Outcome(passed=False, observed="no boot id before the crash")
    restarts = ctx.stack.restart_count(Service.BACKEND)
    ctx.stack.crash(Service.BACKEND)
    new_boot = ctx.wait_for(
        lambda: _field(ctx.api(ApiPath.HEALTH), BOOT_ID) not in (None, boot),
        RECOVER_TIMEOUT_SECONDS,
    )
    restarted = ctx.stack.restart_count(Service.BACKEND) > restarts
    recovered = _field(ctx.api(ApiPath.HEALTH_JOBS), RECOVERED)
    done = _finished(ctx, job_id)
    passed = new_boot and restarted and isinstance(recovered, int) and recovered >= 1 and done
    observed = (
        f"Docker restarted it: {restarted}, new boot: {new_boot}, "
        f"jobs recovered: {recovered}, job finished: {done}"
    )
    return Outcome(passed, observed)


def queue_full(ctx: Ctx) -> Outcome:
    """Run with a tiny queue and one busy worker: the next request gets 429, then it drains.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    ctx.stack.up(QUEUE_ENV)
    blocker = _start_analysis(ctx, CRASH_LECTURE_ID)
    refused: Probe | None = None
    for _ in range(QUEUE_FILL_LIMIT):
        answer = ctx.post(ApiPath.GENERAL_ANSWER, QUESTION)
        if answer.status == HTTPStatus.TOO_MANY_REQUESTS:
            refused = answer
            break
    health = ctx.api(ApiPath.HEALTH_JOBS)
    queued = _field(health, QUEUED)
    at_limit = isinstance(queued, int) and queued == _field(health, QUEUE_MAX)
    ctx.hold()
    drained = ctx.wait_for(
        lambda: _field(ctx.api(ApiPath.HEALTH_JOBS), QUEUED) == 0, JOB_TIMEOUT_SECONDS
    )
    detail = _field(refused, DETAIL) if refused else None
    passed = blocker is not None and refused is not None and bool(detail) and at_limit and drained
    observed = (
        f"429: {refused is not None} ({detail}), queue at limit: {at_limit}, drained: {drained}"
    )
    return Outcome(passed, observed)


def slow_ai(ctx: Ctx) -> Outcome:
    """With a slow AI service, a job keeps reporting progress, the API stays fast, the job ends.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    job_id = _start_analysis(ctx, SLOW_LECTURE_ID)
    if job_id is None:
        return Outcome(passed=False, observed="the analysis job never started running")
    events = BACKEND + ApiPath.JOB_EVENTS.format(id=job_id)
    first = ctx.http.count_events(events, EVENT_WINDOW_SECONDS)
    health = ctx.api(ApiPath.HEALTH)
    ctx.hold()
    later = ctx.http.count_events(events, EVENT_WINDOW_SECONDS)
    done = _finished(ctx, job_id)
    responsive = health.status == HTTPStatus.OK and health.seconds < HEALTH_FAST_SECONDS
    passed = later > first and responsive and done
    observed = f"events {first} -> {later}, health in {health.seconds:.2f}s, job finished: {done}"
    return Outcome(passed, observed)


def _idle(ctx: Ctx) -> bool:
    """Return whether no job runs or waits."""
    health = ctx.api(ApiPath.HEALTH_JOBS)
    return _field(health, RUNNING) == 0 and _field(health, QUEUED) == 0


def wait_idle(ctx: Ctx) -> None:
    """Restore: wait until no job runs or waits.

    Developer note: lecture analysis allows one active run per lecture, so a job left running
    by one drill would make the next drill's request fail with 409.

    Raises:
        RuntimeError: Jobs were still running or waiting when the wait ran out.
    """
    if not ctx.wait_for(lambda: _idle(ctx), JOB_TIMEOUT_SECONDS):
        raise RuntimeError(f"jobs still running after {JOB_TIMEOUT_SECONDS:.0f}s")


def restore_settings(ctx: Ctx) -> None:
    """Restore: let the queue empty, then go back to the session settings."""
    wait_idle(ctx)
    ctx.stack.up()
