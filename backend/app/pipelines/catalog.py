"""The runner for each job kind."""

from app.models.job import JobKind
from app.pipelines.ask_lecture import ask_lecture
from app.pipelines.extract_template import extract_template
from app.pipelines.general_answer import general_answer
from app.pipelines.generate_practice import generate_practice
from app.pipelines.lecture_analysis.pipeline import analyze_lecture
from app.pipelines.mock_exam.pipeline import generate_mock_exam
from app.pipelines.registry import Pipeline

# Above the AI client's stream gap timeout plus a validator retry. It may exceed the queue
# lease, because every recorded event renews the lease.
PIPELINE_TIMEOUT_SECONDS = 120
# A mock exam writes several questions, each up to three generations and a second solve.
MOCK_EXAM_PIPELINE_TIMEOUT_SECONDS = 300
# Radar, up to a dozen chunk summaries plus a merge, and the cards: one stream each.
LECTURE_ANALYSIS_TIMEOUT_SECONDS = 600

PIPELINES: dict[JobKind, Pipeline] = {
    JobKind.GENERAL_ANSWER: Pipeline(
        run=general_answer, retry_safe=True, timeout_seconds=PIPELINE_TIMEOUT_SECONDS
    ),
    JobKind.ASK_LECTURE: Pipeline(
        run=ask_lecture, retry_safe=True, timeout_seconds=PIPELINE_TIMEOUT_SECONDS
    ),
    JobKind.EXTRACT_TEMPLATE: Pipeline(
        run=extract_template, retry_safe=True, timeout_seconds=PIPELINE_TIMEOUT_SECONDS
    ),
    JobKind.GENERATE_MOCK_EXAM: Pipeline(
        run=generate_mock_exam, retry_safe=True, timeout_seconds=MOCK_EXAM_PIPELINE_TIMEOUT_SECONDS
    ),
    JobKind.ANALYZE_LECTURE: Pipeline(
        run=analyze_lecture, retry_safe=True, timeout_seconds=LECTURE_ANALYSIS_TIMEOUT_SECONDS
    ),
    JobKind.GENERATE_PRACTICE: Pipeline(
        run=generate_practice, retry_safe=True, timeout_seconds=PIPELINE_TIMEOUT_SECONDS
    ),
}
