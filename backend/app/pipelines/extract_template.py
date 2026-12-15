"""The extract-template pipeline: read a course's past exams, newest first.

Developer note: stage 3.7 lands in waves. This first wave loads the past exams and records
``materials_loaded``; the AI service call and the template save follow in the next wave, so
until then the job fails for good instead of saving an empty template.
"""

from sqlmodel import Session, select

from app import messages
from app.events import FailureReason, MaterialsLoaded
from app.models.common import saved_id
from app.models.material import Material, MaterialKind, order_past_exams
from app.pipelines.registry import Context, JobError, PipelineResult


def extract_template(ctx: Context) -> PipelineResult:
    """Load the course's past exams and report them.

    Args:
        ctx: Pipeline execution context; the course is the job's ``course_id``.

    Returns:
        Never returns yet (see the module note).

    Raises:
        JobError: The job has no course, the course has no past exam, or extraction is not
            available yet. None of these is retryable.
    """
    if ctx.lease.course_id is None:
        raise JobError(FailureReason.CRASH, messages.TEMPLATE_JOB_NO_COURSE, retryable=False)
    with Session(ctx.engine) as session:
        exams = order_past_exams(
            session.exec(
                select(Material).where(
                    Material.course_id == ctx.lease.course_id,
                    Material.kind == MaterialKind.PAST_EXAM,
                )
            ).all()
        )
    if not exams:
        raise JobError(FailureReason.CRASH, messages.TEMPLATE_NEEDS_PAST_EXAM, retryable=False)
    ctx.event(
        MaterialsLoaded(exams=len(exams), newest_material_id=saved_id(exams[0].id, "material"))
    )
    raise JobError(FailureReason.CRASH, messages.TEMPLATE_EXTRACT_NOT_READY, retryable=False)
