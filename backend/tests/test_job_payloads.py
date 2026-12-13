"""Typed job inputs and results: the ask result keeps its supported/unsupported shape."""

import pytest
from kitzur_contracts.enums import SpeakerRole
from pydantic import ValidationError

from app.job_payloads import AskLectureResult, CitationPublic

CITATION = CitationPublic(
    lecture_id=1,
    lecture_title="Docker",
    seg_index=0,
    start_sec=0.0,
    end_sec=5.0,
    speaker=SpeakerRole.LECTURER,
    quote="קונטיינרים",
)


def test_supported_result_requires_citations() -> None:
    """A supported answer with no citation is not a valid result."""
    with pytest.raises(ValidationError):
        AskLectureResult(supported=True, answer="a", citations=[], general_answer=None)


def test_unsupported_result_has_no_citations() -> None:
    """An unsupported answer cannot carry citations or lecture text."""
    with pytest.raises(ValidationError):
        AskLectureResult(
            supported=False, answer=None, citations=[CITATION], general_answer="general"
        )


def test_valid_shapes_are_accepted() -> None:
    """Both legal shapes validate."""
    AskLectureResult(supported=True, answer="a", citations=[CITATION], general_answer=None)
    AskLectureResult(supported=False, answer=None, citations=[], general_answer="g")
