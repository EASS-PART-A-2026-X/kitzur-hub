"""The HTTP contract: request bodies and the NDJSON stream events."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

QUESTION_MAX = 500


class GeneralAnswerRequest(BaseModel):
    """A student question the lectures did not answer."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=QUESTION_MAX)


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


class Failed(BaseModel):
    """The model run failed after the stream started. Always the last event."""

    type: Literal["error"] = "error"
    detail: str


StreamEvent = Annotated[Started | Progress | Result | Failed, Field(discriminator="type")]
