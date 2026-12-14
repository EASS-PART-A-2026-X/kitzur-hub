"""The backend to AI service HTTP contract: request bodies and the NDJSON stream events."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from kitzur_contracts.enums import FailureCode, SpeakerRole
from kitzur_contracts.limits import (
    MAX_SEGMENTS,
    QUESTION_MAX,
    QUOTE_MAX,
    SEGMENT_REF_MAX,
    SEGMENT_TEXT_MAX,
    SEGMENT_TIME_MAX,
)

DUPLICATE_SEGMENT_REFS = "Segment refs must be unique"


class GeneralAnswerRequest(BaseModel):
    """A student question the lectures did not answer."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=QUESTION_MAX)


class LectureSegmentInput(BaseModel):
    """One retrieved lecture excerpt, labelled with a short opaque ref such as ``S1``."""

    model_config = ConfigDict(extra="forbid")

    ref: str = Field(min_length=1, max_length=SEGMENT_REF_MAX)
    time: str = Field(min_length=1, max_length=SEGMENT_TIME_MAX)
    speaker: SpeakerRole
    text: str = Field(min_length=1, max_length=SEGMENT_TEXT_MAX)


class LectureAnswerRequest(BaseModel):
    """A student question plus the lecture excerpts the answer may cite."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=QUESTION_MAX)
    segments: list[LectureSegmentInput] = Field(min_length=1, max_length=MAX_SEGMENTS)

    @model_validator(mode="after")
    def refs_are_unique(self) -> LectureAnswerRequest:
        """Reject duplicate refs, since a citation must point at exactly one excerpt.

        Returns:
            The validated request.

        Raises:
            ValueError: Two segments share a ref.
        """
        refs = [segment.ref for segment in self.segments]
        if len(refs) != len(set(refs)):
            # standards: allow inline-message - contracts has no messages module (owner)
            raise ValueError(DUPLICATE_SEGMENT_REFS)
        return self


class Citation(BaseModel):
    """A short verbatim quote from one provided excerpt."""

    model_config = ConfigDict(extra="forbid")

    segment_ref: str = Field(min_length=1, max_length=SEGMENT_REF_MAX)
    quote: str = Field(min_length=1, max_length=QUOTE_MAX)


class CitationOutput(BaseModel):
    """A citation as the model writes it; the output validator trims it to ``Citation`` limits.

    Developer note: a hard length limit here would turn a 121-character quote into a schema
    failure that burns the one retry without a ``validator_retry`` event, while trimming it
    keeps a verbatim prefix that is still grounded.
    """

    model_config = ConfigDict(extra="forbid")

    segment_ref: str = Field(min_length=1, max_length=SEGMENT_REF_MAX)
    quote: str = Field(min_length=1)


class LectureAnswerOutput(BaseModel):
    """The structured output the lecture agent must produce."""

    model_config = ConfigDict(extra="forbid")

    supported: bool
    answer: str | None = None
    citations: list[CitationOutput] = Field(default_factory=list)
    general_answer: str | None = None


class Started(BaseModel):
    """The model request is about to be sent."""

    type: Literal["started"] = "started"
    model: str


class Progress(BaseModel):
    """Characters of output received so far (a measured count, not an estimate)."""

    type: Literal["progress"] = "progress"
    chars: int = Field(ge=0)


class Result(BaseModel):
    """The final, validated answer. Always the last event of a successful stream."""

    type: Literal["result"] = "result"
    answer: str


class ValidatorRetry(BaseModel):
    """The output validator rejected an answer and the model is asked to try again."""

    type: Literal["validator_retry"] = "validator_retry"
    retry: int = Field(ge=1)
    reason: str


class LectureResult(BaseModel):
    """The final, validated lecture answer. Always the last event of a successful stream."""

    type: Literal["result"] = "result"
    supported: bool
    answer: str | None = None
    citations: list[Citation] = Field(default_factory=list)
    general_answer: str | None = None


class Failed(BaseModel):
    """The model run failed after the stream started. Always the last event."""

    type: Literal["error"] = "error"
    detail: str
    # Left out of the JSON when unset, so /answer/general errors keep their original shape.
    code: FailureCode | None = Field(default=None, exclude_if=lambda code: code is None)


StreamEvent = Annotated[Started | Progress | Result | Failed, Field(discriminator="type")]

LectureStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | LectureResult | Failed, Field(discriminator="type")
]
