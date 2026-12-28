"""Lecture analysis: start a run, read a lecture's analysis, and the course-wide radar (3.10a)."""

from fastapi import APIRouter, HTTPException
from fastapi import status as http_status
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import SUMMARY_CHUNK_MAX
from sqlalchemy import ColumnElement, String, cast, func, literal
from sqlmodel import col, select

from app import messages
from app.deps import ItemId, SessionDep, get_or_404
from app.job_payloads import AnalyzeLectureInput, JobPublic, job_public
from app.job_submit import JOB_RESPONSES, SubmitJob
from app.models.course import Course
from app.models.job import JobKind
from app.models.lecture import Lecture
from app.models.lecture_analysis import (
    CourseRadarHitPublic,
    CourseRadarPublic,
    LectureAnalysisPublic,
    LectureSummary,
    LectureSummaryPublic,
    RadarHit,
    RadarHitPublic,
)
from app.models.task import Task, TaskPublic
from app.pipelines.lecture_analysis.summary import summary_chunks
from app.queue.enqueue import JobRequest, active_lecture_job
from app.radar_weights import course_radar_weights
from app.search.excerpt import format_time

router = APIRouter(tags=["lecture analysis"])


def _hit_public(hit: RadarHit) -> RadarHitPublic:
    """Build the API view of a radar hit with its display timestamp."""
    return RadarHitPublic.model_validate(hit, update={"timestamp": format_time(hit.start_sec)})


def _quoted_speaker() -> ColumnElement[str | None]:
    """Select who spoke the segment a joined radar hit quotes.

    Developer note: SQLite reads the one role out of the stored transcript, so the course view
    never loads and validates every lecture's whole transcript.
    """
    path = literal("$[") + cast(col(RadarHit.segment_index), String) + literal("].speaker")
    return func.json_extract(col(Lecture.segments), path)


@router.post(
    "/lectures/{lecture_id}/analyze",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
        **JOB_RESPONSES,
    },
)
def analyze_lecture(
    lecture_id: ItemId,
    session: SessionDep,
    submit_job: SubmitJob,
) -> JobPublic:
    """Enqueue a job that writes the lecture's summary, exam-hint radar and tasks.

    Raises:
        HTTPException: 404 unknown lecture, 422 a lecture without transcript
            segments or too long to summarize.
        JobActive: The lecture is already being analyzed (409).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    lecture = get_or_404(session, Lecture, lecture_id)
    course_id = lecture.course_id
    if not lecture.segments:
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            messages.LECTURE_NO_SEGMENTS.format(lecture_id=lecture_id),
        )
    chunks = len(summary_chunks(lecture.segments))
    if chunks > SUMMARY_CHUNK_MAX:
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            messages.LECTURE_TOO_LONG.format(chunks=chunks, limit=SUMMARY_CHUNK_MAX),
        )
    job = submit_job(
        JobRequest(
            JobKind.ANALYZE_LECTURE,
            AnalyzeLectureInput(lecture_id=lecture_id),
            course_id=course_id,
            one_per_lecture=lecture_id,
        )
    )
    return job_public(job)


@router.get(
    "/lectures/{lecture_id}/analysis",
    response_model=LectureAnalysisPublic,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def read_analysis(lecture_id: ItemId, session: SessionDep) -> LectureAnalysisPublic:
    """Return the lecture's saved analysis (``summary`` is null before the first run)."""
    get_or_404(session, Lecture, lecture_id)
    summary = session.exec(
        select(LectureSummary).where(LectureSummary.lecture_id == lecture_id)
    ).first()
    hits = session.exec(
        select(RadarHit)
        .where(RadarHit.lecture_id == lecture_id)
        .order_by(col(RadarHit.segment_index), col(RadarHit.id))
    ).all()
    lecture_tasks = session.exec(
        select(Task)
        .where(Task.lecture_id == lecture_id)
        .order_by(col(Task.segment_index).is_(None), col(Task.segment_index), col(Task.id))
    ).all()
    return LectureAnalysisPublic(
        lecture_id=lecture_id,
        analyzed=summary is not None or bool(hits) or bool(lecture_tasks),
        summary=None if summary is None else LectureSummaryPublic.model_validate(summary),
        radar_hits=[_hit_public(hit) for hit in hits],
        tasks=[TaskPublic.model_validate(task) for task in lecture_tasks],
        active_job_id=active_lecture_job(session, JobKind.ANALYZE_LECTURE, lecture_id),
    )


@router.get(
    "/courses/{course_id}/radar",
    response_model=CourseRadarPublic,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def course_radar(course_id: ItemId, session: SessionDep) -> CourseRadarPublic:
    """Return every radar hit of the course in lecture order, and its topic weights."""
    get_or_404(session, Course, course_id)
    rows = session.exec(
        select(RadarHit, Lecture.title, _quoted_speaker())
        .join(Lecture, col(Lecture.id) == RadarHit.lecture_id)
        .where(RadarHit.course_id == course_id)
        .order_by(
            col(Lecture.held_on).is_(None),
            col(Lecture.held_on),
            col(RadarHit.lecture_id),
            col(RadarHit.segment_index),
            col(RadarHit.id),
        )
    ).all()
    hits = [
        CourseRadarHitPublic(
            **_hit_public(hit).model_dump(),
            lecture_title=title,
            speaker=SpeakerRole(speaker or SpeakerRole.UNKNOWN),
        )
        for hit, title, speaker in rows
    ]
    return CourseRadarPublic(hits=hits, topic_weights=course_radar_weights(session, course_id))
