"""Save a lecture analysis inside the job's completing transaction (also used by the seed)."""

from dataclasses import dataclass, field
from datetime import datetime

from kitzur_contracts.enums import QuestionSource
from kitzur_contracts.lecture_analysis import LectureTaskDraft, RadarHitDraft
from kitzur_contracts.lecture_summary import ClassQuestion, SummaryOverviewDraft, SummarySection
from sqlalchemy import delete
from sqlmodel import Session, col, select

from app.events import LectureAnalyzed
from app.job_payloads import AnalyzeLectureResult
from app.match_key import match_key
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question, QuestionCreate
from app.models.task import Task, TaskOrigin, TaskStatus
from app.pipelines.lecture_analysis.sources import LectureSnapshot, require_same_lecture
from app.pipelines.registry import Context
from app.question_build import build_question
from app.queue.transitions import OnCommit, SavedCompletion


@dataclass(frozen=True)
class LectureAnalysis:
    """What one analysis saves, every item already checked against the transcript.

    Attributes:
        sections: The summary sections, placed on their segments, in lecture order.
        overview: The summary's overview, glossary, admin, grouped notes and self-check.
        class_qa: Class questions with the lecturer's answers, in lecture order.
        hits: The grounded radar hits.
        tasks: The grounded student tasks extracted from the lecture.
    """

    sections: list[SummarySection]
    overview: SummaryOverviewDraft
    class_qa: list[ClassQuestion]
    hits: list[RadarHitDraft]
    tasks: list[LectureTaskDraft] = field(default_factory=list)


def add_cards(session: Session, course_id: int, cards: list[QuestionCreate]) -> list[Question]:
    """Add practice cards as lecture pipeline questions, skipping duplicate prompts in the lecture.

    Args:
        session: Open session; the caller flushes and commits.
        course_id: The course the cards join.
        cards: The grounded card bodies.

    Returns:
        The newly added rows, without ids until the session is flushed.
    """
    existing_keys: dict[int | None, set[str]] = {}
    lecture_ids = {body.lecture_id for body in cards}
    for lecture_id in lecture_ids:
        query = select(Question.prompt).where(Question.course_id == course_id)
        if lecture_id is None:
            query = query.where(col(Question.lecture_id).is_(None))
        else:
            query = query.where(Question.lecture_id == lecture_id)
        existing_keys[lecture_id] = {match_key(prompt) for prompt in session.exec(query).all()}

    rows = []
    for body in cards:
        key = match_key(body.prompt)
        seen = existing_keys.setdefault(body.lecture_id, set())
        if key in seen:
            continue
        seen.add(key)
        row = build_question(session, course_id, body)
        row.source = QuestionSource.LECTURE_PIPELINE
        session.add(row)
        rows.append(row)
    return rows


def _replace_tasks(
    session: Session, lecture: LectureSnapshot, tasks: list[LectureTaskDraft]
) -> int:
    """Replace untouched auto-extracted tasks for this lecture, keeping started/done/edited ones.

    Developer note: tasks moved to ``doing`` or ``done``, tasks edited by the student, and all
    manual/syllabus tasks are preserved across re-runs; a draft matching a preserved task's title
    or its segment and quote is skipped.
    """
    existing = session.exec(
        select(Task).where(
            Task.lecture_id == lecture.lecture_id,
            Task.origin == TaskOrigin.LECTURE,
        )
    ).all()
    preserved_titles: set[str] = set()
    preserved_moments: set[tuple[int | None, str | None]] = set()
    for row in existing:
        if row.status == TaskStatus.TODO and not row.edited:
            session.delete(row)
        else:
            preserved_titles.add(match_key(row.title))
            preserved_moments.add((row.segment_index, row.quote))
    added = 0
    for draft in tasks:
        moment = (draft.segment_index, draft.quote)
        if match_key(draft.title) in preserved_titles or moment in preserved_moments:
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
    """Replace the lecture's summary, radar hits and untouched tasks; questions are kept.

    Args:
        session: Open session; the caller commits.
        lecture: The lecture snapshot.
        analysis: The checked summary, hits and tasks.
        now: When the analysis is saved.

    Returns:
        What was saved, in numbers.
    """
    sections, hits = analysis.sections, analysis.hits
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
    tasks_saved = _replace_tasks(session, lecture, analysis.tasks)
    session.flush()
    return AnalyzeLectureResult(
        lecture_id=lecture.lecture_id,
        sections=len(sections),
        radar_hits=len(hits),
        tasks_saved=tasks_saved,
    )


def save_analysis(ctx: Context, lecture: LectureSnapshot, analysis: LectureAnalysis) -> OnCommit:
    """Build the writer that saves the analysis when the job completes.

    Args:
        ctx: Pipeline execution context (supplies the clock).
        lecture: The lecture snapshot.
        analysis: The checked summary, hits and tasks.

    Returns:
        An ``on_commit`` writer that returns the job result and the ``lecture_analyzed`` event.
    """

    def save(session: Session) -> SavedCompletion:
        """Write every row in the completing transaction, so a lost lease writes nothing."""
        require_same_lecture(session, lecture)
        result = write_analysis(session, lecture, analysis, ctx.clock())
        return SavedCompletion(result=result, final=LectureAnalyzed(**result.model_dump()))

    return save
