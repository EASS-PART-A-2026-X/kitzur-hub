"""Every name, port, path, limit and timeout the drills use, defined once."""

from enum import StrEnum

PROJECT = "kitzur-drills"
"""Compose project of the drill stack: its own containers and volume, never the real data."""

BACKEND_PORT = 18000
FRONTEND_PORT = 18501
BACKEND = f"http://localhost:{BACKEND_PORT}"
FRONTEND = f"http://localhost:{FRONTEND_PORT}"


class Service(StrEnum):
    """Compose service names (mirrors ``compose.yaml``)."""

    BACKEND = "backend"
    AI = "ai-service"
    FRONTEND = "frontend"


class JobState(StrEnum):
    """Job statuses the drills wait for (mirrors the backend's ``JobStatus``; drift-tested)."""

    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class ApiPath(StrEnum):
    """Backend paths; ``{id}`` is filled per call."""

    HEALTH = "/health"
    HEALTH_AI = "/health/ai"
    HEALTH_JOBS = "/health/jobs"
    COURSES = "/courses"
    GENERAL_ANSWER = "/jobs/general-answer"
    ANALYZE = "/lectures/{id}/analyze"
    JOB = "/jobs/{id}"
    JOB_EVENTS = "/jobs/{id}/events"
    API_HEALTH = "/api/health"
    HOME = "/"


SLOW_STREAM_DELAY_MS = 300
"""Per-chunk delay of the offline model: a lecture analysis then runs for tens of seconds."""

SESSION_ENV = {
    "AI_MODEL": "test",
    "OFFLINE_STREAM_DELAY_MS": str(SLOW_STREAM_DELAY_MS),
    "BACKEND_PORT": str(BACKEND_PORT),
    "FRONTEND_PORT": str(FRONTEND_PORT),
}
"""The drill stack's settings: the offline model (no paid calls), slow enough to watch jobs run."""

QUEUE_ENV = {"JOB_QUEUE_MAX": "2", "JOB_WORKERS": "1"}
"""A tiny queue and one worker, so a few requests fill it."""

CRASH_LECTURE_ID = 1
SLOW_LECTURE_ID = 2
"""Seeded lectures: analysis is the offline model's slow, chunked job."""

QUESTION = {"question": "מה זה REST?"}

AI_DOWN_MAX_SECONDS = 5.0
"""The course's bar for an AI outage: a 503 within a few seconds, not 30 or more."""

HEALTH_FAST_SECONDS = 1.0
"""A health check slower than this while the AI is slow means the API is blocked."""

RECOVER_TIMEOUT_SECONDS = 90.0
"""How long a restarted or restored service may take to answer again."""

JOB_TIMEOUT_SECONDS = 300.0
"""How long a slow lecture analysis may take to finish."""

POLL_SECONDS = 0.5
"""Pause between two checks while waiting."""

EVENT_WINDOW_SECONDS = 2.0
"""How long one look at a job's event stream lasts."""

QUEUE_FILL_LIMIT = 10
"""Requests sent at most while trying to fill the queue."""

BACKUP_SCRIPT = "scripts/backup_db.sh"
