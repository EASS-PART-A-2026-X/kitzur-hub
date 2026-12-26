"""Write one mock exam question: generate, check, solve again, and retry with feedback (3.8a).

Developer note: every failed check becomes feedback for the next attempt, so the model learns
what went wrong instead of guessing again. Only an AI outage stops the job (it is retried as a
whole); any other failure costs this question one of its attempts.
"""

from dataclasses import dataclass, replace

from kitzur_contracts.exam_stream import (
    ExamExcerpt,
    GenerateQuestionRequest,
    ParentQuestionContext,
    SolvePartsRequest,
)
from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.limits import EXAM_WARNING_DETAIL_MAX, RETRY_FEEDBACK_MAX, SOLVE_STIMULI_MAX
from kitzur_contracts.messages import LIST_SEPARATOR, TOO_MANY_STIMULI
from kitzur_contracts.mock_exams import ExamWarning, ExamWarningCode
from kitzur_contracts.questions import PartSpec, public_part
from kitzur_contracts.stimuli import Stimulus
from kitzur_contracts.templates import TemplateQuestion

from app import messages
from app.ai_client import AIClient
from app.events import QuestionDropped, QuestionRetried, QuestionVerified
from app.grading import question_points
from app.mock_exams.solvers import verify_and_build_stimuli
from app.mock_exams.stimuli import ExamSolverError
from app.pipelines.ai_stream import AIStreamBadOutput
from app.pipelines.mock_exam.ai import generate_draft, solve_parts
from app.pipelines.mock_exam.checks import (
    Phrases,
    QuestionRejected,
    check_no_copy,
    check_structure,
    count_citations,
    ground_parts,
)
from app.pipelines.mock_exam.double_solve import double_solve_targets, drop_parts, mismatched_parts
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
        shared: The stimuli it shares from the questions it builds on.
        stimuli: Its own stimuli (shared ones are not repeated).
        parts: Its parts, solver keys in place.
    """

    template: TemplateQuestion
    prompt: str
    topic: str
    choose_k: int | None
    shared: list[Stimulus]
    stimuli: list[Stimulus]
    parts: list[PartSpec]

    @property
    def points(self) -> float:
        """The most the question can earn."""
        return question_points(self.parts, self.choose_k)

    @property
    def shown(self) -> list[Stimulus]:
        """Every stimulus the student sees with it, which a question sharing it sees too."""
        return [*self.shared, *self.stimuli]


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
        radar_hints: The course's radar topic weights, as emphasis for the generator.
    """

    index: int
    total: int
    template: TemplateQuestion
    course_name: str
    parent: VerifiedExamQuestion | None
    excerpts: list[ExamExcerpt]
    past_exam_excerpt: str | None
    past_exams: list[Phrases]
    radar_hints: list[RadarTopicHint]


def _request(task: QuestionTask, feedback: str | None) -> GenerateQuestionRequest:
    """Build the generation request: the template question, its parent and its context."""
    parent = task.parent
    return GenerateQuestionRequest(
        course_name=task.course_name,
        template_question=task.template,
        parent_context=None
        if parent is None
        else ParentQuestionContext(
            template_question_id=parent.template.id, prompt=parent.prompt, stimuli=parent.shown
        ),
        excerpts=task.excerpts,
        past_exam_excerpt=task.past_exam_excerpt,
        radar_hints=task.radar_hints,
        retry_feedback=feedback,
    )


def _double_solve(
    ctx: Context, ai: AIClient, task: QuestionTask, question: VerifiedExamQuestion, last: bool
) -> tuple[VerifiedExamQuestion, list[str]]:
    """Solve the non-solver choice and final parts again and drop those that disagree.

    Developer note: a failed independent solve says nothing about the draft, so its error is
    never sent to the generator. Before the last attempt the question is retried with a reason
    about the parts; on the last attempt the unconfirmed parts are dropped like disagreeing ones.

    Returns:
        The question without the dropped parts, and the dropped part ids.

    Raises:
        QuestionRejected: A part disagreed or could not be solved before the last attempt, or
            no part remains after dropping.
    """
    targets = double_solve_targets(task.template)
    if not targets:
        return question, []
    body = SolvePartsRequest(
        course_name=task.course_name,
        parent_prompt=None if task.parent is None else task.parent.prompt,
        prompt=question.prompt,
        stimuli=question.shown,
        parts=[public_part(part) for part in question.parts],
        target_part_ids=targets,
    )
    try:
        dropped = mismatched_parts(question.parts, targets, solve_parts(ctx, ai, body))
    except AIStreamBadOutput as error:
        if not last:
            ids = LIST_SEPARATOR.join(targets)
            raise QuestionRejected(messages.QUESTION_DOUBLE_SOLVE_FAILED.format(ids=ids)) from error
        dropped = targets
    if not dropped:
        return question, []
    if not last:
        ids = LIST_SEPARATOR.join(dropped)
        raise QuestionRejected(messages.QUESTION_DOUBLE_SOLVE_MISMATCH.format(ids=ids))
    kept = drop_parts(question.parts, question.choose_k, set(dropped))
    if kept is None:
        raise QuestionRejected(messages.QUESTION_NO_PARTS_LEFT)
    parts, choose_k = kept
    return replace(question, parts=parts, choose_k=choose_k), dropped


def _attempt(
    ctx: Context, ai: AIClient, task: QuestionTask, feedback: str | None, last: bool
) -> tuple[VerifiedExamQuestion, list[ExamWarning]]:
    """Generate one draft and run every check on it.

    Developer note: dropping parts can drop every grounded one, so the citations are counted
    on what is kept and an ungrounded question is rejected like one that never cited.

    Returns:
        The verified question, and a warning per part dropped on the last attempt.

    Raises:
        QuestionRejected: A check failed.
    """
    template, parent = task.template, task.parent
    shared = [] if parent is None else parent.shown
    parent_ids = {stimulus.id for stimulus in shared}
    draft = generate_draft(ctx, ai, _request(task, feedback))
    check_structure(template, draft, parent_ids)
    grounded = ground_parts(draft.parts, task.excerpts)
    check_no_copy(draft, task.past_exams)
    try:
        verified = verify_and_build_stimuli(
            template, draft.model_copy(update={"parts": grounded}), parent_ids or None
        )
    except ExamSolverError as error:
        raise QuestionRejected(error.reason) from error
    checked = VerifiedExamQuestion(
        template=template,
        prompt=draft.prompt,
        topic=draft.topic,
        choose_k=draft.choose_k,
        shared=shared,
        stimuli=verified.stimuli,
        parts=verified.parts,
    )
    count = len(checked.shown)
    if count > SOLVE_STIMULI_MAX:
        raise QuestionRejected(TOO_MANY_STIMULI.format(limit=SOLVE_STIMULI_MAX, count=count))
    question, dropped = _double_solve(ctx, ai, task, checked, last)
    citations = count_citations(question.parts)
    if task.excerpts and not citations:
        raise QuestionRejected(messages.QUESTION_NOT_GROUNDED)
    ctx.event(
        QuestionVerified(
            index=task.index,
            total=task.total,
            question_id=template.id,
            solver_parts=verified.solver_parts_verified,
            double_solved_parts=len(double_solve_targets(template)) - len(dropped),
            citations=citations,
        )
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
