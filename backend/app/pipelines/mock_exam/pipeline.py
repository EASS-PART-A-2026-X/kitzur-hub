"""The generate-mock-exam pipeline: write a confirmed template's questions one at a time.

Questions are written in dependency order, each checked before the next starts. The exam is
saved if at least half of the template's questions survive, with its points and cap recomputed
and every change from the template recorded as a warning. An outage or the time limit ends the
writing early: the questions verified so far are saved when they are enough for an exam.
"""

from dataclasses import dataclass

from kitzur_contracts.exam_stream import ExamExcerpt
from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.limits import MAX_SEGMENTS, PAST_EXAM_EXCERPT_MAX, SEGMENT_TEXT_MAX
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.templates import ExamTemplateSpec, TemplateQuestion
from sqlmodel import Session, select

from app import messages
from app.ai_client import AIClient, AIServiceUnavailable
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
from app.models.material import list_past_exams
from app.pipelines.ai_failures import ai_errors_as_job_errors
from app.pipelines.mock_exam.assembly import assemble, required_questions, save_exam
from app.pipelines.mock_exam.checks import Phrases, phrases
from app.pipelines.mock_exam.question import QuestionTask, VerifiedExamQuestion, write_question
from app.pipelines.registry import Context, JobError, PipelineResult
from app.radar_weights import course_radar_weights, radar_moments
from app.search.excerpt import format_time
from app.search.job_ai import LeaseKeepingAI
from app.search.retrieve import search_segments

# A template question's retrieval query: its topic and every part's pattern.
QUERY_SEPARATOR = " "
# Radar moments lead the excerpts but leave room for what search finds on the topic.
RADAR_EXCERPTS_MAX = MAX_SEGMENTS // 2


@dataclass(frozen=True)
class ExamSources:
    """What a generation reads once: the course, its confirmed template and its past exams.

    Attributes:
        course_name: The course's display name.
        template_id: The template's id.
        spec: The confirmed template.
        past_exam_excerpt: The newest past exam's opening, as a style example.
        past_exams: Each past exam's phrases, for the no-copy check.
        radar_hints: The course's radar topic weights (empty when no lecture was analyzed).
    """

    course_name: str
    template_id: int
    spec: ExamTemplateSpec
    past_exam_excerpt: str | None
    past_exams: list[Phrases]
    radar_hints: list[RadarTopicHint]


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
        exams = list_past_exams(session, course_id)
        newest = exams[0].text[:PAST_EXAM_EXCERPT_MAX].strip() if exams else ""
        return ExamSources(
            course_name=course.name,
            template_id=saved_id(template.id, "exam template"),
            spec=template.spec,
            past_exam_excerpt=newest or None,
            past_exams=[phrases(exam.text) for exam in exams],
            radar_hints=course_radar_weights(session, course_id),
        )


def _excerpt(lecture_id: int, title: str, index: int, start_sec: float, text: str) -> ExamExcerpt:
    """Build one excerpt sent to the generator, its text cut to the contract's limit."""
    return ExamExcerpt(
        lecture_id=lecture_id,
        lecture_title=title,
        segment_index=index,
        timestamp=format_time(start_sec),
        text=text[:SEGMENT_TEXT_MAX],
    )


def _excerpts(
    ctx: Context, ai: AIClient, course_id: int, question: TemplateQuestion
) -> list[ExamExcerpt]:
    """Retrieve the lecture excerpts that teach a template question's topic and patterns.

    Developer note: radar moments on the question's topic (where the lecturer hinted at the
    exam) come first, then search hits; a segment appears once whichever way it was found.
    """
    patterns = [item.pattern for part in question.parts for item in (part, *part.sub_parts)]
    query = QUERY_SEPARATOR.join([question.topic, *patterns])
    with Session(ctx.engine) as session:
        moments = radar_moments(session, course_id, [question.topic, *patterns])
        searching = LeaseKeepingAI(ai, lambda: ctx.wait(0))
        hits = search_segments(session, course_id, query, ai_client=searching)
    radar = [
        _excerpt(m.lecture_id, m.lecture_title, m.segment_index, m.start_sec, m.text)
        for m in moments[:RADAR_EXCERPTS_MAX]
    ]
    searched = [
        _excerpt(h.lecture_id, h.lecture_title, h.seg_index, h.start_sec, h.excerpt) for h in hits
    ]
    unique: dict[tuple[int, int], ExamExcerpt] = {}
    for excerpt in [*radar, *searched]:
        unique.setdefault((excerpt.lecture_id, excerpt.segment_index), excerpt)
    excerpts = list(unique.values())[:MAX_SEGMENTS]
    lectures = len({excerpt.lecture_id for excerpt in excerpts})
    ctx.event(SegmentsRetrieved(segments=len(excerpts), lectures=lectures))
    return excerpts


def _write_all(
    ctx: Context,
    course_id: int,
    sources: ExamSources,
    verified: dict[str, VerifiedExamQuestion],
    warnings: list[ExamWarning],
) -> None:
    """Write every question in template order, skipping those whose parent was dropped.

    Each question is added to ``verified`` as soon as it passes, so the caller still has the
    finished ones when this raises.

    Developer note: the template contract puts a shared-stimulus parent before its dependents
    (``ExamTemplateSpec``), so template order is already dependency order.

    Raises:
        AIServiceUnavailable: The AI service is down.
        JobError: The job reached its time limit.
    """
    order = sources.spec.questions
    total = len(order)
    ctx.event(ExamPlanBuilt(total_questions=total, template_id=sources.template_id))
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
                excerpts=_excerpts(ctx, ai, course_id, question),
                past_exam_excerpt=sources.past_exam_excerpt,
                past_exams=sources.past_exams,
                radar_hints=sources.radar_hints,
            )
            written = write_question(ctx, ai, task, warnings)
            if written is not None:
                verified[question.id] = written
    finally:
        ai.close()


def _write_what_fits(
    ctx: Context, course_id: int, sources: ExamSources, warnings: list[ExamWarning]
) -> dict[str, VerifiedExamQuestion]:
    """Write the questions, keeping the verified ones if an outage or the time limit cuts in.

    Developer note: ``ctx.event`` raises for good once the time limit has passed, so nothing is
    recorded after a cut. Saving still works: completing the job checks the lease, not the limit.

    Returns:
        The verified questions, by template question id.

    Raises:
        AIServiceUnavailable: The AI service is down and too few questions are verified.
        JobError: The time limit passed and too few questions are verified.
    """
    verified: dict[str, VerifiedExamQuestion] = {}
    enough = required_questions(sources.spec)
    try:
        _write_all(ctx, course_id, sources, verified, warnings)
    except AIServiceUnavailable:
        if len(verified) < enough:
            raise
        detail = messages.QUESTION_NOT_WRITTEN_OUTAGE
    except JobError as error:
        if error.reason is not FailureReason.TIMEOUT or len(verified) < enough:
            raise
        detail = messages.QUESTION_NOT_WRITTEN_TIMEOUT
    else:
        return verified
    explained = verified.keys() | {warning.question_id for warning in warnings}
    warnings.extend(
        ExamWarning(
            code=ExamWarningCode.QUESTION_NOT_WRITTEN, question_id=question.id, detail=detail
        )
        for question in sources.spec.questions
        if question.id not in explained
    )
    return verified


def generate_mock_exam(ctx: Context) -> PipelineResult:
    """Generate a mock exam from the course's confirmed template and save it.

    Developer note: the exam is written by ``on_commit``, inside the transaction that marks
    the job done, so a worker that lost its lease never saves an exam. Its id exists only
    after that write, so ``on_commit`` returns the job result and the final event.

    Args:
        ctx: Pipeline execution context; the course is the job's ``course_id``.

    Returns:
        The writer that saves the exam and names it.

    Raises:
        JobError: The job has no course or confirmed template (not retryable), the AI service
            is down or the time limit passed before half the questions were verified (only the
            outage is retryable), or fewer than half survived the checks (not retryable).
    """
    course_id = ctx.lease.course_id
    if course_id is None:
        raise JobError(FailureReason.CRASH, messages.MOCK_EXAM_JOB_NO_COURSE, retryable=False)
    job = GenerateMockExamInput.model_validate(ctx.lease.input)
    sources = _load(ctx, course_id)
    warnings: list[ExamWarning] = []
    with ai_errors_as_job_errors():
        verified = _write_what_fits(ctx, course_id, sources, warnings)
    draft = assemble(sources.spec, verified, warnings)
    save = save_exam(ctx, course_id, sources.template_id, job.title, draft)
    return PipelineResult(result=None, final=None, on_commit=save)
