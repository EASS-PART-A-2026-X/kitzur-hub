"""The keyless offline models of the mock exam agents: finished drafts and agreeing solutions.

A demo template question gets its hand-written variant, any other one the generic draft. The
streams set the typed request of each run in a context variable that the models read here.
"""

from contextvars import ContextVar

from kitzur_contracts.exam_stream import (
    ExamExcerpt,
    GenerateQuestionRequest,
    ParentQuestionContext,
    SolvePartsRequest,
)
from kitzur_contracts.limits import MAX_STIMULI
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvedPartAnswer, SolvePartsDraft
from kitzur_contracts.questions import AnswerType, PartGrounding, PartSpec
from kitzur_contracts.quotes import clip_quote
from pydantic_ai.messages import ModelMessage

from app import messages
from app.exam_shapes import public_leaves, question_shape
from app.offline_exam_data import CORRECT_OPTION, DEMO_QUESTIONS, OFFLINE_EXAMS
from app.offline_generic_draft import generic_draft

GENERATE_REQUEST: ContextVar[GenerateQuestionRequest | None] = ContextVar(
    "generate_request", default=None
)
SOLVE_REQUEST: ContextVar[SolvePartsRequest | None] = ContextVar("solve_request", default=None)


def _grounded(part: PartSpec, grounding: PartGrounding) -> PartSpec:
    """Attach the grounding to a part's leaves."""
    if part.sub_parts:
        return part.model_copy(
            update={"sub_parts": [_grounded(s, grounding) for s in part.sub_parts]}
        )
    return part.model_copy(update={"grounding": grounding})


def _with_parent(part: PartSpec, parent: ParentQuestionContext) -> PartSpec:
    """Make a part show the shared parent question's stimuli too."""
    refs = list(dict.fromkeys([*part.stimulus_refs, *(s.id for s in parent.stimuli)]))
    return part.model_copy(update={"stimulus_refs": refs[:MAX_STIMULI]})


def finish_draft(
    draft: GeneratedQuestionDraft, request: GenerateQuestionRequest
) -> GeneratedQuestionDraft:
    """Ground a draft in the first excerpt and point it at a shared parent's stimuli.

    Args:
        draft: The demo or generic draft.
        request: The generation request.

    Returns:
        The draft, validated again.
    """
    parts = list(draft.parts)
    parent = request.parent_context
    if parent is not None and parent.stimuli:
        parts[0] = _with_parent(parts[0], parent)
    first: ExamExcerpt | None = request.excerpts[0] if request.excerpts else None
    quote = clip_quote(" ".join(first.text.split())) if first is not None else ""
    if first is not None and quote:
        grounding = PartGrounding(
            lecture_id=first.lecture_id,
            segment_index=first.segment_index,
            timestamp=first.timestamp,
            quote=quote,
        )
        parts = [_grounded(part, grounding) for part in parts]
    return GeneratedQuestionDraft.model_validate(
        draft.model_copy(update={"parts": parts}).model_dump()
    )


def offline_draft(request: GenerateQuestionRequest) -> GeneratedQuestionDraft:
    """Return the offline draft for a request: the demo variant when the template matches.

    Args:
        request: The generation request.

    Returns:
        The finished draft.
    """
    question = request.template_question
    demo = DEMO_QUESTIONS.get(question.id)
    if demo is not None and question_shape(demo) == question_shape(question):
        return finish_draft(OFFLINE_EXAMS.drafts[question.id], request)
    return finish_draft(generic_draft(question), request)


def offline_solution(request: SolvePartsRequest) -> SolvePartsDraft:
    """Answer the target parts the way the generic draft keys them.

    Args:
        request: The solve request.

    Returns:
        The first option for a choice part, the generic key of its format for a final part.
    """
    leaves = public_leaves(request.parts)
    answers = []
    for part_id in request.target_part_ids:
        leaf = leaves[part_id]
        if leaf.answer_type == AnswerType.CHOICE:
            answers.append(
                SolvedPartAnswer(
                    part_id=part_id, answer_type=AnswerType.CHOICE, chosen_index=CORRECT_OPTION
                )
            )
        elif leaf.answer_type == AnswerType.FINAL and leaf.final_format is not None:
            key = OFFLINE_EXAMS.final_keys[leaf.final_format]
            answers.append(
                SolvedPartAnswer(part_id=part_id, answer_type=AnswerType.FINAL, final_key=key)
            )
    return SolvePartsDraft(answers=answers)


def offline_generate_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline draft for the running request as output tool arguments.

    Args:
        _messages: The messages sent to the model so far (the draft comes from the request).

    Returns:
        The draft as a JSON object string.

    Raises:
        RuntimeError: No generation request is running in this context.
    """
    request = GENERATE_REQUEST.get()
    if request is None:
        raise RuntimeError(messages.NO_REQUEST)
    return offline_draft(request).model_dump_json()


def offline_solve_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline solution for the running request as output tool arguments.

    Args:
        _messages: The messages sent to the model so far (the answers come from the request).

    Returns:
        The answers as a JSON object string.

    Raises:
        RuntimeError: No solve request is running in this context.
    """
    request = SOLVE_REQUEST.get()
    if request is None:
        raise RuntimeError(messages.NO_REQUEST)
    return offline_solution(request).model_dump_json()
