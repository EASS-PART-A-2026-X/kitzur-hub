"""Decide whether enough of a template's questions survived, and save the mock exam."""

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass

from kitzur_contracts.limits import EXAM_WARNING_DETAIL_MAX
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.questions import POINTS_TOLERANCE
from kitzur_contracts.templates import ExamTemplateSpec, template_question_points
from sqlmodel import Session, select

from app import messages
from app.events import FailureReason, MockExamSaved
from app.job_payloads import GenerateMockExamResult
from app.models.common import saved_id
from app.models.exam_template import ExamTemplate
from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.mock_exam.question import VerifiedExamQuestion
from app.pipelines.registry import Context, JobError
from app.queue.transitions import OnCommit, SavedCompletion

# At least half the template's questions must survive for an exam worth taking.
SURVIVAL_RATIO = 0.5
# The default title of a course's n-th mock exam, stored as display text because the student
# may rename it; the frontend shows the stored title as is.
DEFAULT_TITLE = "מבחן לדוגמה #{number}"
DEFAULT_TITLE_PATTERN = re.compile(re.escape(DEFAULT_TITLE.format(number="")) + r"([0-9]+)")


@dataclass(frozen=True)
class ExamDraft:
    """A mock exam ready to save.

    Attributes:
        spec: The template it follows.
        questions: The surviving questions, in template order.
        total_points: The most the questions can earn.
        cap_points: The template's cap, lowered to ``total_points`` when questions were lost.
        warnings: Every change from the template.
    """

    spec: ExamTemplateSpec
    questions: list[VerifiedExamQuestion]
    total_points: float
    cap_points: float
    warnings: list[ExamWarning]


def required_questions(spec: ExamTemplateSpec) -> int:
    """Return how many questions must survive: half the template's, rounded up, at least 1.

    Args:
        spec: The template.

    Returns:
        The minimum number of verified questions.
    """
    return max(1, math.ceil(len(spec.questions) * SURVIVAL_RATIO))


def assemble(
    spec: ExamTemplateSpec, verified: dict[str, VerifiedExamQuestion], warnings: list[ExamWarning]
) -> ExamDraft:
    """Put the surviving questions in template order and recompute the points and cap.

    Args:
        spec: The template.
        verified: The surviving questions, by template question id.
        warnings: Changes recorded so far; a lowered cap is added.

    Returns:
        The exam to save.

    Raises:
        JobError: Fewer than ``required_questions`` survived (not retryable, nothing saved).
    """
    required = required_questions(spec)
    if len(verified) < required:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT,
            messages.MOCK_EXAM_TOO_FEW_QUESTIONS.format(
                saved=len(verified), total=len(spec.questions), required=required
            ),
            retryable=False,
        )
    questions = [verified[q.id] for q in spec.questions if q.id in verified]
    total = sum(question.points for question in questions)
    cap = min(spec.cap_points, total)
    if cap < spec.cap_points - POINTS_TOLERANCE:
        changed = [
            q.id
            for q in spec.questions
            if q.id not in verified
            or not math.isclose(
                verified[q.id].points, template_question_points(q), abs_tol=POINTS_TOLERANCE
            )
        ]
        detail = messages.CAP_ADJUSTED_DETAIL.format(old=spec.cap_points, new=cap)
        warnings.append(
            ExamWarning(
                code=ExamWarningCode.CAP_ADJUSTED,
                question_id=(changed or [spec.questions[0].id])[0],
                detail=detail[:EXAM_WARNING_DETAIL_MAX],
            )
        )
    return ExamDraft(
        spec=spec, questions=questions, total_points=total, cap_points=cap, warnings=warnings
    )


def next_default_title(titles: Sequence[str]) -> str:
    """Number a course's new exam after its existing ones, never repeating a default title.

    Developer note: counting the exams is not enough. After #1 of two is deleted, the count
    would name the next exam #2 again.

    Args:
        titles: The titles of the course's exams.

    Returns:
        The next default title.
    """
    matches = (DEFAULT_TITLE_PATTERN.fullmatch(title) for title in titles)
    highest = max((int(match[1]) for match in matches if match), default=0)
    number = max(highest, len(titles)) + 1
    return DEFAULT_TITLE.format(number=number)


def save_exam(
    ctx: Context, course_id: int, template_id: int, title: str | None, draft: ExamDraft
) -> OnCommit:
    """Build the writer that saves the exam and returns the result and final event naming it.

    Developer note: the template may be deleted while the exam is generated; the exam is then
    saved without it (as the ``SET NULL`` foreign key would leave it) instead of failing.

    Args:
        ctx: Pipeline execution context (supplies the clock).
        course_id: The job's course.
        template_id: The template the exam follows.
        title: A custom title, or None for the next numbered default.
        draft: The exam to save.

    Returns:
        The ``on_commit`` writer.
    """

    def save(session: Session) -> SavedCompletion:
        """Insert the exam and its questions inside the completing commit."""
        titles = session.exec(select(MockExam.title).where(MockExam.course_id == course_id)).all()
        spec = draft.spec
        exam = MockExam(
            course_id=course_id,
            template_id=template_id if session.get(ExamTemplate, template_id) else None,
            title=title or next_default_title(titles),
            duration_minutes=spec.duration_minutes,
            total_points=draft.total_points,
            cap_points=draft.cap_points,
            rules=spec.rules,
            warnings=draft.warnings,
            created_at=ctx.clock(),
        )
        session.add(exam)
        session.flush()
        exam_id = saved_id(exam.id, "mock exam")
        saved: dict[str, int] = {}
        for position, question in enumerate(draft.questions, start=1):
            parent = question.template.shares_stimulus_with
            row = MockExamQuestion(
                mock_exam_id=exam_id,
                position=position,
                template_question_id=question.template.id,
                prompt=question.prompt,
                topic=question.topic,
                choose_k=question.choose_k,
                shared_stimulus_from_id=None if parent is None else saved[parent],
                points=question.points,
                stimuli=question.stimuli,
                parts=question.parts,
            )
            session.add(row)
            session.flush()
            saved[question.template.id] = saved_id(row.id, "mock exam question")
        final = MockExamSaved(
            mock_exam_id=exam_id,
            questions_saved=len(draft.questions),
            questions_total=len(draft.spec.questions),
            warnings=len(draft.warnings),
        )
        return SavedCompletion(result=GenerateMockExamResult(mock_exam_id=exam_id), final=final)

    return save
