"""FastAPI application factory and entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.ai_client import AIClient, get_ai_factory
from app.db import make_engine
from app.deps import RequireAI
from app.errors import register_error_handlers
from app.migrate import upgrade_database
from app.models.health import AIServiceHealth, HealthStatus, ServiceHealth
from app.models.job import JobsHealth
from app.queue.settings import Clock, QueueSettings, utcnow
from app.queue.stats import stats as queue_stats
from app.routers import (
    ai_mode,
    ask,
    attempts,
    calendar,
    courses,
    exam_templates,
    jobs,
    lecture_analysis,
    lecture_links,
    lectures,
    materials,
    mock_exam_attempts,
    mock_exams,
    questions,
    tasks,
)
from app.search.index import ensure_search_index
from app.seed import seed
from app.settings import APP_VERSION, get_settings
from app.state import AppState, AppStateDep
from app.worker import WorkerPool


def create_app(
    url: str | None = None,
    *,
    seed_demo: bool = True,
    start_workers: bool = True,
    queue_settings: QueueSettings | None = None,
    clock: Clock = utcnow,
) -> FastAPI:
    """Build an app bound to its own database and job worker pool.

    Developer note: a factory (instead of one global engine) lets every test get
    a fresh database and lets restart tests open the same file twice, the way
    a container restart would.

    Args:
        url: Database URL. Defaults to ``DATABASE_URL`` from the environment.
        seed_demo: Insert demo data into a database this startup created.
        start_workers: Start background worker threads during lifespan startup.
        queue_settings: Optional queue configuration; defaults to ``QueueSettings()``.
        clock: Aware-UTC clock used by the queue, worker pool, and stats endpoints.

    Returns:
        A configured FastAPI app.
    """

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        """Initialize DB and search index, recover jobs, start workers; stop and dispose on exit."""
        engine = make_engine(url or get_settings().database_url)
        upgrade_database(engine)
        if seed_demo:
            seed(engine)
        ensure_search_index(engine)

        settings = queue_settings if queue_settings is not None else QueueSettings()

        def resolve_ai() -> AIClient:
            """Resolve the active AI factory dynamically so test overrides apply to workers."""
            factory = app.dependency_overrides.get(get_ai_factory, get_ai_factory)()
            return factory()

        workers = WorkerPool(engine, resolve_ai, settings, clock=clock)
        workers.recover_on_startup()
        if start_workers:
            workers.start()

        app.state.services = AppState(
            engine=engine,
            queue_settings=settings,
            clock=clock,
            workers=workers,
            started_at=clock(),
        )
        yield
        workers.stop()
        engine.dispose()

    app = FastAPI(title="Kitzur Hub API", version=APP_VERSION, lifespan=lifespan)
    register_error_handlers(app)

    @app.get("/health", tags=["health"], response_model=ServiceHealth)
    def health(services: AppStateDep) -> ServiceHealth:
        """Report that the process is up, with this boot's identifier and start time.

        Docker and Compose health checks only need the 200; the status page uses the
        boot identifier to tell a restart from a network blip.

        Args:
            services: The app's runtime services.

        Returns:
            The status, boot identifier and boot start time.
        """
        return ServiceHealth(
            status=HealthStatus.OK,
            boot_id=services.workers.boot_id,
            started_at=services.started_at,
        )

    @app.get("/health/ai", tags=["health"], response_model=AIServiceHealth)
    def health_ai(require_ai: RequireAI) -> AIServiceHealth:
        """Report whether the AI service answers, without touching the database.

        Args:
            require_ai: Raises ``AIServiceUnavailable`` (503) when the AI service is down.

        Returns:
            The ``ok`` status when the AI service is up.

        Raises:
            AIServiceUnavailable: The AI service is down or slow (503).
        """
        require_ai()
        return AIServiceHealth(status=HealthStatus.OK)

    @app.get("/health/jobs", tags=["health"], response_model=JobsHealth)
    def health_jobs(services: AppStateDep) -> JobsHealth:
        """Report worker pool liveness, queue depth and what startup recovered.

        Args:
            services: The app's runtime services.

        Returns:
            Live workers, queued/running counts, oldest queued age, jobs recovered on
            startup, and the queue limit.
        """
        queued, running, oldest = queue_stats(services.engine, services.clock)
        return JobsHealth(
            workers_alive=services.workers.alive(),
            queued=queued,
            running=running,
            oldest_queued_seconds=oldest,
            recovered_on_startup=services.workers.recovered_on_startup,
            queue_max=services.queue_settings.queue_max,
        )

    app.include_router(courses.router)
    app.include_router(lectures.router)
    app.include_router(lecture_links.router)
    app.include_router(lecture_analysis.router)
    app.include_router(tasks.router)
    app.include_router(materials.router)
    app.include_router(exam_templates.router)
    app.include_router(questions.router)
    app.include_router(attempts.router)
    app.include_router(mock_exams.router)
    app.include_router(mock_exam_attempts.router)
    app.include_router(jobs.router)
    app.include_router(ask.router)
    app.include_router(ai_mode.router)
    app.include_router(calendar.router)
    return app


app = create_app()
