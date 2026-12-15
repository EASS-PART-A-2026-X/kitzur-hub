"""The extract-template pipeline: read a course's past exams, newest first, and save a template."""

from kitzur_contracts.ai_stream import Progress, Started, ValidatorRetry
from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.template_stream import (
    TemplateExtractExam,
    TemplateExtractRequest,
    TemplateResult,
)
from kitzur_contracts.templates import ExamTemplateSpec, template_leaf_parts, template_total_points
from sqlmodel import Session, select

from app import messages
from app.ai_client import AIServiceBadOutput, AIServiceUnavailable
from app.events import (
    AIRequestSent,
    CharsReceived,
    FailureReason,
    MaterialsLoaded,
    TemplateSaved,
    ValidatorRetried,
)
from app.job_payloads import ExtractTemplateResult
from app.models.common import saved_id
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.material import Material, MaterialKind, order_past_exams
from app.pipelines.registry import Context, JobError, PipelineResult
from app.queue.transitions import OnCommit

# The newest exam defines the structure; older ones only inform topics and patterns.
MAX_EXAMS_FOR_TEMPLATE = 3
EXAM_WEIGHTS = (1.0, 0.5, 0.25)
# Long enough that an 18-page exam with worked solutions is read to the end.
NEWEST_EXAM_MAX_CHARS = 60_000
# Older exams only add topic and pattern hints, so a condensed excerpt is enough.
OLDER_EXAM_MAX_CHARS = 12_000


def _request(course_name: str, exams: list[Material]) -> TemplateExtractRequest:
    """Build the AI request: the newest exam almost whole, older ones condensed and down-weighted.

    Args:
        course_name: The course's display name.
        exams: Past exams, newest first, at most ``MAX_EXAMS_FOR_TEMPLATE``.

    Returns:
        The request body for ``/templates/extract``.
    """
    return TemplateExtractRequest(
        course_name=course_name,
        exams=[
            TemplateExtractExam(
                material_id=saved_id(exam.id, "material"),
                filename=exam.filename,
                exam_year=exam.exam_year,
                exam_term=exam.exam_term,
                weight=weight,
                text=exam.text[: NEWEST_EXAM_MAX_CHARS if index == 0 else OLDER_EXAM_MAX_CHARS],
            )
            for index, (exam, weight) in enumerate(zip(exams, EXAM_WEIGHTS, strict=False))
        ],
    )


def _load(ctx: Context, course_id: int) -> tuple[str, list[Material]]:
    """Read the course name and its newest past exams.

    Args:
        ctx: Pipeline execution context.
        course_id: The job's course.

    Returns:
        The course name and up to ``MAX_EXAMS_FOR_TEMPLATE`` past exams, newest first.

    Raises:
        JobError: The course is gone or has no past exam (not retryable).
    """
    with Session(ctx.engine) as session:
        course = session.get(Course, course_id)
        if course is None:
            raise JobError(FailureReason.CRASH, messages.TEMPLATE_JOB_NO_COURSE, retryable=False)
        exams = order_past_exams(
            session.exec(
                select(Material).where(
                    Material.course_id == course_id,
                    Material.kind == MaterialKind.PAST_EXAM,
                )
            ).all()
        )
        return course.name, exams[:MAX_EXAMS_FOR_TEMPLATE]


def _extract(ctx: Context, body: TemplateExtractRequest) -> ExamTemplateSpec:
    """Stream the AI extraction, recording its progress as job events.

    Args:
        ctx: Pipeline execution context.
        body: The extraction request.

    Returns:
        The validated template.

    Raises:
        JobError: ``ai_unavailable`` (retryable) or ``ai_bad_output`` (not retryable).
    """
    ai = ctx.make_ai()
    try:
        for item in ai.stream_template_extract(body):
            match item:
                case Started():
                    ctx.event(AIRequestSent(model=item.model, mode=AnswerMode.TEMPLATE))
                case Progress():
                    ctx.event(CharsReceived(chars=item.chars))
                case ValidatorRetry():
                    ctx.event(ValidatorRetried(retry=item.retry, reason=item.reason))
                case TemplateResult():
                    return item.template
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
    finally:
        ai.close()
    # The AI client already raises on a stream without a result; this keeps the type honest.
    raise JobError(FailureReason.AI_BAD_OUTPUT, messages.AI_NO_RESULT, retryable=False)


def _save_template(
    ctx: Context, course_id: int, spec: ExamTemplateSpec, ids: list[int]
) -> OnCommit:
    """Build the writer that upserts the course's template when the job completes.

    Args:
        ctx: Pipeline execution context (supplies the clock).
        course_id: The job's course.
        spec: The extracted template.
        ids: The past exams read, newest first.

    Returns:
        An ``on_commit`` writer that saves the template unconfirmed and returns its id.
    """

    def save(session: Session) -> ExtractTemplateResult:
        """Insert or overwrite the template, always unconfirmed, inside the completing commit."""
        row = session.exec(select(ExamTemplate).where(ExamTemplate.course_id == course_id)).first()
        if row is None:
            row = ExamTemplate(course_id=course_id, spec=spec, updated_at=ctx.clock())
        row.spec = spec
        row.source_material_ids = ids
        row.confirmed = False
        row.confirmed_at = None
        row.updated_at = ctx.clock()
        session.add(row)
        session.flush()
        return ExtractTemplateResult(template_id=saved_id(row.id, "exam template"))

    return save


def extract_template(ctx: Context) -> PipelineResult:
    """Extract an exam template from the course's past exams and save it unconfirmed.

    Developer note: the template is written by ``on_commit``, inside the transaction that
    marks the job done, so a worker that lost its lease never overwrites the template. Its
    id exists only after that write, so ``on_commit`` returns the job result.

    Args:
        ctx: Pipeline execution context; the course is the job's ``course_id``.

    Returns:
        The ``template_saved`` event and the writer that saves the template.

    Raises:
        JobError: The job has no course or past exam, or the AI call failed.
    """
    course_id = ctx.lease.course_id
    if course_id is None:
        raise JobError(FailureReason.CRASH, messages.TEMPLATE_JOB_NO_COURSE, retryable=False)
    course_name, exams = _load(ctx, course_id)
    if not exams:
        raise JobError(FailureReason.CRASH, messages.TEMPLATE_NEEDS_PAST_EXAM, retryable=False)
    ids = [saved_id(exam.id, "material") for exam in exams]
    ctx.event(MaterialsLoaded(exams=len(exams), newest_material_id=ids[0]))
    spec = _extract(ctx, _request(course_name, exams))
    leaves = [leaf for question in spec.questions for leaf in template_leaf_parts(question.parts)]
    return PipelineResult(
        result=None,
        final=TemplateSaved(
            questions=len(spec.questions),
            parts=len(leaves),
            total_points=template_total_points(spec),
        ),
        on_commit=_save_template(ctx, course_id, spec, ids),
    )
