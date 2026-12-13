"""The runner for each job kind."""

from app.models.job import JobKind
from app.pipelines.ask_lecture import ask_lecture
from app.pipelines.general_answer import general_answer
from app.pipelines.registry import Pipeline

PIPELINES: dict[JobKind, Pipeline] = {
    JobKind.GENERAL_ANSWER: Pipeline(run=general_answer, retry_safe=True, timeout_seconds=120),
    JobKind.ASK_LECTURE: Pipeline(run=ask_lecture, retry_safe=True, timeout_seconds=120),
}
