"""The generate-practice pipeline: grounded practice cards for one lecture, on demand."""

from sqlmodel import Session, col, select

from app import messages
from app.ai_client import AIServiceBadOutput, AIServiceUnavailable
from app.events import FailureReason, PracticeGenerated
from app.job_payloads import GeneratePracticeInput, GeneratePracticeResult
from app.models.common import saved_id
from app.models.lecture import Lecture
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import QuestionCreate
from app.pipelines.lecture_analysis.cards import write_cards
from app.pipelines.lecture_analysis.save import add_cards
from app.pipelines.lecture_analysis.sources import (
    LectureSnapshot,
    load_lecture,
    require_same_lecture,
)
from app.pipelines.parallel import with_client
from app.pipelines.registry import Context, JobError, PipelineResult
from app.queue.transitions import OnCommit, SavedCompletion


def newest_lecture_id(ctx: Context) -> int:
    """Return the course's newest lecture that has a transcript.

    Args:
        ctx: Pipeline execution context; the course is the job's own.

    Returns:
        The lecture id.

    Raises:
        JobError: The course has no lecture with transcript segments (not retryable).
    """
    course_id = ctx.lease.course_id
    with Session(ctx.engine) as session:
        lectures = session.exec(
            select(Lecture).where(Lecture.course_id == course_id).order_by(col(Lecture.id).desc())
        )
        found = next((lecture.id for lecture in lectures if lecture.segments), None)
    if found is None:
        error = messages.NO_LECTURES_TO_PRACTICE.format(course_id=course_id)
        raise JobError(FailureReason.NO_LECTURES, error, retryable=False)
    return found


def focus_segments(ctx: Context, lecture_id: int) -> list[int]:
    """Return the segments the lecture's saved analysis points at: radar hits, then sections.

    Args:
        ctx: Pipeline execution context.
        lecture_id: The lecture.

    Returns:
        Segment indices; empty before the lecture is analyzed.
    """
    with Session(ctx.engine) as session:
        hits = session.exec(
            select(RadarHit.segment_index).where(RadarHit.lecture_id == lecture_id)
        ).all()
        summary = session.exec(
            select(LectureSummary).where(LectureSummary.lecture_id == lecture_id)
        ).first()
        sections = [] if summary is None else [s.segment_index for s in summary.sections]
    return [*hits, *sections]


def save_practice(ctx: Context, lecture: LectureSnapshot, cards: list[QuestionCreate]) -> OnCommit:
    """Build the writer that adds the cards when the job completes.

    Args:
        ctx: Pipeline execution context.
        lecture: The lecture the cards quote.
        cards: The grounded card bodies.

    Returns:
        An ``on_commit`` writer that returns the saved ids and the ``practice_generated`` event.
    """

    def save(session: Session) -> SavedCompletion:
        """Add the cards in the completing transaction, so a lost lease writes nothing."""
        require_same_lecture(session, lecture)
        rows = add_cards(session, lecture.course_id, cards)
        session.flush()
        ids = [saved_id(row.id, "Question") for row in rows]
        result = GeneratePracticeResult(cards_saved=len(ids), question_ids=ids)
        final = PracticeGenerated(lecture_id=lecture.lecture_id, cards_saved=len(ids))
        return SavedCompletion(result=result, final=final)

    return save


def generate_practice(ctx: Context) -> PipelineResult:
    """Write practice cards of the asked answer types from one lecture's transcript.

    Developer note: unlike a lecture analysis re-run, this only adds questions, so cards made
    earlier (and their attempts) are never touched. The rows are written by ``on_commit``.

    Args:
        ctx: Pipeline execution context; the lecture, count and answer types are the job input.

    Returns:
        The writer that saves the cards and reports their ids.

    Raises:
        JobError: No lecture to practice from, or no card is grounded (not retryable), or the
            AI service is down (retryable).
    """
    practice = GeneratePracticeInput.model_validate(ctx.lease.input)
    lecture_id = practice.lecture_id or newest_lecture_id(ctx)
    lecture = load_lecture(ctx, lecture_id)
    focus = focus_segments(ctx, lecture_id)
    try:
        cards = with_client(ctx, lambda ai: write_cards(ctx, ai, lecture, practice, focus))()
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
    return PipelineResult(result=None, final=None, on_commit=save_practice(ctx, lecture, cards))
