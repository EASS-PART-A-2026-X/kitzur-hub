"""Course materials: upload (with text extraction), list, read, rename, delete."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Form, HTTPException, Response, UploadFile
from fastapi import status as http_status
from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.limits import EXAM_YEAR_MAX, EXAM_YEAR_MIN, FILENAME_MAX
from sqlmodel import col, select

from app import messages
from app.deps import PAGE_SIZE_DEFAULT, ItemId, Limit, Offset, SessionDep, get_or_404
from app.errors import DuplicateMaterial
from app.materials import (
    MaterialError,
    UnsupportedMaterialError,
    extract_material,
    text_sha256,
)
from app.models.course import Course
from app.models.material import (
    Material,
    MaterialDetail,
    MaterialKind,
    MaterialPublic,
    MaterialUpdate,
)
from app.routers.lectures import MAX_UPLOAD_BYTES, MAX_UPLOAD_MEGABYTES

# Stored name when the upload has none.
DEFAULT_FILENAME = "material"

router = APIRouter(tags=["materials"])


def check_exam_meta(kind: MaterialKind, exam_year: int | None, exam_term: ExamTerm | None) -> None:
    """Reject an exam year or term on a material that is not a past exam.

    Args:
        kind: The material's kind after the request.
        exam_year: Year the request sets, if any.
        exam_term: Term the request sets, if any.

    Raises:
        HTTPException: 422 when a non-exam gets a year or term.
    """
    if kind != MaterialKind.PAST_EXAM and (exam_year is not None or exam_term is not None):
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT, messages.EXAM_META_ONLY_FOR_PAST_EXAM
        )


def to_public(material: Material) -> MaterialPublic:
    """Build the list view of a material.

    Args:
        material: Table row.

    Returns:
        Metadata plus the length of the extracted text.
    """
    return MaterialPublic.model_validate(material, update={"char_count": len(material.text)})


@router.post(
    "/courses/{course_id}/materials",
    response_model=MaterialPublic,
    status_code=http_status.HTTP_201_CREATED,
    responses={
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_413_CONTENT_TOO_LARGE: {},
        http_status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
    },
)
def upload_material(
    course_id: ItemId,
    file: UploadFile,
    kind: Annotated[MaterialKind, Form()],
    session: SessionDep,
    exam_year: Annotated[int | None, Form(ge=EXAM_YEAR_MIN, le=EXAM_YEAR_MAX)] = None,
    exam_term: Annotated[ExamTerm | None, Form()] = None,
) -> MaterialPublic:
    """Upload a syllabus or past exam and store its extracted text.

    A past exam may carry its year and term, which order past exams newest first.

    Developer note: a plain ``def``, so FastAPI runs it in the thread pool. PDF parsing and
    the database calls are synchronous; inside an ``async def`` they would block every other
    request while a large PDF is parsed or a write waits for the database lock.

    Raises:
        HTTPException: 404 unknown course, 409 same text already in this course,
            413 file too large, 415 unsupported format, 422 no usable text or an exam
            year or term on a syllabus.
    """
    get_or_404(session, Course, course_id)
    check_exam_meta(kind, exam_year, exam_term)
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            http_status.HTTP_413_CONTENT_TOO_LARGE,
            messages.FILE_TOO_LARGE.format(megabytes=MAX_UPLOAD_MEGABYTES),
        )
    filename = (file.filename or DEFAULT_FILENAME)[:FILENAME_MAX]
    try:
        extracted = extract_material(filename, data)
    except UnsupportedMaterialError as exc:
        raise HTTPException(http_status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(exc)) from None
    except MaterialError as exc:
        raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None

    sha256 = text_sha256(extracted.text)
    duplicate = session.exec(
        select(Material.id).where(Material.course_id == course_id, Material.sha256 == sha256)
    ).first()
    if duplicate is not None:
        raise HTTPException(
            http_status.HTTP_409_CONFLICT, DuplicateMaterial(material_id=duplicate).model_dump()
        )

    material = Material(
        course_id=course_id,
        kind=kind,
        filename=filename,
        text=extracted.text,
        page_count=extracted.page_count,
        image_count=extracted.image_count,
        exam_year=exam_year,
        exam_term=exam_term,
        sha256=sha256,
        created_at=datetime.now(UTC),
    )
    session.add(material)
    session.commit()
    session.refresh(material)
    return to_public(material)


@router.get("/courses/{course_id}/materials", response_model=list[MaterialPublic])
def list_materials(
    course_id: ItemId,
    session: SessionDep,
    kind: MaterialKind | None = None,
    limit: Limit = PAGE_SIZE_DEFAULT,
    offset: Offset = 0,
) -> list[MaterialPublic]:
    """List a course's materials, newest first, optionally filtered by kind."""
    get_or_404(session, Course, course_id)
    query = select(Material).where(Material.course_id == course_id)
    if kind is not None:
        query = query.where(Material.kind == kind)
    query = query.order_by(col(Material.created_at).desc(), col(Material.id).desc())
    return [to_public(m) for m in session.exec(query.offset(offset).limit(limit))]


@router.get("/materials/{material_id}", response_model=MaterialDetail)
def read_material(material_id: ItemId, session: SessionDep) -> MaterialDetail:
    """Return one material with its extracted text."""
    material = get_or_404(session, Material, material_id)
    return MaterialDetail.model_validate(material, update={"char_count": len(material.text)})


@router.patch(
    "/materials/{material_id}",
    response_model=MaterialPublic,
    responses={http_status.HTTP_422_UNPROCESSABLE_CONTENT: {}},
)
def update_material(
    material_id: ItemId, body: MaterialUpdate, session: SessionDep
) -> MaterialPublic:
    """Change the kind, display name or exam date. The extracted text cannot be edited.

    Turning a past exam into a syllabus clears its exam year and term.

    Raises:
        HTTPException: 404 unknown material, 422 an exam year or term on a syllabus.
    """
    material = get_or_404(session, Material, material_id)
    kind = body.kind or material.kind
    check_exam_meta(kind, body.exam_year, body.exam_term)
    material.sqlmodel_update(body.model_dump(exclude_unset=True))
    if kind != MaterialKind.PAST_EXAM:
        material.exam_year = None
        material.exam_term = None
    session.commit()
    session.refresh(material)
    return to_public(material)


@router.delete("/materials/{material_id}", status_code=http_status.HTTP_204_NO_CONTENT)
def delete_material(material_id: ItemId, session: SessionDep) -> Response:
    """Delete a material."""
    session.delete(get_or_404(session, Material, material_id))
    session.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
