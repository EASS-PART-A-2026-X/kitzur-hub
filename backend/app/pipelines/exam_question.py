"""Write one mock exam question: generate, check, solve again, and retry with feedback (3.8a).

Developer note: every failed check becomes feedback for the next attempt, so the model learns
what went wrong instead of guessing again. Only an AI outage stops the job (it is retried as a
whole); any other failure costs this question one of its attempts.
"""

from dataclasses import dataclass

from kitzur_contracts.exam_stream import (
    ExamExcerpt,
    GenerateQuestionRequest,
    ParentQuestionContext,
    SolvePartsRequest,
)
from kitzur_contracts.limits import EXAM_WARNING_DETAIL_MAX, RETRY_FEEDBACK_MAX
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.questions import PartSpec, public_part
from kitzur_contracts.stimuli import Stimulus
from kitzur_contracts.templates import TemplateQuestion

from app import messages
from app.ai_client import AIClient
from app.events import QuestionDropped, QuestionRetried, QuestionVerified
from app.exam_solvers import verify_and_build_stimuli
from app.exam_stimuli import ExamSolverError
from app.grading import question_points
from app.pipelines.double_solve import double_solve_targets, drop_parts, mismatched_parts
from app.pipelines.exam_ai import generate_draft, solve_parts
from app.pipelines.exam_checks import (
    LIST_SEPARATOR,
    Phrases,
    QuestionRejected,
    check_no_copy,
    check_structure,
    ground_parts,
)
from app.pipelines.registry import Context

# Each question gets two retries with feedback before it is dropped (decisions log, 3.8a).
MAX_QUESTION_RETRIES = 2
MAX_QUESTION_ATTEMPTS = 1 + MAX_QUESTION_RETRIES


@dataclass(frozen=True)
class VerifiedExamQuestion:
    """A question that passed every check, ready to be saved.

    Attributes:
        template: The template question it was written for.
        prompt: The stem.
        topic: The topic, as the generator worded it.
        choose_k: How many parts count, or None when all do.
        stimuli: Its own stimuli (a shared parent's are not repeated).
        parts: Its parts, solver keys in place.
    """

    template: TemplateQuestion
    prompt: str
    topic: str
    choose_k: int | None
    stimuli: list[Stimulus]
    parts: list[PartSpec]

    @property
    def points(self) -> float:
        """The most the question can earn."""
        return question_points(self.parts, self.choose_k)


@dataclass(frozen=True)
class QuestionTask:
    """Everything fixed while one question is written.

    Attributes:
        index: Position in the plan, from 1.
        total: Number of questions in the plan.
        template: The template question.
        course_name: The course's display name.
        parent: The verified question this one shares stimuli with, if any.
        excerpts: Lecture excerpts retrieved for its topic.
        past_exam_excerpt: The newest past exam's opening, as a style example.
        past_exams: Each past exam's phrases, for the no-copy check.
    """

    index: int
    total: int
    template: TemplateQuestion
    course_name: str
    parent: VerifiedExamQuestion | None
    excerpts: list[ExamExcerpt]
    past_exam_excerpt: str | None
    past_exams: list[Phrases]


def _request(task: QuestionTask, feedback: str | None) -> GenerateQuestionRequest:
    """Build the generation request: the template question, its parent and its context."""
    parent = task.parent
    return GenerateQuestionRequest(
        course_name=task.course_name,
        template_question=task.template,
        parent_context=None
        if parent is None
        else ParentQuestionContext(
            template_question_id=parent.template.id, prompt=parent.prompt, stimuli=parent.stimuli
        ),
        excerpts=task.excerpts,
        past_exam_excerpt=task.past_exam_excerpt,
        retry_feedback=feedback,
    )


def _attempt(
    ctx: Context, ai: AIClient, task: QuestionTask, feedback: str | None, last: bool
) -> tuple[VerifiedExamQuestion, list[ExamWarning]]:
    """Generate one draft and run every check on it.

    Returns:
        The verified question, and a warning per part dropped on the last attempt.

    Raises:
        QuestionRejected: A check failed.
    """
    template, parent = task.template, task.parent
    parent_stimuli = [] if parent is None else parent.stimuli
    parent_ids = {stimulus.id for stimulus in parent_stimuli}
    draft = generate_draft(ctx, ai, _request(task, feedback))
    check_structure(template, draft, parent_ids)
    grounded, citations = ground_parts(draft.parts, task.excerpts)
    check_no_copy(draft, task.past_exams)
    try:
        verified = verify_and_build_stimuli(
            template, draft.model_copy(update={"parts": grounded}), parent_ids or None
        )
    except ExamSolverError as error:
        raise QuestionRejected(error.reason) from error
    parts, choose_k = verified.parts, draft.choose_k
    dropped: list[str] = []
    targets = double_solve_targets(template)
    if targets:
        body = SolvePartsRequest(
            course_name=task.course_name,
            prompt=draft.prompt,
            stimuli=[*parent_stimuli, *verified.stimuli],
            parts=[public_part(part) for part in parts],
            target_part_ids=targets,
        )
        dropped = mismatched_parts(parts, targets, solve_parts(ctx, ai, body))
    if dropped:
        if not last:
            ids = LIST_SEPARATOR.join(dropped)
            raise QuestionRejected(messages.QUESTION_DOUBLE_SOLVE_MISMATCH.format(ids=ids))
        kept = drop_parts(parts, choose_k, set(dropped))
        if kept is None:
            raise QuestionRejected(messages.QUESTION_NO_PARTS_LEFT)
        parts, choose_k = kept
    ctx.event(
        QuestionVerified(
            index=task.index,
            total=task.total,
            question_id=template.id,
            solver_parts=verified.solver_parts_verified,
            double_solved_parts=len(targets) - len(dropped),
            citations=citations,
        )
    )
    question = VerifiedExamQuestion(
        template=template,
        prompt=draft.prompt,
        topic=draft.topic,
        choose_k=choose_k,
        stimuli=verified.stimuli,
        parts=parts,
    )
    warnings = [
        ExamWarning(
            code=ExamWarningCode.PART_DROPPED_DOUBLE_SOLVE,
            question_id=template.id,
            part_id=part_id,
            detail=messages.PART_DROPPED_DETAIL.format(part_id=part_id),
        )
        for part_id in dropped
    ]
    return question, warnings


def write_question(
    ctx: Context, ai: AIClient, task: QuestionTask, warnings: list[ExamWarning]
) -> VerifiedExamQuestion | None:
    """Write one question in up to ``MAX_QUESTION_ATTEMPTS`` attempts.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        task: The question to write and its context.
        warnings: The exam's warnings; dropped parts or the dropped question are added.

    Returns:
        The verified question, or None when every attempt failed.

    Raises:
        AIServiceUnavailable: The AI service is down (the job is retried).
    """
    template, reason = task.template, ""
    feedback: str | None = None
    for attempt in range(1, MAX_QUESTION_ATTEMPTS + 1):
        last = attempt == MAX_QUESTION_ATTEMPTS
        try:
            question, dropped = _attempt(ctx, ai, task, feedback, last)
        except QuestionRejected as rejected:
            reason = rejected.reason
            feedback = reason[:RETRY_FEEDBACK_MAX]
            if not last:
                ctx.event(
                    QuestionRetried(
                        index=task.index,
                        total=task.total,
                        question_id=template.id,
                        retry=attempt,
                        reason=reason,
                    )
                )
            continue
        warnings.extend(dropped)
        return question
    detail = messages.QUESTION_DROPPED_DETAIL.format(attempts=MAX_QUESTION_ATTEMPTS, reason=reason)
    warnings.append(
        ExamWarning(
            code=ExamWarningCode.QUESTION_DROPPED_VERIFICATION,
            question_id=template.id,
            detail=detail[:EXAM_WARNING_DETAIL_MAX],
        )
    )
    ctx.event(
        QuestionDropped(index=task.index, total=task.total, question_id=template.id, reason=reason)
    )
    return None
