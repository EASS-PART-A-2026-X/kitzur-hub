"""Save a lecture analysis inside the job's completing transaction (also used by the seed)."""

from dataclasses import dataclass
from datetime import datetime

from kitzur_contracts.enums import QuestionSource
from kitzur_contracts.lecture_analysis import LectureSummaryDraft, RadarHitDraft
from sqlalchemy import delete, exists
from sqlmodel import Session, col, select

from app.events import LectureAnalyzed
from app.job_payloads import AnalyzeLectureResult
from app.models.attempt import Attempt
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question, QuestionCreate
from app.pipelines.lecture_analysis.grounding import grounded_sections
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.registry import Context
from app.question_build import build_question, detach_dependents
from app.queue.transitions import OnCommit, SavedCompletion


@dataclass(frozen=True)
class LectureAnalysis:
    """What one analysis saves, every item already checked against the transcript.

    Attributes:
        summary: The grounded summary.
        hits: The grounded radar hits.
        cards: The grounded practice question bodies.
    """

    summary: LectureSummaryDraft
    hits: list[RadarHitDraft]
    cards: list[QuestionCreate]


def _replace_cards(session: Session, lecture: LectureSnapshot, cards: list[QuestionCreate]) -> None:
    """Swap the lecture's unattempted pipeline cards for the new ones.

    Developer note: hand-written and mock exam questions, and any card a student already
    answered, are kept: the re-run must never erase practice history.
    """
    answered = exists().where(col(Attempt.question_id) == col(Question.id))
    stale = session.exec(
        select(Question).where(
            Question.lecture_id == lecture.lecture_id,
            Question.source == QuestionSource.LECTURE_PIPELINE,
            ~answered,
        )
    ).all()
    for question in stale:
        detach_dependents(session, question)
        session.delete(question)
    for body in cards:
        row = build_question(session, lecture.course_id, body)
        row.source = QuestionSource.LECTURE_PIPELINE
        session.add(row)


def write_analysis(
    session: Session,
    lecture: LectureSnapshot,
    analysis: LectureAnalysis,
    now: datetime,
) -> AnalyzeLectureResult:
    """Replace the lecture's summary, radar hits and unattempted pipeline cards.

    Args:
        session: Open session; the caller commits.
        lecture: The lecture snapshot.
        analysis: The checked summary, hits and cards.
        now: When the analysis is saved.

    Returns:
        What was saved, in numbers.
    """
    summary, hits, cards = analysis.summary, analysis.hits, analysis.cards
    sections = grounded_sections(lecture.segments, summary)
    row = session.exec(
        select(LectureSummary).where(LectureSummary.lecture_id == lecture.lecture_id)
    ).first()
    if row is None:
        row = LectureSummary(
            lecture_id=lecture.lecture_id, overview="", sections=[], updated_at=now
        )
    row.overview = summary.overview
    row.sections = sections
    row.updated_at = now
    session.add(row)
    session.exec(delete(RadarHit).where(col(RadarHit.lecture_id) == lecture.lecture_id))
    session.add_all(
        RadarHit(
            course_id=lecture.course_id,
            lecture_id=lecture.lecture_id,
            segment_index=hit.segment_index,
            start_sec=lecture.segments[hit.segment_index].start_sec,
            quote=hit.quote,
            topic=hit.topic,
            reason=hit.reason,
            signal_kind=hit.signal_kind,
            created_at=now,
        )
        for hit in hits
    )
    _replace_cards(session, lecture, cards)
    session.flush()
    return AnalyzeLectureResult(
        lecture_id=lecture.lecture_id,
        sections=len(sections),
        radar_hits=len(hits),
        cards_saved=len(cards),
    )


def save_analysis(ctx: Context, lecture: LectureSnapshot, analysis: LectureAnalysis) -> OnCommit:
    """Build the writer that saves the analysis when the job completes.

    Args:
        ctx: Pipeline execution context (supplies the clock).
        lecture: The lecture snapshot.
        analysis: The checked summary, hits and cards.

    Returns:
        An ``on_commit`` writer that returns the job result and the ``lecture_analyzed`` event.
    """

    def save(session: Session) -> SavedCompletion:
        """Write every row in the completing transaction, so a lost lease writes nothing."""
        result = write_analysis(session, lecture, analysis, ctx.clock())
        return SavedCompletion(result=result, final=LectureAnalyzed(**result.model_dump()))

    return save
