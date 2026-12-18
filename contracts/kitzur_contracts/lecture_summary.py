"""Kitzur-style lecture summary shapes shared by the backend, the AI service and evals (3.10d).

A section explains one topic the way the original Kitzur extension does: what it is, why it
matters, how it works, a worked example and a step flow. It is tied to the transcript by the
segment where the topic starts, not by a verbatim quote.
"""

from typing import Annotated, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.limits import (
    GLOSSARY_DEFINITION_MAX,
    GLOSSARY_TERM_MAX,
    GLOSSARY_TERMS_MAX,
    SUMMARY_EXAMPLE_FIELD_MAX,
    SUMMARY_FLOW_LABEL_MAX,
    SUMMARY_FLOW_STEP_MAX,
    SUMMARY_FLOW_STEPS_MAX,
    SUMMARY_FLOW_STEPS_MIN,
    SUMMARY_HOW_ITEM_MAX,
    SUMMARY_HOW_MAX,
    SUMMARY_OVERVIEW_MAX,
    SUMMARY_SECTION_TITLE_MAX,
    SUMMARY_SECTIONS_MAX,
    SUMMARY_WHAT_MAX,
    SUMMARY_WHY_MAX,
)
from kitzur_contracts.stimuli import FORBID

HowStep = Annotated[str, Field(min_length=1, max_length=SUMMARY_HOW_ITEM_MAX)]
FlowStep = Annotated[str, Field(min_length=1, max_length=SUMMARY_FLOW_STEP_MAX)]
ExampleField = Annotated[str, Field(max_length=SUMMARY_EXAMPLE_FIELD_MAX)]


class SummaryExample(BaseModel):
    """A worked example from the lecture: the problem, its solution and the lesson."""

    model_config = FORBID

    problem: ExampleField = ""
    solution: ExampleField = ""
    takeaway: ExampleField = ""

    @model_validator(mode="after")
    def check_not_empty(self) -> Self:
        """Require at least one non-empty field.

        Returns:
            The validated example.

        Raises:
            ValueError: All three fields are empty.
        """
        if not (self.problem or self.solution or self.takeaway):
            raise ValueError(messages.SUMMARY_EXAMPLE_EMPTY)
        return self


class SummaryFlow(BaseModel):
    """An ordered process the lecturer walked through, as short step labels."""

    model_config = FORBID

    label: str = Field(default="", max_length=SUMMARY_FLOW_LABEL_MAX)
    steps: list[FlowStep] = Field(
        min_length=SUMMARY_FLOW_STEPS_MIN, max_length=SUMMARY_FLOW_STEPS_MAX
    )


class SummarySectionDraft(BaseModel):
    """One topic of a lecture summary, starting at ``segment_index``."""

    model_config = FORBID

    title: str = Field(min_length=1, max_length=SUMMARY_SECTION_TITLE_MAX)
    what: str = Field(min_length=1, max_length=SUMMARY_WHAT_MAX)
    why: str = Field(min_length=1, max_length=SUMMARY_WHY_MAX)
    how: list[HowStep] = Field(min_length=1, max_length=SUMMARY_HOW_MAX)
    example: SummaryExample | None = None
    flow: SummaryFlow | None = None
    segment_index: int = Field(ge=0)


class SummarySection(SummarySectionDraft):
    """A saved summary section with the segment's resolved timestamp in seconds."""

    start_sec: float = Field(ge=0, allow_inf_nan=False)


class GlossaryTerm(BaseModel):
    """A term the lecture uses and its short definition."""

    model_config = FORBID

    term: str = Field(min_length=1, max_length=GLOSSARY_TERM_MAX)
    definition: str = Field(min_length=1, max_length=GLOSSARY_DEFINITION_MAX)


Glossary = Annotated[list[GlossaryTerm], Field(max_length=GLOSSARY_TERMS_MAX)]


class ChunkSectionsDraft(BaseModel):
    """The sections one transcript chunk produced."""

    model_config = FORBID

    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)


class SummaryOverviewDraft(BaseModel):
    """The overview paragraph and glossary written once over all sections."""

    model_config = FORBID

    overview: str = Field(min_length=1, max_length=SUMMARY_OVERVIEW_MAX)
    glossary: Glossary = Field(default_factory=list)


class LectureSummaryDraft(BaseModel):
    """A whole lecture summary: overview, sections in lecture order and glossary."""

    model_config = FORBID

    overview: str = Field(min_length=1, max_length=SUMMARY_OVERVIEW_MAX)
    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)
    glossary: Glossary = Field(default_factory=list)


class CardSummarySection(BaseModel):
    """The part of a section the practice cards call reads: small enough to stay fast."""

    model_config = FORBID

    title: str = Field(min_length=1, max_length=SUMMARY_SECTION_TITLE_MAX)
    what: str = Field(min_length=1, max_length=SUMMARY_WHAT_MAX)
    segment_index: int = Field(ge=0)
