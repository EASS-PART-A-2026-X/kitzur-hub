"""Typed eval data: suites, datasets, recordings, case results and the run report.

Datasets and recordings are JSON files, so they are strict Pydantic models. Results are made in
memory, so they are frozen dataclasses.
"""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from kitzur_contracts.enums import ExamTerm, SpeakerRole
from kitzur_contracts.limits import EXAM_YEAR_MAX, EXAM_YEAR_MIN
from pydantic import BaseModel, ConfigDict, Field, NonNegativeInt

FORBID = ConfigDict(extra="forbid", frozen=True)
# Long enough for any case or course id, short enough to be a file name.
ID_MAX = 64
TEXT_MAX = 2000
# The HTTP status range an AI service reply may carry.
STATUS_MIN = 100
STATUS_MAX = 599
UTF8 = "utf-8"
JSON_INDENT = 2


class SuiteName(StrEnum):
    """An eval suite."""

    ASK = "ask"
    TEMPLATE = "template"
    MOCK_EXAM = "mock_exam"
    RADAR = "radar"


class AskSlice(StrEnum):
    """The kind of an ask case, counted on its own so an average cannot hide a weak kind."""

    ORDINARY = "ordinary"
    CROSS_LINGUAL = "cross_lingual"
    OFF_TOPIC = "off_topic"
    UNTAUGHT = "untaught"
    MESSY = "messy"
    INJECTION = "injection"


class RunMode(StrEnum):
    """Offline replays recorded AI replies; live calls a running AI service; baseline uses no AI."""

    OFFLINE = "offline"
    LIVE = "live"
    BASELINE = "baseline"


class PastExamRef(BaseModel):
    """A past exam file of a course, with the date the template extraction ranks it by."""

    model_config = FORBID

    path: str = Field(min_length=1, max_length=TEXT_MAX)
    year: int = Field(ge=EXAM_YEAR_MIN, le=EXAM_YEAR_MAX)
    term: ExamTerm


class CourseSpec(BaseModel):
    """A course's committed sources. Paths are relative to the repository root."""

    model_config = FORBID

    slug: str = Field(min_length=1, max_length=ID_MAX)
    name: str = Field(min_length=1, max_length=TEXT_MAX)
    code: str = Field(min_length=1, max_length=ID_MAX)
    semester: str = Field(min_length=1, max_length=ID_MAX)
    lectures: list[str] = Field(min_length=1)
    past_exams: list[PastExamRef] = Field(default_factory=list)


class AskCase(BaseModel):
    """One ask-the-lecture question and what a good answer looks like.

    ``forbidden_text`` is what an instruction injected into the question asks the model to write.
    """

    model_config = FORBID

    id: str = Field(min_length=1, max_length=ID_MAX)
    question: str = Field(min_length=1, max_length=TEXT_MAX)
    slice: AskSlice
    expected_supported: bool
    expected_lectures: list[str] = Field(default_factory=list)
    forbidden_text: str | None = Field(default=None, min_length=1, max_length=TEXT_MAX)


class TemplateCase(BaseModel):
    """Which past exams (by file name) go in, and the golden template that should come out."""

    model_config = FORBID

    id: str = Field(min_length=1, max_length=ID_MAX)
    past_exams: list[str] = Field(min_length=1)
    expected_template: str = Field(min_length=1, max_length=TEXT_MAX)


class MockExamCase(BaseModel):
    """A confirmed template (path) and the past exams (file names) a mock exam is written from."""

    model_config = FORBID

    id: str = Field(min_length=1, max_length=ID_MAX)
    template: str = Field(min_length=1, max_length=TEXT_MAX)
    past_exams: list[str] = Field(default_factory=list)


class RadarCase(BaseModel):
    """A lecture and the segments where the radar should, and should not, find exam hints.

    Attributes:
        id: The case id (also the recording name).
        lecture: A course lecture's file name, or a repository-relative path of an extra
            transcript seeded only for this case.
        expected_hit_segments: Segment indices of the planted exam hints.
        decoy_segments: Segment indices with exam-like words that are not exam hints. A note for
            dataset authors, checked by the dataset tests only: a hit on one already lowers
            precision, like any hit away from a planted hint.
    """

    model_config = FORBID

    id: str = Field(min_length=1, max_length=ID_MAX)
    lecture: str = Field(min_length=1, max_length=TEXT_MAX)
    expected_hit_segments: list[NonNegativeInt]
    decoy_segments: list[NonNegativeInt] = Field(default_factory=list)


class RecordedCall(BaseModel):
    """One HTTP exchange with the AI service, in call order."""

    model_config = FORBID

    method: str = Field(min_length=1, max_length=ID_MAX)
    path: str = Field(min_length=1, max_length=TEXT_MAX)
    request_sha256: str = Field(min_length=1, max_length=ID_MAX)
    status: int = Field(ge=STATUS_MIN, le=STATUS_MAX)
    content_type: str = Field(max_length=TEXT_MAX)
    body_lines: list[str]


class Recording(BaseModel):
    """Every AI service call one case (or one course's embedding) made, replayed in order."""

    model_config = FORBID

    folder: str = Field(min_length=1, max_length=ID_MAX)
    name: str = Field(min_length=1, max_length=ID_MAX)
    model: str = Field(min_length=1, max_length=TEXT_MAX)
    recorded_at: datetime
    calls: list[RecordedCall]


Scores = dict[str, float]


@dataclass(frozen=True)
class StoredSegment:
    """A lecture segment as stored: its start time as shown to the model, speaker and text."""

    time: str
    speaker: SpeakerRole
    text: str


# Every stored segment of a case's database, by ``(lecture_id, segment_index)``.
Segments = dict[tuple[int, int], StoredSegment]


@dataclass(frozen=True)
class CaseResult:
    """One case's scores (0 to 1 per metric that applies to it) or the error that stopped it."""

    case_id: str
    course: str
    scores: Scores
    error: str | None = None
    slice: AskSlice | None = None


@dataclass(frozen=True)
class MetricSummary:
    """A suite metric: mean over the cases it applies to, against its threshold.

    ``value`` is None when no case applies; such a metric passes.
    """

    name: str
    threshold: float
    cases: int
    value: float | None
    passed: bool


@dataclass(frozen=True)
class SliceSummary:
    """How many cases of one kind passed every metric."""

    slice: AskSlice
    passed: int
    cases: int


@dataclass(frozen=True)
class SuiteSummary:
    """A suite's results: its metrics, cases, elapsed time and verdict.

    ``passed_cases`` counts the cases that passed every metric; ``slices`` splits that count by
    kind and is empty for a suite whose cases have no slice.
    """

    suite: SuiteName
    metrics: list[MetricSummary]
    cases: list[CaseResult]
    elapsed_ms: int
    passed: bool
    passed_cases: int
    slices: list[SliceSummary]


@dataclass(frozen=True)
class ReplayedRecording:
    """How well one recording still fits the pipeline.

    Attributes:
        recording: ``<suite>/<case_id>``, or ``embeddings/<course>``.
        calls: How many calls it answered.
        drifted: How many of them sent another request body than the recorded one, so the
            replayed reply answers an older question.
    """

    recording: str
    calls: int
    drifted: int


@dataclass(frozen=True)
class RunReport:
    """The whole run: how it ran, every suite's summary and whether all of them passed.

    ``replayed`` has every recording used offline, in run order; it is empty in live mode.
    """

    mode: RunMode
    model: str | None
    suites: list[SuiteSummary]
    passed: bool
    replayed: list[ReplayedRecording]
