"""Why an attempt cannot be graded, as a stable code the frontend translates.

Developer note: the student must see which part failed and why (a typo in an edge list, not a
wrong answer), so the 422 body carries ``part_id`` and a code instead of English text only.
Part ids are unique only within a question, so a mock exam's 422 names the question too.
"""

from enum import StrEnum

from pydantic import BaseModel


class GradingErrorCode(StrEnum):
    """What is wrong with one part's answer."""

    UNKNOWN_PART = "unknown_part"
    WRONG_ANSWER_TYPE = "wrong_answer_type"
    CHOICE_OUT_OF_RANGE = "choice_out_of_range"
    NUMBER_INVALID = "number_invalid"
    SEQUENCE_EMPTY = "sequence_empty"
    SEQUENCE_UNCLEAR = "sequence_unclear"
    EDGE_INVALID = "edge_invalid"
    UNKNOWN_RUBRIC_ITEMS = "unknown_rubric_items"
    DUPLICATE_TICKS = "duplicate_ticks"


class GradingProblem(BaseModel):
    """The ``detail`` of a 422 for an answer that does not fit its part.

    ``question_id`` is the mock exam question the part belongs to, null in practice.
    """

    code: GradingErrorCode
    question_id: int | None
    part_id: str
    message: str


class GradingProblemBody(BaseModel):
    """A 422 body for an answer that does not fit its part, shaped like ``HTTPException``."""

    detail: GradingProblem


class GradingError(ValueError):
    """An answer cannot be graded against its part (shown to the student as a 422)."""

    def __init__(self, code: GradingErrorCode, part_id: str, message: str) -> None:
        """Keep the code and part for the response.

        Args:
            code: What is wrong.
            part_id: The part whose answer is wrong.
            message: English detail from ``app.messages``, for logs and API clients.
        """
        super().__init__(message)
        self.problem = GradingProblem(code=code, question_id=None, part_id=part_id, message=message)
