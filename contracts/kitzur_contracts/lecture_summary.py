"""Kitzur-style lecture summary shapes shared by the backend, the AI service and evals (3.10d).

A section explains one topic the way the original Kitzur extension does: what it is, why it
matters, how it works, a worked example and a step flow. It is tied to the transcript by the
segment where the topic starts, not by a verbatim quote.
"""

from typing import Annotated, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.limits import (
    CHUNK_ADMIN_MAX,
    CHUNK_CLASS_QA_MAX,
    CHUNK_NOTES_MAX,
    CLASS_QA_ANSWER_MAX,
    CLASS_QA_MAX,
    CLASS_QA_QUESTION_MAX,
    GLOSSARY_DEFINITION_MAX,
    GLOSSARY_TERM_MAX,
    GLOSSARY_TERMS_MAX,
    NOTE_GROUP_ITEMS_MAX,
    NOTE_GROUPS_MAX,
    NOTE_HEADING_MAX,
    NOTE_ITEM_MAX,
    SELF_CHECK_ANSWER_MAX,
    SELF_CHECK_MAX,
    SELF_CHECK_QUESTION_MAX,
    SUMMARY_ADMIN_ITEM_MAX,
    SUMMARY_ADMIN_MAX,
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
AdminItem = Annotated[str, Field(min_length=1, max_length=SUMMARY_ADMIN_ITEM_MAX)]
NoteItem = Annotated[str, Field(min_length=1, max_length=NOTE_ITEM_MAX)]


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


class ClassQuestion(BaseModel):
    """A real question a student asked in class and the lecturer's answer."""

    model_config = FORBID

    question: str = Field(min_length=1, max_length=CLASS_QA_QUESTION_MAX)
    answer: str = Field(min_length=1, max_length=CLASS_QA_ANSWER_MAX)


class LecturerNoteGroup(BaseModel):
    """Lecturer tips and warnings that are not topic content, under one short heading."""

    model_config = FORBID

    heading: str = Field(min_length=1, max_length=NOTE_HEADING_MAX)
    items: list[NoteItem] = Field(min_length=1, max_length=NOTE_GROUP_ITEMS_MAX)


class SelfCheckItem(BaseModel):
    """One click-to-reveal question that tests understanding of the summary."""

    model_config = FORBID

    question: str = Field(min_length=1, max_length=SELF_CHECK_QUESTION_MAX)
    answer: str = Field(min_length=1, max_length=SELF_CHECK_ANSWER_MAX)


class ChunkSectionsDraft(BaseModel):
    """The sections one transcript chunk produced."""

    model_config = FORBID

    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)
    admin: list[AdminItem] = Field(default_factory=list, max_length=CHUNK_ADMIN_MAX)
    class_qa: list[ClassQuestion] = Field(default_factory=list, max_length=CHUNK_CLASS_QA_MAX)
    lecturer_notes: list[NoteItem] = Field(default_factory=list, max_length=CHUNK_NOTES_MAX)


class SummaryOverviewDraft(BaseModel):
    """The overview paragraph and glossary written once over all sections."""

    model_config = FORBID

    overview: str = Field(min_length=1, max_length=SUMMARY_OVERVIEW_MAX)
    glossary: Glossary = Field(default_factory=list)
    admin: list[AdminItem] = Field(default_factory=list, max_length=SUMMARY_ADMIN_MAX)
    lecturer_notes: list[LecturerNoteGroup] = Field(
        default_factory=list, max_length=NOTE_GROUPS_MAX
    )
    self_check: list[SelfCheckItem] = Field(default_factory=list, max_length=SELF_CHECK_MAX)


class LectureSummaryDraft(BaseModel):
    """A whole lecture summary: overview, sections in lecture order and glossary."""

    model_config = FORBID

    overview: str = Field(min_length=1, max_length=SUMMARY_OVERVIEW_MAX)
    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)
    glossary: Glossary = Field(default_factory=list)
    admin: list[AdminItem] = Field(default_factory=list, max_length=SUMMARY_ADMIN_MAX)
    class_qa: list[ClassQuestion] = Field(default_factory=list, max_length=CLASS_QA_MAX)
    lecturer_notes: list[LecturerNoteGroup] = Field(
        default_factory=list, max_length=NOTE_GROUPS_MAX
    )
    self_check: list[SelfCheckItem] = Field(default_factory=list, max_length=SELF_CHECK_MAX)


class CardSummarySection(BaseModel):
    """The part of a section the practice cards call reads: small enough to stay fast."""

    model_config = FORBID

    title: str = Field(min_length=1, max_length=SUMMARY_SECTION_TITLE_MAX)
    what: str = Field(min_length=1, max_length=SUMMARY_WHAT_MAX)
    segment_index: int = Field(ge=0)
