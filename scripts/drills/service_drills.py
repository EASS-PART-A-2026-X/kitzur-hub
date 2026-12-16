"""Drills that stop a whole service or lose the data volume, then bring it back."""

from http import HTTPStatus
from pathlib import Path

from drills.compose import ROOT
from drills.config import (
    AI_DOWN_MAX_SECONDS,
    QUESTION,
    RECOVER_TIMEOUT_SECONDS,
    ApiPath,
    Service,
)
from drills.context import Ctx, Outcome

NAME = "name"
CODE = "code"
SEMESTER = "semester"
DRILL_COURSE = {CODE: "DRILL", SEMESTER: "2027A"}


def ai_down(ctx: Ctx) -> Outcome:
    """Stop the AI service: AI requests fail fast with 503, the rest of the app still works.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    ctx.stack.stop(Service.AI)
    question = ctx.post(ApiPath.GENERAL_ANSWER, QUESTION)
    courses = ctx.api(ApiPath.COURSES)
    ctx.hold()
    ctx.stack.start(Service.AI)
    back = ctx.wait_for(
        lambda: ctx.api(ApiPath.HEALTH_AI).status == HTTPStatus.OK, RECOVER_TIMEOUT_SECONDS
    )
    fast = (
        question.status == HTTPStatus.SERVICE_UNAVAILABLE and question.seconds < AI_DOWN_MAX_SECONDS
    )
    passed = fast and courses.status == HTTPStatus.OK and back
    observed = (
        f"question {question.status} in {question.seconds:.1f}s, courses {courses.status}, "
        f"AI {'back' if back else 'still down'}"
    )
    return Outcome(passed, observed)


def start_ai(ctx: Ctx) -> None:
    """Restore: make sure the AI service runs."""
    ctx.stack.start(Service.AI)


def backend_down(ctx: Ctx) -> Outcome:
    """Stop the backend: nginx still serves the app, the API answers 502, then it comes back.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    ctx.stack.stop(Service.BACKEND)
    app = ctx.front(ApiPath.HOME)
    api = ctx.front(ApiPath.API_HEALTH)
    ctx.hold()
    ctx.stack.start(Service.BACKEND)
    back = ctx.wait_for(ctx.healthy, RECOVER_TIMEOUT_SECONDS)
    passed = app.status == HTTPStatus.OK and api.status == HTTPStatus.BAD_GATEWAY and back
    observed = f"app {app.status}, api {api.status}, backend {'back' if back else 'still down'}"
    return Outcome(passed, observed)


def start_backend(ctx: Ctx) -> None:
    """Restore: make sure the backend runs."""
    ctx.stack.start(Service.BACKEND)


def _course_names(ctx: Ctx) -> list[str]:
    """Return the names of every course, or none when the backend does not answer."""
    body = ctx.api(ApiPath.COURSES).body
    if not isinstance(body, list):
        return []
    return [str(item.get(NAME)) for item in body if isinstance(item, dict)]


def backup_restore(ctx: Ctx) -> Outcome:
    """Back up, delete the volume, restore: a course made before the backup is there again.

    Args:
        ctx: Drill context.

    Returns:
        What was seen.
    """
    name = f"Drill backup {int(ctx.clock())}"
    created = ctx.post(ApiPath.COURSES, {NAME: name, **DRILL_COURSE})
    path = ctx.stack.backup()
    saved = ""
    try:
        ctx.stack.down(volumes=True)
        ctx.stack.up()
        lost = name not in _course_names(ctx)
        ctx.hold()
        saved = ctx.stack.restore(path)
        back = ctx.wait_for(lambda: name in _course_names(ctx), RECOVER_TIMEOUT_SECONDS)
    finally:
        # Both copies hold drill data only; they never outlive the drill, pass or fail.
        for copy in (path, saved):
            if copy:
                (ROOT / Path(copy)).unlink(missing_ok=True)
    passed = created.status == HTTPStatus.CREATED and lost and back
    observed = (
        f"course created {created.status}, gone after volume loss: {lost}, "
        f"back after restore: {back}"
    )
    return Outcome(passed, observed)


def ensure_up(ctx: Ctx) -> None:
    """Restore: make sure the stack runs."""
    ctx.stack.up()
