"""Submitting a background job from a route: AI check, enqueue and worker wake-up in one place."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, status

from app.deps import RequireAI
from app.errors import QueueFullBody
from app.models.job import Job
from app.queue.enqueue import JobRequest, enqueue
from app.queue.throttle import RateLimitBody
from app.state import AppStateDep

# The refusals every route that submits a job shares, for its OpenAPI ``responses``.
JOB_RESPONSES = {
    status.HTTP_429_TOO_MANY_REQUESTS: {"model": QueueFullBody | RateLimitBody},
    status.HTTP_503_SERVICE_UNAVAILABLE: {},
}


def get_job_submitter(require_ai: RequireAI, services: AppStateDep) -> Callable[[JobRequest], Job]:
    """FastAPI dependency: queue a job and wake a worker for it.

    Developer note: the route calls the result itself, after its own 404 and 422 checks, so a
    bad request is refused as such even while the AI service is down.

    Args:
        require_ai: Raises ``AIServiceUnavailable`` when the AI service is down.
        services: The app's runtime services.

    Returns:
        A callable that queues a ``JobRequest`` and returns the stored job. It raises
        ``AIServiceUnavailable`` (503), ``QueueFull`` or ``RateLimitExceeded`` (429),
        ``JobActive`` (409) and ``JobCourseMissing`` (404).
    """

    def submit(request: JobRequest) -> Job:
        """Check the AI service, queue the job and wake the workers."""
        require_ai()
        job = enqueue(services.engine, request, services.queue_settings, services.clock)
        services.workers.wake()
        return job

    return submit


SubmitJob = Annotated[Callable[[JobRequest], Job], Depends(get_job_submitter)]
