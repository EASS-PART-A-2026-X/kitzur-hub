"""Lecture import from a link. Only YouTube videos with captions are supported."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi import status as http_status

from app.ai_client import AIFactoryDep
from app.deps import ItemId, SessionDep, get_or_404
from app.errors import LinkImportFailure
from app.importers import TranscriptError, to_lecture
from app.importers.common import LinkImportError, LinkImportReason
from app.importers.youtube import import_youtube
from app.importers.youtube_fetch import CaptionFetcher, TitleFetcher, fetch_captions, fetch_title
from app.models.course import Course
from app.models.lecture import LectureLinkImport, LecturePublic, SourceFormat
from app.routers.lectures import save_imported
from app.state import EngineDep

# A block from YouTube is the server's network, not the user's input; a 503 says "not now, here".
STATUS_BY_REASON = {
    LinkImportReason.INVALID_LINK: http_status.HTTP_422_UNPROCESSABLE_CONTENT,
    LinkImportReason.VIDEO_UNAVAILABLE: http_status.HTTP_422_UNPROCESSABLE_CONTENT,
    LinkImportReason.NO_CAPTIONS: http_status.HTTP_422_UNPROCESSABLE_CONTENT,
    LinkImportReason.BLOCKED: http_status.HTTP_503_SERVICE_UNAVAILABLE,
    LinkImportReason.FETCH_FAILED: http_status.HTTP_502_BAD_GATEWAY,
}

router = APIRouter(tags=["lectures"])


def get_caption_fetcher() -> CaptionFetcher:
    """Provide the YouTube caption fetcher (overridden in tests)."""
    return fetch_captions


def get_title_fetcher() -> TitleFetcher:
    """Provide the YouTube title fetcher (overridden in tests)."""
    return fetch_title


@router.post(
    "/courses/{course_id}/lectures/import-link",
    response_model=LecturePublic,
    status_code=http_status.HTTP_201_CREATED,
    responses={
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": LinkImportFailure},
        http_status.HTTP_502_BAD_GATEWAY: {"model": LinkImportFailure},
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {"model": LinkImportFailure},
    },
)
def import_lecture_link(
    course_id: ItemId,
    body: LectureLinkImport,
    session: SessionDep,
    background: BackgroundTasks,
    engine: EngineDep,
    make_ai: AIFactoryDep,
    fetch: Annotated[CaptionFetcher, Depends(get_caption_fetcher)],
    title: Annotated[TitleFetcher, Depends(get_title_fetcher)],
) -> LecturePublic:
    """Create a lecture from the captions of a YouTube video.

    Developer note: a plain ``def`` so FastAPI runs the network calls in the thread pool. The
    fetch happens before the course lookup so no database read stays open across it; an
    unknown course is still a 404, just after the fetch.

    Raises:
        HTTPException: 404 unknown course, 409 same transcript already in this course,
            422/502/503 with a ``LinkImportFailure`` detail when the link cannot be imported.
    """
    try:
        transcript = import_youtube(body.url, fetch, title)
    except LinkImportError as exc:
        failure = LinkImportFailure(message=str(exc), reason=exc.reason)
        raise HTTPException(STATUS_BY_REASON[exc.reason], failure.model_dump()) from None
    except TranscriptError as exc:
        raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None

    get_or_404(session, Course, course_id)
    lecture = to_lecture(course_id, SourceFormat.YOUTUBE, transcript)
    return save_imported(lecture, session, background, engine, make_ai)
