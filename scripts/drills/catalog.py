"""The six drills, in the order the runbook shows them."""

from enum import StrEnum

from drills import job_drills, service_drills
from drills.context import Drill


class DrillName(StrEnum):
    """Command-line names of the drills."""

    AI_DOWN = "ai-down"
    BACKEND_DOWN = "backend-down"
    BACKEND_CRASH = "backend-crash"
    QUEUE_FULL = "queue-full"
    SLOW_AI = "slow-ai"
    BACKUP_RESTORE = "backup-restore"


DRILLS: tuple[Drill, ...] = (
    Drill(
        DrillName.AI_DOWN,
        "AI requests get 503 within seconds, other pages keep working, the AI comes back",
        service_drills.ai_down,
        service_drills.start_ai,
    ),
    Drill(
        DrillName.BACKEND_DOWN,
        "nginx still serves the app, the API answers 502, the backend comes back",
        service_drills.backend_down,
        service_drills.start_backend,
    ),
    Drill(
        DrillName.BACKEND_CRASH,
        "Docker restarts the crashed backend, startup recovery requeues the job, it finishes",
        job_drills.backend_crash,
        job_drills.wait_idle,
    ),
    Drill(
        DrillName.QUEUE_FULL,
        "a full queue answers 429, /health/jobs shows it at the limit, then it drains",
        job_drills.queue_full,
        job_drills.restore_settings,
    ),
    Drill(
        DrillName.SLOW_AI,
        "with a slow AI a job keeps reporting progress, the API stays fast, the job finishes",
        job_drills.slow_ai,
        job_drills.wait_idle,
    ),
    Drill(
        DrillName.BACKUP_RESTORE,
        "after losing the volume, restoring the backup brings back data made before it",
        service_drills.backup_restore,
        service_drills.ensure_up,
    ),
)
