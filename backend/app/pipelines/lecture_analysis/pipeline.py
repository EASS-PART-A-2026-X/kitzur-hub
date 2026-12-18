"""The analyze-lecture pipeline: radar, summary, cards and tasks at once, then one atomic save."""

from concurrent.futures import FIRST_EXCEPTION, Future, ThreadPoolExecutor, wait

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
from app.pipelines.lecture_analysis.summary import (
    Chunk,
    plan_chunks,
    summarize_sections,
    write_overview,
)
from app.pipelines.lecture_analysis.tasks import extract_tasks
from app.pipelines.parallel import with_client
from app.pipelines.registry import CallStopped, Context, JobError, PipelineResult

# Radar and tasks run beside the summary; then cards and the overview, while tasks may still run.
SIDE_CALLS = 3
# Marks are drawn as ticks; three decimals is finer than any loader can show.
MARK_DIGITS = 3


def mark(lecture: LectureSnapshot, index: int) -> float:
    """Return where segment ``index`` starts, from 0 (lecture start) to 1 (lecture end).

    Args:
        lecture: The lecture snapshot.
        index: A segment of it.

    Returns:
        The segment's start as a share of the lecture's length; 0 for a lecture of no length.
    """
    length = lecture.segments[-1].end_sec
    if length <= 0:
        return 0.0
    return round(min(lecture.segments[index].start_sec / length, 1.0), MARK_DIGITS)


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
    candidate_marks = [mark(lecture, window.matched_indices[0]) for window in candidates]
    count = len(lecture.segments)
    ctx.event(
        RadarScanned(segments=count, candidates=len(candidates), candidate_marks=candidate_marks)
    )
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
    hit_marks = [mark(lecture, hit.segment_index) for hit in hits]
    ctx.event(RadarClassified(candidates=len(candidates), hits=len(hits), hit_marks=hit_marks))
    return hits


def _stop_on_failure(ctx: Context, *futures: Future) -> None:
    """Set ``ctx.stop`` as soon as any of the side calls fails."""

    def done(future: Future) -> None:
        """Flag a failed side call."""
        if not future.cancelled() and future.exception() is not None:
            ctx.stop.set()

    for future in futures:
        future.add_done_callback(done)


def _raise_root_failure(*futures: Future) -> None:
    """Raise the error of a failed side call, preferring the root cause over a stopped call."""
    errors = [
        error
        for future in futures
        if future.done() and not future.cancelled() and (error := future.exception()) is not None
    ]
    root = next((error for error in errors if not isinstance(error, CallStopped)), None)
    if root is not None:
        raise root
    if errors:
        raise errors[0]


def _gather(ctx: Context, lecture: LectureSnapshot, side: ThreadPoolExecutor) -> LectureAnalysis:
    """Run every AI call of the analysis and collect the results.

    Developer note: every call that ends waits only on what it needs, and a failure anywhere
    sets ``ctx.stop``, which stops the other calls at their next event, so no call keeps paying
    or emitting events for a job that already failed.
    """
    chunks = plan_chunks(lecture)
    try:
        return _run_calls(ctx, lecture, chunks, side)
    except BaseException:
        ctx.stop.set()
        raise


def _run_calls(
    ctx: Context, lecture: LectureSnapshot, chunks: list[Chunk], side: ThreadPoolExecutor
) -> LectureAnalysis:
    """Start each AI call once what it needs is in, and raise the first real failure."""
    radar = side.submit(with_client(ctx, lambda ai: classify_radar(ctx, ai, lecture)))
    found = side.submit(with_client(ctx, lambda ai: extract_tasks(ctx, ai, lecture)))
    _stop_on_failure(ctx, radar, found)
    try:
        sections = summarize_sections(ctx, lecture, chunks)
    except CallStopped:
        _raise_root_failure(radar, found)
        raise
    wait((radar,))
    _raise_root_failure(radar, found)
    hits = radar.result()
    cards = side.submit(with_client(ctx, lambda ai: write_cards(ctx, ai, lecture, sections, hits)))
    overview = side.submit(with_client(ctx, lambda ai: write_overview(ctx, ai, lecture, sections)))
    _stop_on_failure(ctx, cards, overview)
    last = (found, cards, overview)
    wait(last, return_when=FIRST_EXCEPTION)
    _raise_root_failure(*last)
    return LectureAnalysis(
        sections=sections,
        overview=overview.result(),
        hits=hits,
        cards=cards.result(),
        tasks=found.result(),
    )


def analyze_lecture(ctx: Context) -> PipelineResult:
    """Analyze one lecture: exam-hint radar, a Kitzur summary, practice cards and tasks.

    Developer note: the steps that do not need each other run at once, so the job takes about
    as long as its longest chain (summary chunks, then cards) rather than the sum of all calls:
    radar and tasks start beside the summary chunks; the overview and the cards start when the
    sections and the radar are in. A lecture too long to summarize fails before any call is paid
    for. Every row is written by ``on_commit``, inside the transaction that marks the job done,
    so a worker that lost its lease saves nothing and a re-run swaps the old analysis for the
    new one in one step.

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
    side = ThreadPoolExecutor(max_workers=SIDE_CALLS)
    try:
        analysis = _gather(ctx, lecture, side)
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
    finally:
        side.shutdown(wait=False, cancel_futures=True)
    save = save_analysis(ctx, lecture, analysis)
    return PipelineResult(result=None, final=None, on_commit=save)
