"""Lectures under a course (list, import) and by id (read, patch, delete).

New rows only from ``POST …/lectures/import``; importers normalize and anonymize speakers.
Re-importing the same transcript in one course is rejected (409).
Full segments only on GET ``/lectures/{id}``.
"""

from collections.abc import Callable

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response, UploadFile
from fastapi import status as http_status
from sqlalchemy import Engine, union
from sqlmodel import Session, col, select

from app.ai_client import AIClient, AIFactoryDep
from app.deps import (
    PAGE_SIZE_DEFAULT,
    ItemId,
    Limit,
    Offset,
    SessionDep,
    WriteSessionDep,
    get_or_404,
    refuse_demo,
)
from app.errors import DuplicateLecture
from app.importers import TranscriptError, UnsupportedFormatError, build_lecture
from app.models.common import saved_id
from app.models.course import Course
from app.models.lecture import Lecture, LectureDetail, LecturePublic, LectureUpdate
from app.models.lecture_analysis import LectureSummary, RadarHit
from app.models.question import Question
from app.models.task import Task
from app.question_build import detach_dependents
from app.queue.cancel import end_lecture_jobs
from app.search.embeddings import embed_lecture
from app.search.index import delete_lecture_index, index_lecture
from app.state import ClockDep, EngineDep
from app.uploads import read_upload, refuse_duplicate

router = APIRouter(tags=["lectures"])


def _analyzed_lecture_ids(session: Session, lecture_ids: list[int]) -> set[int]:
    """Return the subset of ``lecture_ids`` that have saved analysis output.

    Developer note: mirrors ``hasAnalysis`` in the frontend (summary, radar hit, or
    lecture-linked task). Practice cards alone do not count because students can generate
    them without analyzing the lecture. Runs one UNION query across the whole batch.

    Args:
        session: Open database session.
        lecture_ids: Lecture ids to check.

    Returns:
        Ids of lectures that have been analyzed.
    """
    if not lecture_ids:
        return set()
    query = union(
        select(col(LectureSummary.lecture_id)).where(
            col(LectureSummary.lecture_id).in_(lecture_ids)
        ),
        select(col(RadarHit.lecture_id)).where(col(RadarHit.lecture_id).in_(lecture_ids)),
        select(col(Task.lecture_id)).where(col(Task.lecture_id).in_(lecture_ids)),
    )
    return {lecture_id for lecture_id in session.scalars(query).all() if lecture_id is not None}


def to_public(lecture: Lecture, *, analyzed: bool = False) -> LecturePublic:
    """Build the list view of a lecture without its transcript.

    Args:
        lecture: Table row.
        analyzed: Whether the lecture has saved analysis output.

    Returns:
        Metadata plus the number of transcript segments and analyzed flag.
    """
    return LecturePublic.model_validate(
        lecture, update={"segment_count": len(lecture.segments), "analyzed": analyzed}
    )


def to_detail(lecture: Lecture, *, analyzed: bool = False) -> LectureDetail:
    """Build the single-item view of a lecture, including its transcript.

    Args:
        lecture: Table row.
        analyzed: Whether the lecture has saved analysis output.

    Returns:
        Metadata plus validated segments and analyzed flag.
    """
    return LectureDetail.model_validate(
        lecture, update={"segment_count": len(lecture.segments), "analyzed": analyzed}
    )


def detach_lecture_questions(session: Session, lecture_id: int) -> None:
    """Give questions that share stimuli with this lecture's questions their own copies.

    Developer note: the flush comes before the lecture's delete, because the database cascade
    removes the lecture's questions and an update of one of them would then match no row.

    Args:
        session: Open session; the caller commits together with the delete.
        lecture_id: The lecture about to be deleted.
    """
    shared_ids = select(Question.shared_stimulus_from_id).where(
        col(Question.shared_stimulus_from_id).is_not(None)
    )
    sources = session.exec(
        select(Question).where(Question.lecture_id == lecture_id, col(Question.id).in_(shared_ids))
    ).all()
    for source in sources:
        detach_dependents(session, source)
    session.flush()


def save_imported(
    lecture: Lecture,
    session: Session,
    background: BackgroundTasks,
    engine: Engine,
    make_ai: Callable[[], AIClient],
) -> LecturePublic:
    """Store an imported lecture, index it for search and queue its embeddings.

    Shared by the file and the link import so both deduplicate and index the same way.

    Args:
        lecture: Unsaved lecture built by an importer.
        session: Request session.
        background: Request background tasks (embedding runs after the response).
        engine: Engine for the background embedding.
        make_ai: AI client factory for the background embedding.

    Returns:
        The saved lecture.

    Raises:
        HTTPException: 409 when the same transcript is already in this course.
    """
    with refuse_duplicate(session, lecture, lambda row_id: DuplicateLecture(lecture_id=row_id)):
        session.add(lecture)
        session.flush()
        index_lecture(session, lecture)
        session.commit()
    session.refresh(lecture)
    background.add_task(embed_lecture, engine, make_ai, saved_id(lecture.id, "lecture"))
    return to_public(lecture)


@router.get("/courses/{course_id}/lectures", response_model=list[LecturePublic])
def list_lectures(
    course_id: ItemId, session: SessionDep, limit: Limit = PAGE_SIZE_DEFAULT, offset: Offset = 0
) -> list[LecturePublic]:
    """List a course's lectures ordered by date, undated lectures last."""
    get_or_404(session, Course, course_id)

    # NULL held_on sorts after dated lectures (same pattern as task due_at).
    query = (
        select(Lecture)
        .where(Lecture.course_id == course_id)
        .order_by(col(Lecture.held_on).is_(None), col(Lecture.held_on), col(Lecture.id))
    )
    lectures = list(session.exec(query.offset(offset).limit(limit)))
    analyzed = _analyzed_lecture_ids(session, [saved_id(lec.id, "lecture") for lec in lectures])

    return [to_public(lec, analyzed=saved_id(lec.id, "lecture") in analyzed) for lec in lectures]


@router.post(
    "/courses/{course_id}/lectures/import",
    response_model=LecturePublic,
    status_code=http_status.HTTP_201_CREATED,
    responses={
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_413_CONTENT_TOO_LARGE: {},
        http_status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
    },
)
def import_lecture(
    course_id: ItemId,
    file: UploadFile,
    session: SessionDep,
    background: BackgroundTasks,
    engine: EngineDep,
    make_ai: AIFactoryDep,
) -> LecturePublic:
    """Create a lecture from an uploaded transcript file.

    Accepted: Kitzur ``.transcript.md``, raw Zoom ``.json``, ``.vtt`` and ``.txt``.
    Speakers are anonymized before anything is stored.

    Developer note: a plain ``def``, so FastAPI runs it in the thread pool. Parsing, speaker
    anonymization and the search index insert are synchronous and take a noticeable moment on
    a long transcript; inside an ``async def`` they would stall every other request, including
    the live job streams. Only MAX_UPLOAD_BYTES + 1 bytes are read, so an oversized upload is
    a 413 without copying the whole spooled file into memory.

    Raises:
        HTTPException: 404 unknown course, 409 same transcript already in this
            course, 413 file too large, 415 unsupported format, 422 unusable content.
    """
    get_or_404(session, Course, course_id)

    data = read_upload(file)

    try:
        lecture = build_lecture(course_id, file.filename or "", data)
    except UnsupportedFormatError as exc:
        raise HTTPException(http_status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(exc)) from None
    except TranscriptError as exc:
        raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None

    return save_imported(lecture, session, background, engine, make_ai)


@router.get("/lectures/{lecture_id}", response_model=LectureDetail)
def read_lecture(lecture_id: ItemId, session: SessionDep) -> LectureDetail:
    """Return one lecture with its transcript."""
    lecture = get_or_404(session, Lecture, lecture_id)
    return to_detail(lecture, analyzed=lecture_id in _analyzed_lecture_ids(session, [lecture_id]))


@router.patch("/lectures/{lecture_id}", response_model=LecturePublic)
def update_lecture(
    lecture_id: ItemId, body: LectureUpdate, session: WriteSessionDep
) -> LecturePublic:
    """Rename or re-date a lecture. The transcript cannot be edited."""
    lecture = get_or_404(session, Lecture, lecture_id)

    lecture.sqlmodel_update(body.model_dump(exclude_unset=True))

    session.commit()
    session.refresh(lecture)

    return to_public(lecture, analyzed=lecture_id in _analyzed_lecture_ids(session, [lecture_id]))


@router.delete(
    "/lectures/{lecture_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_403_FORBIDDEN: {}},
)
def delete_lecture(lecture_id: ItemId, session: WriteSessionDep, clock: ClockDep) -> Response:
    """Delete a lecture and its search index rows, and end its queued and running jobs.

    Its questions go with it; questions sharing their stimuli get copies of them first.
    """
    lecture = get_or_404(session, Lecture, lecture_id)
    refuse_demo(lecture)
    detach_lecture_questions(session, lecture_id)
    end_lecture_jobs(session, lecture_id, clock())
    session.delete(lecture)
    delete_lecture_index(session, lecture_id)
    session.commit()

    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
