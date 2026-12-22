"""Save a lecture analysis inside the job's completing transaction (also used by the seed)."""

from dataclasses import dataclass, field
from datetime import datetime

from kitzur_contracts.enums import QuestionSource
from kitzur_contracts.lecture_analysis import LectureTaskDraft, RadarHitDraft
from kitzur_contracts.lecture_summary import ClassQuestion, SummaryOverviewDraft, SummarySection
from sqlalchemy import delete, exists
from sqlmodel import Session, col, select

from app.events import LectureAnalyzed
from app.job_payloads import AnalyzeLectureResult
from app.models.attempt import Attempt
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question, QuestionCreate
from app.models.task import Task, TaskOrigin, TaskStatus
from app.pipelines.lecture_analysis.sources import LectureSnapshot, require_same_lecture
from app.pipelines.registry import Context
from app.question_build import build_question, detach_dependents
from app.queue.transitions import OnCommit, SavedCompletion


@dataclass(frozen=True)
class LectureAnalysis:
    """What one analysis saves, every item already checked against the transcript.

    Attributes:
        sections: The summary sections, placed on their segments, in lecture order.
        overview: The summary's overview, glossary, admin, grouped notes and self-check.
        class_qa: Class questions with the lecturer's answers, in lecture order.
        hits: The grounded radar hits.
        cards: The grounded practice question bodies; empty from the job, set by the seed.
        tasks: The grounded student tasks extracted from the lecture.
    """

    sections: list[SummarySection]
    overview: SummaryOverviewDraft
    class_qa: list[ClassQuestion]
    hits: list[RadarHitDraft]
    cards: list[QuestionCreate]
    tasks: list[LectureTaskDraft] = field(default_factory=list)


def add_cards(session: Session, course_id: int, cards: list[QuestionCreate]) -> list[Question]:
    """Add practice cards as lecture pipeline questions, keeping every existing question.

    Args:
        session: Open session; the caller flushes and commits.
        course_id: The course the cards join.
        cards: The grounded card bodies.

    Returns:
        The added rows, without ids until the session is flushed.
    """
    rows = []
    for body in cards:
        row = build_question(session, course_id, body)
        row.source = QuestionSource.LECTURE_PIPELINE
        session.add(row)
        rows.append(row)
    return rows


def _replace_cards(session: Session, lecture: LectureSnapshot, cards: list[QuestionCreate]) -> None:
    """Swap the lecture's unattempted pipeline cards for the new ones.

    Developer note: hand-written and mock exam questions, and any card a student already
    answered, are kept: the re-run must never erase practice history. An analysis without cards
    (the job no longer writes them) keeps every card, so cards made on demand survive a re-run.
    """
    if not cards:
        return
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
    add_cards(session, lecture.course_id, cards)


def _replace_tasks(
    session: Session, lecture: LectureSnapshot, tasks: list[LectureTaskDraft]
) -> int:
    """Replace untouched auto-extracted tasks for this lecture, keeping started/done ones.

    Developer note: tasks already moved to ``doing`` or ``done`` (and all manual/syllabus tasks)
    are preserved across re-runs; duplicates matching a preserved task's title are skipped.
    """
    existing = session.exec(
        select(Task).where(
            Task.lecture_id == lecture.lecture_id,
            Task.origin == TaskOrigin.LECTURE,
        )
    ).all()
    preserved_titles: set[str] = set()
    for row in existing:
        if row.status == TaskStatus.TODO:
            session.delete(row)
        else:
            preserved_titles.add(" ".join(row.title.casefold().split()))
    added = 0
    for draft in tasks:
        if " ".join(draft.title.casefold().split()) in preserved_titles:
            continue
        session.add(
            Task(
                course_id=lecture.course_id,
                title=draft.title,
                kind=draft.kind,
                due_at=draft.due_at,
                weight_pct=draft.weight_pct,
                status=TaskStatus.TODO,
                origin=TaskOrigin.LECTURE,
                lecture_id=lecture.lecture_id,
                segment_index=draft.segment_index,
                start_sec=lecture.segments[draft.segment_index].start_sec,
                quote=draft.quote,
            )
        )
        added += 1
    return added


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
    sections, hits, cards = analysis.sections, analysis.hits, analysis.cards
    row = session.exec(
        select(LectureSummary).where(LectureSummary.lecture_id == lecture.lecture_id)
    ).first()
    if row is None:
        row = LectureSummary(
            lecture_id=lecture.lecture_id, overview="", sections=[], updated_at=now
        )
    row.overview = analysis.overview.overview
    row.sections = sections
    row.glossary = analysis.overview.glossary
    row.admin = analysis.overview.admin
    row.class_qa = analysis.class_qa
    row.lecturer_notes = analysis.overview.lecturer_notes
    row.self_check = analysis.overview.self_check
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
    tasks_saved = _replace_tasks(session, lecture, analysis.tasks)
    session.flush()
    return AnalyzeLectureResult(
        lecture_id=lecture.lecture_id,
        sections=len(sections),
        radar_hits=len(hits),
        cards_saved=len(cards),
        tasks_saved=tasks_saved,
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
        require_same_lecture(session, lecture)
        result = write_analysis(session, lecture, analysis, ctx.clock())
        return SavedCompletion(result=result, final=LectureAnalyzed(**result.model_dump()))

    return save
