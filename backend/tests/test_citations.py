"""The citation validator on its own: quote matching, deduplication and malformed results."""

import pytest
from kitzur_contracts.ai_stream import Citation as LectureCitation
from kitzur_contracts.ai_stream import LectureResult
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.quotes import grounded_quote

from app.pipelines.citations import validate_lecture_result
from app.pipelines.registry import JobError
from app.search.retrieve import RetrievedSegment
from tests.ask_helpers import EXCERPT


def test_faithful_quote_survives_spacing_and_ellipses() -> None:
    """A real quote with extra spaces and ellipses is kept, normalized."""
    assert grounded_quote(" ...מריץ   קונטיינרים... ", EXCERPT) == "מריץ קונטיינרים"


LONG_QUOTE = ("מילה " * 30)[:QUOTE_MAX].strip()
SEGMENT = RetrievedSegment(
    lecture_id=1,
    lecture_title="שיעור",
    seg_index=3,
    start_sec=180.0,
    end_sec=230.0,
    speaker=SpeakerRole.LECTURER,
    excerpt=f"...{LONG_QUOTE} עוד משפט אמיתי בהרצאה...",
)


def test_validator_dedupes_and_trims_quotes() -> None:
    """Two refs to the same segment become one citation; a quote at the contract limit is kept."""
    raw = LectureResult(
        type="result",
        supported=True,
        answer="תשובה",
        citations=[
            LectureCitation(segment_ref="S1", quote=LONG_QUOTE),
            LectureCitation(segment_ref="S2", quote="עוד משפט"),
        ],
    )

    result, _ = validate_lecture_result(raw, {"S1": SEGMENT, "S2": SEGMENT})

    assert len(result.citations) == 1
    assert result.citations[0].quote == LONG_QUOTE


def test_an_invented_quote_does_not_hide_a_real_one_for_the_same_segment() -> None:
    """The invented quote is dropped and the real one after it is kept."""
    raw = LectureResult(
        type="result",
        supported=True,
        answer="תשובה",
        citations=[
            LectureCitation(segment_ref="S1", quote="מומצא לגמרי"),
            LectureCitation(segment_ref="S1", quote="עוד משפט אמיתי"),
        ],
    )

    result, dropped = validate_lecture_result(raw, {"S1": SEGMENT})

    assert ([c.quote for c in result.citations], dropped) == (["עוד משפט אמיתי"], 1)


@pytest.mark.parametrize(
    "raw",
    [
        LectureResult(type="result", supported=True, answer="תשובה", citations=[]),
        LectureResult(
            type="result",
            supported=True,
            answer=" ",
            citations=[LectureCitation(segment_ref="S1", quote="q")],
        ),
        LectureResult(type="result", supported=False, general_answer=" "),
    ],
)
def test_validator_rejects_malformed_results(raw: LectureResult) -> None:
    """A supported answer needs text and citations; an unsupported one needs a fallback."""
    with pytest.raises(JobError) as caught:
        validate_lecture_result(raw, {"S1": SEGMENT})
    assert caught.value.reason == "ai_bad_output"
    assert caught.value.retryable is False
