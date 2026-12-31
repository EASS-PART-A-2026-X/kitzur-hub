"""Every text the evals print or raise, in one place."""

RECORDING_MISSING = "No recording for {key} at {path}: record it with --mode live --record"
REPLAY_MISMATCH = (
    "Recording {key} call {index}: expected {expected}, the pipeline sent {actual}."
    " The backend changed; record again with --mode live --record"
)
REPLAY_EXHAUSTED = (
    "Recording {key} has {count} calls; the pipeline made another ({actual})."
    " Record again with --mode live --record"
)
REPLAY_UNUSED = (
    "Recording {key} has {unused} unused calls; the pipeline stopped early."
    " Record again with --mode live --record"
)
RECORDING_NOT_SAVED = (
    "Recording {key} was not saved: the AI service call failed ({error!r}),"
    " so the committed recording is kept"
)
RECORD_NEEDS_LIVE = "--record needs --mode live"
BASELINE_ONLY_ASK = "--mode baseline runs only the ask suite"
BASELINE_GENERAL_ANSWER = "הנושא לא נמצא בהרצאות, ואין כאן מודל שיענה מידע כללי."
AI_NOT_READY = "The AI service at {url} did not answer its health check: {error}"
AI_OFFLINE = (
    "The AI service at {url} runs its offline demo model, so a live run would score demo replies."
    " Start it with OPENROUTER_API_KEY and a real AI_MODEL"
)
UNKNOWN_COURSE = "Unknown course {slug}; known: {known}"
UNKNOWN_PAST_EXAM = "Case {case_id} names past exam {name}, which course {slug} does not list"
JOB_FAILED = "{reason}: {error}"
NO_TEMPLATE_SAVED = "The pipeline finished without saving a template"
NO_EXAM_SAVED = "The pipeline finished without saving a mock exam"
NO_ASK_RESULT = "The pipeline finished without an answer"
NO_JOB_CLAIMED = "The queued eval job could not be claimed"
