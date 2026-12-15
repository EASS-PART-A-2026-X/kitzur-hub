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


class ExamTerm(StrEnum):
    """When a past exam was held: semester and sitting (moed)."""

    SEM_A_MOED_A = "sem_a_moed_a"
    SEM_A_MOED_B = "sem_a_moed_b"
    SEM_A_MOED_C = "sem_a_moed_c"
    SEM_B_MOED_A = "sem_b_moed_a"
    SEM_B_MOED_B = "sem_b_moed_b"
    SEM_B_MOED_C = "sem_b_moed_c"
    SUMMER_MOED_A = "summer_moed_a"
    SUMMER_MOED_B = "summer_moed_b"
