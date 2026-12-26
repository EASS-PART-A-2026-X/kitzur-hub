"""Bounds on the work one uploaded PDF may cost, and on how many are read at once."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from threading import BoundedSemaphore
from time import monotonic

from pypdf import apply_configuration

from app import messages

# Far more pages than a syllabus or an exam has.
MAX_PDF_PAGES = 500
# One decompressed PDF stream; a page of dense vector drawings stays well under it.
MAX_PDF_STREAM_BYTES = 10_000_000
# A real document is read in a few seconds, so one still running after this is not one.
PDF_SECONDS_MAX = 20
# Parsing holds the interpreter lock, so more parses at once would only slow every request.
PDF_PARSES_MAX = 2
# Long enough for a normal parse ahead to finish, short enough to free the request thread.
PDF_SLOT_WAIT_SECONDS = 5
PDF_SLOTS = BoundedSemaphore(PDF_PARSES_MAX)


class PdfTooComplexError(RuntimeError):
    """Reading the PDF takes longer than any real document needs."""


class PdfBusyError(RuntimeError):
    """Too many PDFs are being read right now (HTTP 503)."""


def deadline_check() -> Callable[..., None]:
    """Start the clock of one parse.

    Returns:
        A check that raises ``PdfTooComplexError`` once ``PDF_SECONDS_MAX`` has passed. It
        ignores its arguments, so pypdf can call it before every operator on a page.
    """
    deadline = monotonic() + PDF_SECONDS_MAX

    def check(*_operator: object) -> None:
        """Stop the parse when its time is up."""
        if monotonic() > deadline:
            raise PdfTooComplexError(messages.PDF_TOO_COMPLEX)

    return check


@contextmanager
def bounded_parse() -> Iterator[Callable[..., None]]:
    """Hold one of the few parsing slots, with pypdf's stream limits lowered.

    Yields:
        The parse's deadline check.

    Raises:
        PdfBusyError: No slot came free in time.
    """
    if not PDF_SLOTS.acquire(timeout=PDF_SLOT_WAIT_SECONDS):
        raise PdfBusyError(messages.PDF_BUSY)
    try:
        with apply_configuration(
            zlib_maximum_output_length=MAX_PDF_STREAM_BYTES,
            lzw_maximum_output_length=MAX_PDF_STREAM_BYTES,
            run_length_maximum_output_length=MAX_PDF_STREAM_BYTES,
            array_based_stream_maximum_output_length=MAX_PDF_STREAM_BYTES,
        ):
            yield deadline_check()
    finally:
        PDF_SLOTS.release()
