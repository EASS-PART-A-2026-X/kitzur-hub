"""Process health reported by GET /health."""

from datetime import datetime
from enum import StrEnum

from sqlmodel import SQLModel


class HealthStatus(StrEnum):
    """The only status a process that answers can report."""

    OK = "ok"


class AIServiceHealth(SQLModel):
    """Answer of GET /health/ai while the AI service is up; when it is down, that is a 503."""

    status: HealthStatus


class ServiceHealth(SQLModel):
    """Liveness plus the identity of this process boot.

    Developer note: the status page compares ``boot_id`` between polls, so a restart
    shorter than one poll interval is still seen as a restart.
    """

    status: HealthStatus
    boot_id: str
    started_at: datetime
