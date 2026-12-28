"""Course materials: upload (with text extraction), list, read, rename, delete."""

from datetime import UTC, datetime
from pathlib import PurePath
from typing import Annotated

from fastapi import APIRouter, Form, HTTPException, Response, UploadFile
from fastapi import status as http_status
from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.limits import EXAM_YEAR_MAX, EXAM_YEAR_MIN, FILENAME_MAX
from sqlmodel import col, select

from app import messages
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
from app.errors import DuplicateMaterial
from app.materials import (
    MaterialError,
    UnsupportedMaterialError,
    extract_material,
    text_sha256,
)
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.material import (
    Material,
    MaterialDetail,
    MaterialKind,
    MaterialPublic,
    MaterialUpdate,
)
from app.pdf_guard import PdfBusyError
from app.uploads import read_upload, refuse_duplicate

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


def shorten_filename(name: str) -> str:
    """Cut a file name to the stored limit, keeping its extension when that fits.

    Args:
        name: The uploaded file's name.

    Returns:
        A name of at most ``FILENAME_MAX`` characters.
    """
    if len(name) <= FILENAME_MAX:
        return name
    suffix = PurePath(name).suffix
    if len(suffix) >= FILENAME_MAX:
        return name[:FILENAME_MAX]
    return name[: FILENAME_MAX - len(suffix)] + suffix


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
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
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
            year or term on a syllabus, 503 too many PDFs being read at once.
    """
    get_or_404(session, Course, course_id)
    check_exam_meta(kind, exam_year, exam_term)
    data = read_upload(file)
    filename = file.filename or DEFAULT_FILENAME
    try:
        extracted = extract_material(filename, data)
    except UnsupportedMaterialError as exc:
        raise HTTPException(http_status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(exc)) from None
    except MaterialError as exc:
        raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    except PdfBusyError as exc:
        raise HTTPException(http_status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from None

    material = Material(
        course_id=course_id,
        kind=kind,
        filename=shorten_filename(filename),
        text=extracted.text,
        page_count=extracted.page_count,
        image_count=extracted.image_count,
        exam_year=exam_year,
        exam_term=exam_term,
        sha256=text_sha256(extracted.text),
        created_at=datetime.now(UTC),
    )
    with refuse_duplicate(session, material, lambda row_id: DuplicateMaterial(material_id=row_id)):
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
    material_id: ItemId, body: MaterialUpdate, session: WriteSessionDep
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


@router.delete(
    "/materials/{material_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_403_FORBIDDEN: {}},
)
def delete_material(material_id: ItemId, session: WriteSessionDep) -> Response:
    """Delete a material and drop any dangling reference from its course's exam template."""
    material = get_or_404(session, Material, material_id)
    refuse_demo(material)
    template = session.exec(
        select(ExamTemplate).where(ExamTemplate.course_id == material.course_id)
    ).first()
    if template is not None and material_id in template.source_material_ids:
        template.source_material_ids = [
            source_id for source_id in template.source_material_ids if source_id != material_id
        ]
        session.add(template)
    session.delete(material)
    session.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
