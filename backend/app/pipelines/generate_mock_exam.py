"""The generate-mock-exam pipeline: write a confirmed template's questions one at a time.

Questions are written in dependency order, each checked before the next starts. The exam is
saved if at least half of the template's questions survive, with its points and cap recomputed
and every change from the template recorded as a warning.
"""

from dataclasses import dataclass

from kitzur_contracts.exam_stream import ExamExcerpt
from kitzur_contracts.limits import PAST_EXAM_EXCERPT_MAX, SEGMENT_TEXT_MAX
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.templates import ExamTemplateSpec, TemplateQuestion
from sqlmodel import Session, select

from app import messages
from app.ai_client import AIServiceUnavailable
from app.events import (
    ExamPlanBuilt,
    FailureReason,
    QuestionDropped,
    QuestionStarted,
    SegmentsRetrieved,
)
from app.job_payloads import GenerateMockExamInput
from app.models.common import saved_id
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.material import Material, MaterialKind, order_past_exams
from app.pipelines.exam_assembly import assemble, plan_order, save_exam
from app.pipelines.exam_checks import Phrases, phrases
from app.pipelines.exam_question import QuestionTask, VerifiedExamQuestion, write_question
from app.pipelines.registry import Context, JobError, PipelineResult
from app.search.excerpt import format_time
from app.search.retrieve import search_segments

# A template question's retrieval query: its topic and every part's pattern.
QUERY_SEPARATOR = " "


@dataclass(frozen=True)
class ExamSources:
    """What a generation reads once: the course, its confirmed template and its past exams.

    Attributes:
        course_name: The course's display name.
        template_id: The template's id.
        spec: The confirmed template.
        past_exam_excerpt: The newest past exam's opening, as a style example.
        past_exams: Each past exam's phrases, for the no-copy check.
    """

    course_name: str
    template_id: int
    spec: ExamTemplateSpec
    past_exam_excerpt: str | None
    past_exams: list[Phrases]


def _load(ctx: Context, course_id: int) -> ExamSources:
    """Read the course, its confirmed template and its past exams.

    Raises:
        JobError: The course is gone or its template is missing or unconfirmed (not retryable).
    """
    with Session(ctx.engine) as session:
        course = session.get(Course, course_id)
        if course is None:
            raise JobError(FailureReason.CRASH, messages.MOCK_EXAM_JOB_NO_COURSE, retryable=False)
        template = session.exec(
            select(ExamTemplate).where(ExamTemplate.course_id == course_id)
        ).first()
        if template is None or not template.confirmed:
            raise JobError(FailureReason.CRASH, messages.MOCK_EXAM_NEEDS_TEMPLATE, retryable=False)
        exams = order_past_exams(
            session.exec(
                select(Material).where(
                    Material.course_id == course_id, Material.kind == MaterialKind.PAST_EXAM
                )
            ).all()
        )
        newest = exams[0].text[:PAST_EXAM_EXCERPT_MAX].strip() if exams else ""
        return ExamSources(
            course_name=course.name,
            template_id=saved_id(template.id, "exam template"),
            spec=template.spec,
            past_exam_excerpt=newest or None,
            past_exams=[phrases(exam.text) for exam in exams],
        )


def _excerpts(ctx: Context, course_id: int, question: TemplateQuestion) -> list[ExamExcerpt]:
    """Retrieve the lecture excerpts that teach a template question's topic and patterns."""
    patterns = [item.pattern for part in question.parts for item in (part, *part.sub_parts)]
    query = QUERY_SEPARATOR.join([question.topic, *patterns])
    with Session(ctx.engine) as session:
        hits = search_segments(session, course_id, query)
    ctx.event(SegmentsRetrieved(segments=len(hits), lectures=len({h.lecture_id for h in hits})))
    return [
        ExamExcerpt(
            lecture_id=hit.lecture_id,
            lecture_title=hit.lecture_title,
            segment_index=hit.seg_index,
            timestamp=format_time(hit.start_sec),
            text=hit.excerpt[:SEGMENT_TEXT_MAX],
        )
        for hit in hits
    ]


def _write_all(
    ctx: Context, course_id: int, sources: ExamSources, warnings: list[ExamWarning]
) -> dict[str, VerifiedExamQuestion]:
    """Write every question in plan order, skipping those whose parent was dropped.

    Raises:
        AIServiceUnavailable: The AI service is down.
    """
    order = plan_order(sources.spec.questions)
    total = len(order)
    ctx.event(ExamPlanBuilt(total_questions=total, template_id=sources.template_id))
    verified: dict[str, VerifiedExamQuestion] = {}
    ai = ctx.make_ai()
    try:
        for index, question in enumerate(order, start=1):
            parent_id = question.shares_stimulus_with
            if parent_id is not None and parent_id not in verified:
                reason = messages.QUESTION_SKIPPED_PARENT.format(
                    question_id=question.id, parent=parent_id
                )
                warnings.append(
                    ExamWarning(
                        code=ExamWarningCode.QUESTION_SKIPPED_PARENT_FAILED,
                        question_id=question.id,
                        detail=reason,
                    )
                )
                ctx.event(
                    QuestionDropped(
                        index=index, total=total, question_id=question.id, reason=reason
                    )
                )
                continue
            ctx.event(
                QuestionStarted(
                    index=index, total=total, question_id=question.id, topic=question.topic
                )
            )
            task = QuestionTask(
                index=index,
                total=total,
                template=question,
                course_name=sources.course_name,
                parent=None if parent_id is None else verified[parent_id],
                excerpts=_excerpts(ctx, course_id, question),
                past_exam_excerpt=sources.past_exam_excerpt,
                past_exams=sources.past_exams,
            )
            written = write_question(ctx, ai, task, warnings)
            if written is not None:
                verified[question.id] = written
    finally:
        ai.close()
    return verified


def generate_mock_exam(ctx: Context) -> PipelineResult:
    """Generate a mock exam from the course's confirmed template and save it.

    Developer note: the exam is written by ``on_commit``, inside the transaction that marks
    the job done, so a worker that lost its lease never saves an exam. Its id exists only
    after that write, so ``on_commit`` returns the job result and the final event is built
    from it.

    Args:
        ctx: Pipeline execution context; the course is the job's ``course_id``.

    Returns:
        The ``mock_exam_saved`` event builder and the writer that saves the exam.

    Raises:
        JobError: The job has no course or confirmed template (not retryable), the AI service
            is down (retryable), or fewer than half the questions survived (not retryable).
    """
    course_id = ctx.lease.course_id
    if course_id is None:
        raise JobError(FailureReason.CRASH, messages.MOCK_EXAM_JOB_NO_COURSE, retryable=False)
    job = GenerateMockExamInput.model_validate(ctx.lease.input)
    sources = _load(ctx, course_id)
    warnings: list[ExamWarning] = []
    try:
        verified = _write_all(ctx, course_id, sources, warnings)
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    draft = assemble(sources.spec, verified, warnings)
    final, save = save_exam(ctx, course_id, sources.template_id, job.title, draft)
    return PipelineResult(result=None, final=final, on_commit=save)
