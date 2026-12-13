"""The NDJSON stream contract between the backend and the AI service."""

import pytest
from pydantic import ValidationError

from kitzur_contracts.ai_stream import Failed, LectureSegmentInput
from kitzur_contracts.enums import FailureCode


def test_failed_omits_code_when_unset() -> None:
    """A general answer error keeps its original shape, without a ``code`` key."""
    assert "code" not in Failed(detail="x").model_dump_json()


def test_failed_keeps_code_when_set() -> None:
    """A lecture answer error carries its code."""
    failed = Failed(detail="x", code=FailureCode.VALIDATION)
    assert '"code":"validation"' in failed.model_dump_json()


def test_segment_rejects_unknown_speaker() -> None:
    """Speakers travel as roles; a display label is not a valid value."""
    with pytest.raises(ValidationError):
        LectureSegmentInput(ref="S1", time="00:01", speaker="מרצה", text="t")
