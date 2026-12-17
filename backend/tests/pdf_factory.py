"""Build tiny PDFs in memory so tests need no binary fixtures.

Text uses the built-in Helvetica font, so it must be ASCII. Hebrew handling is
tested on extracted strings directly (see test_materials.py).
"""

from io import BytesIO

from pypdf import PdfReader, PdfWriter

# A 1 x 1 grey pixel, drawn by pages that ask for an image.
IMAGE = b"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray"
IMAGE += b" /BitsPerComponent 8 /Length 1 >>\nstream\n\x00\nendstream"


def make_pdf(pages: list[list[str]], *, image: bool = False) -> bytes:
    """Create a PDF with one text line per list entry on each page.

    Args:
        pages: Lines of text for each page. An empty list gives a blank page.
        image: Draw one embedded image on every page.

    Returns:
        PDF bytes.
    """
    objects: list[bytes] = []
    page_ids: list[int] = []
    font_id = 3  # 1 catalog, 2 pages, 3 font, then a page and its content per page
    image_id = 4 + 2 * len(pages)  # the image, when drawn, follows the pages
    xobject = f"/XObject << /Im1 {image_id} 0 R >>" if image else ""
    for index, lines in enumerate(pages):
        page_id, content_id = 4 + 2 * index, 5 + 2 * index
        page_ids.append(page_id)
        ops = ["BT /F1 12 Tf 72 720 Td 14 TL"]
        ops += [f"({line}) Tj T*" for line in lines]
        ops.append("ET")
        if image:
            ops.append("q 10 0 0 10 72 600 cm /Im1 Do Q")
        stream = "\n".join(ops).encode("latin-1")
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font_id} 0 R >> {xobject} >> "
            f"/Contents {content_id} 0 R >>".encode()
        )
        objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    if image:
        objects.append(IMAGE)
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    header = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = BytesIO(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(header + objects, start=1):
        offsets.append(out.tell())
        out.write(b"%d 0 obj\n" % number + body + b"\nendobj\n")
    xref = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(offsets) + 1))
    out.writelines(b"%010d 00000 n \n" % offset for offset in offsets)
    out.write(
        b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(offsets) + 1, xref)
    )
    return out.getvalue()


def encrypt(
    pdf: bytes,
    password: str = "secret",
    owner_password: str | None = None,
    algorithm: str | None = None,
) -> bytes:
    """Return a password-protected copy of a PDF.

    Args:
        pdf: Source PDF bytes.
        password: User password to set. An empty one leaves the file readable by anyone.
        owner_password: Owner password; pypdf reuses the user password when it is None.
        algorithm: pypdf encryption algorithm such as "AES-256"; None keeps pypdf's RC4 default.

    Returns:
        Encrypted PDF bytes.
    """
    writer = PdfWriter(clone_from=PdfReader(BytesIO(pdf)))
    writer.encrypt(password, owner_password, algorithm=algorithm)
    out = BytesIO()
    writer.write(out)
    return out.getvalue()
