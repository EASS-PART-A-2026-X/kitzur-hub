"""The analyze-lecture pipeline: radar, summary, practice cards, then one atomic save."""

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_analysis import RadarHitDraft
from kitzur_contracts.lecture_stream import RadarClassifyRequest, RadarClassifyResult

from app import messages
from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.events import FailureReason, RadarClassified, RadarScanned
from app.job_payloads import AnalyzeLectureInput
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.lecture_analysis.cards import write_cards
from app.pipelines.lecture_analysis.grounding import grounded_hits
from app.pipelines.lecture_analysis.radar import scan_radar_candidates
from app.pipelines.lecture_analysis.save import LectureAnalysis, save_analysis
from app.pipelines.lecture_analysis.sources import LectureSnapshot, load_lecture
from app.pipelines.lecture_analysis.summary import summarize
from app.pipelines.lecture_analysis.tasks import extract_tasks
from app.pipelines.registry import Context, JobError, PipelineResult


def classify_radar(ctx: Context, ai: AIClient, lecture: LectureSnapshot) -> list[RadarHitDraft]:
    """Pre-filter exam-hint candidates by regex, then let the AI confirm the real ones.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.

    Returns:
        The grounded radar hits; empty without an AI call when no segment has a cue.

    Raises:
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    candidates = scan_radar_candidates(lecture.segments)
    ctx.event(RadarScanned(segments=len(lecture.segments), candidates=len(candidates)))
    if not candidates:
        ctx.event(RadarClassified(candidates=0, hits=0))
        return []
    body = RadarClassifyRequest(
        course_name=lecture.course_name, lecture_title=lecture.title, candidates=candidates
    )
    stream = ai.stream_radar(body)
    draft = relay_ai_stream(ctx, stream, AnswerMode.LECTURE_RADAR, RadarClassifyResult).radar
    sent = {item.segment_index for window in candidates for item in window.segments}
    hits = grounded_hits(lecture.segments, draft.hits, sent)
    ctx.event(RadarClassified(candidates=len(candidates), hits=len(hits)))
    return hits


def analyze_lecture(ctx: Context) -> PipelineResult:
    """Analyze one lecture: exam-hint radar, a grounded summary and practice cards.

    Developer note: every row is written by ``on_commit``, inside the transaction that marks
    the job done, so a worker that lost its lease saves nothing and a re-run swaps the old
    analysis for the new one in one step.

    Args:
        ctx: Pipeline execution context; the lecture is named by the job input.

    Returns:
        The writer that saves the analysis and reports its counts.

    Raises:
        JobError: The lecture is gone or empty, an AI output is ungrounded (not retryable), or
            the AI service is down (retryable).
    """
    job = AnalyzeLectureInput.model_validate(ctx.lease.input)
    lecture = load_lecture(ctx, job.lecture_id)
    ai = ctx.make_ai()
    try:
        hits = classify_radar(ctx, ai, lecture)
        summary = summarize(ctx, ai, lecture)
        cards = write_cards(ctx, ai, lecture, summary, hits)
        tasks = extract_tasks(ctx, ai, lecture)
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
    finally:
        ai.close()
    analysis = LectureAnalysis(summary=summary, hits=hits, cards=cards, tasks=tasks)
    save = save_analysis(ctx, lecture, analysis)
    return PipelineResult(result=None, final=None, on_commit=save)
