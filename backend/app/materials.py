"""Text extraction for course materials (syllabus, past exams).

Supported: .pdf (text layer only), .txt, .md. The extracted text is what the AI
service reads in EX3, so it is normalized here once instead of in every consumer.
"""

import hashlib
import re
from collections.abc import Callable
from dataclasses import dataclass
from io import BytesIO
from pathlib import PurePath

from pypdf import PasswordType, PdfReader
from pypdf.errors import LimitReachedError

from app import messages
from app.pdf_guard import MAX_PDF_PAGES, PdfTooComplexError, bounded_parse

MAX_MATERIAL_CHARS = 200_000
MIN_TEXT_CHARS_PER_PAGE = 20
WORD_PER_LINE_AVG = 15
HEBREW = "֐-׿"
# ")" + Hebrew ... "(" with no other bracket or line break in between; longer spans are prose.
MIRRORED_SPAN_MAX = 120
MIRRORED_PAIR = re.compile(rf"\)([{HEBREW}][^()\n]{{0,{MIRRORED_SPAN_MAX}}}?)\(")


class MaterialError(ValueError):
    """The file was read but no usable text came out of it (HTTP 422)."""


class UnsupportedMaterialError(MaterialError):
    """The file type is not supported (HTTP 415)."""


@dataclass
class ExtractedText:
    """Extraction result: normalized text plus the page and embedded image counts for PDFs."""

    text: str
    page_count: int | None
    image_count: int | None = None


def fix_mirrored_brackets(text: str) -> str:
    """Swap parentheses that PDF extraction mirrored inside Hebrew text.

    Developer note: in right-to-left PDFs the glyphs for "(" and ")" are stored
    mirrored, so extraction yields ")חלקם תאי עצב(" for "(חלקם תאי עצב)".
    Only a complete mirrored pair is swapped: ")" directly followed by Hebrew,
    then "(" on the same line with no other bracket in between (the content may
    end in English, as in ")אלגוריתם PCA ("). Single brackets
    next to numbers or English (common in mixed-direction lines such as
    "(2026)ק") are ambiguous, so they are left as extracted.

    Args:
        text: Extracted text.

    Returns:
        Text with the mirrored pairs fixed.
    """
    return MIRRORED_PAIR.sub(r"(\1)", text)


def replace_lone_surrogates(text: str) -> str:
    """Join surrogate pairs and replace lone halves, which UTF-8 cannot encode.

    Args:
        text: Extracted text; a broken font map can leave half a character in it.

    Returns:
        Text that is safe to encode.
    """
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")


def normalize_page(raw: str) -> str:
    """Clean one page of extracted text.

    Developer note: some PDFs come out with every word on its own line. When
    the average line is shorter than a word or two, lines are joined with
    spaces; otherwise line breaks are kept because they carry table and list
    structure (weekly schedules, grading tables).

    Args:
        raw: Text of one page as returned by the PDF library.

    Returns:
        The cleaned page.
    """
    raw = replace_lone_surrogates(raw)
    lines = [re.sub(r"[ \t ]+", " ", line).strip() for line in raw.splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        return ""
    average = sum(len(line) for line in lines) / len(lines)
    joined = " ".join(lines) if average < WORD_PER_LINE_AVG else "\n".join(lines)
    return fix_mirrored_brackets(joined)


def _read_pages(reader: PdfReader, check_deadline: Callable[..., None]) -> tuple[list[str], int]:
    """Read every page, stopping as soon as the file proves too large.

    Developer note: pages can share one compressed stream, so a few kilobytes can hold minutes
    of parsing. The deadline is checked again after each page, because pypdf swallows an error
    raised inside a form and could hand back a page with text missing.

    Args:
        reader: An open, decrypted PDF.
        check_deadline: Raises once the parse has run too long.

    Returns:
        The normalized text of each page, and the number of embedded images.

    Raises:
        MaterialError: Too many pages or too much text.
        PdfTooComplexError: The parse ran too long.
    """
    if len(reader.pages) > MAX_PDF_PAGES:
        raise MaterialError(messages.PDF_TOO_MANY_PAGES.format(limit=MAX_PDF_PAGES))
    pages: list[str] = []
    char_count = image_count = 0
    for page in reader.pages:
        text = normalize_page(page.extract_text(visitor_operand_before=check_deadline) or "")
        check_deadline()
        char_count += len(text)
        if char_count > MAX_MATERIAL_CHARS:
            raise MaterialError(messages.MATERIAL_TOO_LONG.format(limit=MAX_MATERIAL_CHARS))
        pages.append(text)
        image_count += len(page.images)
    return pages, image_count


def extract_pdf(data: bytes) -> ExtractedText:
    """Extract and normalize the text layer of a PDF.

    Args:
        data: PDF bytes.

    Returns:
        Pages joined by blank lines, plus the page count and the number of embedded images,
        so the UI can warn that diagrams were not read.

    Raises:
        MaterialError: For unreadable, encrypted, oversized or image-only (scanned) PDFs.
        PdfBusyError: Too many PDFs are being read right now.
    """
    with bounded_parse() as check_deadline:
        pages, image_count = _parse_pdf(data, check_deadline)
    text = "\n\n".join(page for page in pages if page)
    if len(text.replace(" ", "")) < MIN_TEXT_CHARS_PER_PAGE * max(len(pages), 1):
        raise MaterialError(messages.PDF_NO_TEXT)
    return ExtractedText(text=text, page_count=len(pages), image_count=image_count)


def _parse_pdf(data: bytes, check_deadline: Callable[..., None]) -> tuple[list[str], int]:
    """Open a PDF and read its pages, turning every pypdf failure into a clear reason.

    Args:
        data: PDF bytes.
        check_deadline: Raises once the parse has run too long.

    Returns:
        The normalized text of each page, and the number of embedded images.

    Raises:
        MaterialError: For unreadable, encrypted or oversized PDFs.
    """
    try:
        reader = PdfReader(BytesIO(data))
        # Many syllabi carry only an owner password (no printing or copying) and open with
        # an empty user password, so only a PDF that really needs a password is refused.
        if reader.is_encrypted and reader.decrypt("") == PasswordType.NOT_DECRYPTED:
            raise MaterialError(messages.PDF_PASSWORD)
        return _read_pages(reader, check_deadline)
    except MaterialError:
        raise
    except LimitReachedError, PdfTooComplexError:
        raise MaterialError(messages.PDF_TOO_COMPLEX) from None
    except Exception as exc:
        # pypdf parses untrusted bytes and a damaged file can fail with almost any error
        # (KeyError, ValueError, RecursionError and more), not only PdfReadError. Each one
        # means the same to the user: this file cannot be read, a 422 and not a 500.
        raise MaterialError(messages.PDF_UNREADABLE.format(reason=exc)) from None


def extract_plain(data: bytes) -> ExtractedText:
    """Decode a UTF-8 text or markdown file and normalize line endings.

    Args:
        data: File bytes.

    Returns:
        The text, with no page count.

    Raises:
        MaterialError: If the file is not UTF-8 or is empty.
    """
    try:
        text = data.decode("utf-8-sig").replace("\r\n", "\n").strip()
    except UnicodeDecodeError:
        raise MaterialError(messages.NOT_UTF8) from None
    if not text:
        raise MaterialError(messages.FILE_EMPTY)
    return ExtractedText(text=text, page_count=None)


EXTRACTORS = {".pdf": extract_pdf, ".txt": extract_plain, ".md": extract_plain}


def text_sha256(text: str) -> str:
    """Hash extracted text the way duplicate detection compares materials.

    Args:
        text: The extracted, normalized text.

    Returns:
        The SHA-256 hex digest of the UTF-8 text.
    """
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def extract_material(filename: str, data: bytes) -> ExtractedText:
    """Pick the extractor by file extension and enforce the size limit.

    Args:
        filename: Uploaded file name.
        data: File bytes.

    Returns:
        The extracted text.

    Raises:
        UnsupportedMaterialError: For extensions other than .pdf, .txt and .md.
        MaterialError: If extraction fails or the text is too long.
        PdfBusyError: Too many PDFs are being read right now.
    """
    extractor = EXTRACTORS.get(PurePath(filename or "").suffix.lower())
    if extractor is None:
        raise UnsupportedMaterialError(messages.MATERIAL_FORMATS)
    result = extractor(data)
    if len(result.text) > MAX_MATERIAL_CHARS:
        raise MaterialError(messages.MATERIAL_TOO_LONG.format(limit=MAX_MATERIAL_CHARS))
    return result
