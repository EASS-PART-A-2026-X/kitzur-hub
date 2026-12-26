"""A small PDF cannot buy unbounded parsing work."""

from collections.abc import Callable
from io import BytesIO
from itertools import count

import pytest
from fastapi import status
from fastapi.testclient import TestClient
from pypdf import PageObject, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    NameObject,
    NumberObject,
)

from app import messages, pdf_guard
from app.materials import MAX_MATERIAL_CHARS, MaterialError, extract_material
from app.pdf_guard import MAX_PDF_PAGES, MAX_PDF_STREAM_BYTES, PDF_PARSES_MAX, PDF_SECONDS_MAX
from tests.pdf_factory import make_pdf
from tests.test_materials_endpoint import PDF, upload

LINE = b"(hello world) Tj T*\n"
CHARS_PER_LINE = 12
# Two pages of this pass the text limit, so the third is never needed.
LINES_PER_PAGE = MAX_MATERIAL_CHARS * 6 // 10 // CHARS_PER_LINE
SHARED_PAGES = 10


def shared_stream_pdf(operators: bytes, pages: int, *, in_form: bool = False) -> bytes:
    """Build a PDF whose pages all draw one compressed stream.

    Args:
        operators: Text operators of the shared stream.
        pages: How many pages reuse it.
        in_form: Put the stream in a form that each page draws twice.

    Returns:
        PDF bytes, a few kilobytes however much the stream holds.
    """
    writer = PdfWriter()
    name = NameObject
    font = DictionaryObject(
        {
            name("/Type"): name("/Font"),
            name("/Subtype"): name("/Type1"),
            name("/BaseFont"): name("/Helvetica"),
        }
    )
    fonts = DictionaryObject({name("/F1"): writer._add_object(font)})
    resources = DictionaryObject({name("/Font"): fonts})
    content = DecodedStreamObject()
    content.set_data(b"BT /F1 12 Tf 72 720 Td 14 TL\n" + operators + b"ET")
    shared = content.flate_encode()
    if in_form:
        shared[name("/Subtype")] = name("/Form")
        shared[name("/BBox")] = ArrayObject([NumberObject(n) for n in (0, 0, 612, 792)])
        shared[name("/Resources")] = resources
        forms = DictionaryObject({name("/Fm"): writer._add_object(shared)})
        resources = DictionaryObject({name("/XObject"): forms})
        shared = DecodedStreamObject()
        shared.set_data(b"/Fm Do /Fm Do")
    reference = writer._add_object(shared)
    for _ in range(pages):
        page = writer.add_blank_page(612, 792)
        page[name("/Contents")] = reference
        page[name("/Resources")] = resources
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.fixture
def parsed_pages(monkeypatch: pytest.MonkeyPatch) -> list[PageObject]:
    """Record every page whose text is extracted."""
    parsed: list[PageObject] = []
    extract: Callable[..., str] = PageObject.extract_text

    def recorded(page: PageObject, *args: object, **kwargs: object) -> str:
        """Note the page, then extract it as usual."""
        parsed.append(page)
        return extract(page, *args, **kwargs)

    monkeypatch.setattr(PageObject, "extract_text", recorded)
    return parsed


def test_parsing_stops_once_the_text_is_too_long(parsed_pages: list[PageObject]) -> None:
    """Pages that share one stream are not all parsed before the text limit answers."""
    pdf = shared_stream_pdf(LINE * LINES_PER_PAGE, SHARED_PAGES)
    with pytest.raises(MaterialError, match="Text is longer than"):
        extract_material("exam.pdf", pdf)
    assert (len(parsed_pages), len(pdf) < MAX_MATERIAL_CHARS // 10) == (2, True)


def test_page_count_is_capped(parsed_pages: list[PageObject]) -> None:
    """A PDF with too many pages is refused before any page is parsed."""
    with pytest.raises(MaterialError, match=f"more than {MAX_PDF_PAGES} pages"):
        extract_material("exam.pdf", shared_stream_pdf(LINE, MAX_PDF_PAGES + 1))
    assert parsed_pages == []


def test_huge_page_stream_is_refused() -> None:
    """A page that decompresses past the stream limit is refused without being parsed."""
    pdf = shared_stream_pdf(b" " * MAX_PDF_STREAM_BYTES + LINE * 3, 1)
    with pytest.raises(MaterialError, match="too complex"):
        extract_material("exam.pdf", pdf)


@pytest.mark.parametrize("in_form", [False, True])
def test_deadline_stops_in_the_middle_of_a_page(
    monkeypatch: pytest.MonkeyPatch, *, in_form: bool
) -> None:
    """A page that parses for too long is cut off, also when a form does the work."""
    ticks = count()
    monkeypatch.setattr(pdf_guard, "monotonic", lambda: next(ticks))
    pdf = shared_stream_pdf(LINE * PDF_SECONDS_MAX * 10, 1, in_form=in_form)
    with pytest.raises(MaterialError, match="too complex"):
        extract_material("exam.pdf", pdf)
    assert next(ticks) < PDF_SECONDS_MAX * 2


def test_busy_parser_is_a_503(
    client: TestClient, course_id: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With every parsing slot taken an upload is asked to retry, then works once one is free."""
    monkeypatch.setattr(pdf_guard, "PDF_SLOT_WAIT_SECONDS", 0)
    for _ in range(PDF_PARSES_MAX):
        assert pdf_guard.PDF_SLOTS.acquire(blocking=False)
    try:
        response = upload(client, course_id, "a.pdf", PDF)
    finally:
        pdf_guard.PDF_SLOTS.release(PDF_PARSES_MAX)
    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    assert response.json()["detail"] == messages.PDF_BUSY
    assert upload(client, course_id, "a.pdf", PDF).status_code == status.HTTP_201_CREATED


def test_failed_parses_free_their_slot(monkeypatch: pytest.MonkeyPatch) -> None:
    """Refused PDFs do not use up the parsing slots."""
    monkeypatch.setattr(pdf_guard, "PDF_SLOT_WAIT_SECONDS", 0)
    for _ in range(PDF_PARSES_MAX + 1):
        with pytest.raises(MaterialError, match="no text layer"):
            extract_material("scan.pdf", make_pdf([[]]))
