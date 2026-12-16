"""Per-app runtime services and the typed dependencies that hand them to routes.

Developer note: each app instance (and each test) owns its own engine, queue settings,
clock and worker pool, so they live on ``app.state`` instead of module globals. Only this
module reads ``app.state``; routes ask for what they need through the dependencies below.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import Engine

from app.queue.settings import Clock, QueueSettings
from app.worker import WorkerPool


@dataclass(frozen=True)
class AppState:
    """Services one app instance owns, set once at startup.

    Attributes:
        engine: Database engine.
        queue_settings: Job queue configuration.
        clock: Aware-UTC clock used by the queue and its stats.
        workers: Background worker pool.
        started_at: When this process boot finished starting up (aware UTC).
    """

    engine: Engine
    queue_settings: QueueSettings
    clock: Clock
    workers: WorkerPool
    started_at: datetime


def get_app_state(request: Request) -> AppState:
    """Return the services of the app serving this request.

    Args:
        request: Current request.

    Returns:
        The app's ``AppState``.
    """
    return request.app.state.services


AppStateDep = Annotated[AppState, Depends(get_app_state)]


def get_engine(services: AppStateDep) -> Engine:
    """Return the app's database engine."""
    return services.engine


def get_queue_settings(services: AppStateDep) -> QueueSettings:
    """Return the app's job queue settings."""
    return services.queue_settings


def get_clock(services: AppStateDep) -> Clock:
    """Return the app's clock."""
    return services.clock


def get_workers(services: AppStateDep) -> WorkerPool:
    """Return the app's worker pool."""
    return services.workers


EngineDep = Annotated[Engine, Depends(get_engine)]
QueueSettingsDep = Annotated[QueueSettings, Depends(get_queue_settings)]
ClockDep = Annotated[Clock, Depends(get_clock)]
WorkersDep = Annotated[WorkerPool, Depends(get_workers)]
