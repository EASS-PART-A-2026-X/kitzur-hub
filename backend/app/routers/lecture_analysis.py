"""Lecture analysis: start a run, read a lecture's analysis, and the course-wide radar (3.10a)."""

from fastapi import APIRouter, HTTPException
from fastapi import status as http_status
from kitzur_contracts.enums import QuestionSource
from sqlalchemy import func
from sqlmodel import col, select

from app import messages
from app.deps import ItemId, RequireAI, SessionDep, get_or_404
from app.job_payloads import AnalyzeLectureInput, JobPublic, job_public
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
from app.models.question import Question
from app.models.task import Task, TaskPublic
from app.queue.enqueue import JobRequest, active_lecture_job, enqueue
from app.queue.throttle import RateLimitBody
from app.radar_weights import course_radar_weights
from app.search.excerpt import format_time
from app.state import ClockDep, EngineDep, QueueSettingsDep, WorkersDep

router = APIRouter(tags=["lecture analysis"])


def _hit_public(hit: RadarHit) -> RadarHitPublic:
    """Build the API view of a radar hit with its display timestamp."""
    return RadarHitPublic.model_validate(hit, update={"timestamp": format_time(hit.start_sec)})


@router.post(
    "/lectures/{lecture_id}/analyze",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
        http_status.HTTP_429_TOO_MANY_REQUESTS: {"model": RateLimitBody},
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
    },
)
def analyze_lecture(
    lecture_id: ItemId,
    session: SessionDep,
    require_ai: RequireAI,
    engine: EngineDep,
    queue_settings: QueueSettingsDep,
    clock: ClockDep,
    workers: WorkersDep,
) -> JobPublic:
    """Enqueue a job that writes the lecture's summary, exam-hint radar and practice cards.

    Raises:
        HTTPException: 404 unknown lecture, 422 a lecture without transcript segments.
        JobActive: The lecture is already being analyzed (409).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    lecture = get_or_404(session, Lecture, lecture_id)
    if not lecture.segments:
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            messages.LECTURE_NO_SEGMENTS.format(lecture_id=lecture_id),
        )
    require_ai()
    job = enqueue(
        engine,
        JobRequest(
            JobKind.ANALYZE_LECTURE,
            AnalyzeLectureInput(lecture_id=lecture_id),
            course_id=lecture.course_id,
            one_per_lecture=lecture_id,
        ),
        queue_settings,
        clock,
    )
    workers.wake()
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
    cards = session.exec(
        select(func.count())
        .select_from(Question)
        .where(
            Question.lecture_id == lecture_id,
            Question.source == QuestionSource.LECTURE_PIPELINE,
        )
    ).one()
    lecture_tasks = session.exec(
        select(Task)
        .where(Task.lecture_id == lecture_id)
        .order_by(col(Task.segment_index).is_(None), col(Task.segment_index), col(Task.id))
    ).all()
    return LectureAnalysisPublic(
        lecture_id=lecture_id,
        summary=None if summary is None else LectureSummaryPublic.model_validate(summary),
        radar_hits=[_hit_public(hit) for hit in hits],
        card_count=cards,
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
        select(RadarHit, Lecture.title)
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
        CourseRadarHitPublic(**_hit_public(hit).model_dump(), lecture_title=title)
        for hit, title in rows
    ]
    return CourseRadarPublic(hits=hits, topic_weights=course_radar_weights(session, course_id))
