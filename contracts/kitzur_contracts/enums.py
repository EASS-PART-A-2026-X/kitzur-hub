"""Enums whose values cross the backend to AI service boundary."""

from enum import StrEnum


class SpeakerRole(StrEnum):
    """Anonymized role of whoever spoke a transcript segment. Real names are never stored."""

    LECTURER = "lecturer"
    STUDENT = "student"
    UNKNOWN = "unknown"


class FailureCode(StrEnum):
    """Why an AI run failed after its stream started.

    ``validation`` means the model kept failing output validation, so retrying will not help;
    ``provider`` is a model or network fault a later attempt can survive.
    """

    PROVIDER = "provider"
    VALIDATION = "validation"


class AnswerMode(StrEnum):
    """Which AI endpoint a request went to.

    Lecture excerpts, general knowledge, template extraction, writing one mock exam question,
    or solving a mock exam question's parts independently.
    """

    LECTURE = "lecture"
    GENERAL = "general"
    TEMPLATE = "template"
    EXAM_QUESTION = "exam_question"
    EXAM_SOLVE = "exam_solve"
