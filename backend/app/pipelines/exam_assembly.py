"""Order a template's questions, decide whether enough survived, and save the mock exam."""

import math
from dataclasses import dataclass

from kitzur_contracts.limits import EXAM_WARNING_DETAIL_MAX
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.questions import POINTS_TOLERANCE
from kitzur_contracts.templates import ExamTemplateSpec, TemplateQuestion, template_question_points
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import Session, select

from app import messages
from app.events import FailureReason, MockExamSaved
from app.job_payloads import GenerateMockExamResult
from app.models.common import saved_id
from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.exam_question import VerifiedExamQuestion
from app.pipelines.registry import Context, JobError
from app.queue.transitions import FinalFromSaved, OnCommit

# At least half the template's questions must survive for an exam worth taking.
SURVIVAL_RATIO = 0.5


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


def plan_order(questions: list[TemplateQuestion]) -> list[TemplateQuestion]:
    """Order questions so each comes after the question it shares stimuli with.

    Developer note: a stable topological sort. The template already puts a parent first, so
    this keeps the template's order; it only matters if that rule is ever relaxed.

    Args:
        questions: Template questions, in template order.

    Returns:
        The same questions, parents before their dependents, otherwise in template order.
    """
    ordered: list[TemplateQuestion] = []
    placed: set[str] = set()
    pending = list(questions)
    while pending:
        ready = [q for q in pending if q.shares_stimulus_with in (None, *placed)]
        # A parent that never comes (unknown id or a cycle) cannot block the rest forever.
        batch = ready[:1] or pending[:1]
        ordered.extend(batch)
        placed.update(q.id for q in batch)
        pending = [q for q in pending if q.id not in placed]
    return ordered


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


def save_exam(
    ctx: Context, course_id: int, template_id: int, title: str | None, draft: ExamDraft
) -> tuple[FinalFromSaved, OnCommit]:
    """Build the writer that saves the exam and the final event that names it.

    Args:
        ctx: Pipeline execution context (supplies the clock).
        course_id: The job's course.
        template_id: The template the exam follows.
        title: A custom title, or None for the next numbered default.
        draft: The exam to save.

    Returns:
        A builder of the ``mock_exam_saved`` event, and the ``on_commit`` writer.
    """

    def save(session: Session) -> GenerateMockExamResult:
        """Insert the exam and its questions inside the completing commit."""
        count = session.exec(select(func.count()).where(MockExam.course_id == course_id)).one()
        spec = draft.spec
        exam = MockExam(
            course_id=course_id,
            template_id=template_id,
            title=title or messages.MOCK_EXAM_TITLE.format(number=count + 1),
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
        return GenerateMockExamResult(mock_exam_id=exam_id)

    def final(result: BaseModel | None) -> MockExamSaved:
        """Name the saved exam in the final event."""
        return MockExamSaved(
            mock_exam_id=GenerateMockExamResult.model_validate(result).mock_exam_id,
            questions_saved=len(draft.questions),
            questions_total=len(draft.spec.questions),
            warnings=len(draft.warnings),
        )

    return final, save
