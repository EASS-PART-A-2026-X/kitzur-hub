"""FastAPI application factory and entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.ai_client import AIClient, get_ai_factory
from app.db import make_engine
from app.deps import RequireAI
from app.errors import register_error_handlers
from app.migrate import upgrade_database
from app.models.job import JobsHealth
from app.queue.settings import Clock, QueueSettings, utcnow
from app.queue.stats import stats as queue_stats
from app.routers import (
    ask,
    attempts,
    courses,
    exam_templates,
    jobs,
    lecture_analysis,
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
from app.state import AppState, ClockDep, EngineDep, WorkersDep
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
        seed_demo: Insert demo data into an empty database on startup.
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
            engine=engine, queue_settings=settings, clock=clock, workers=workers
        )
        yield
        workers.stop()
        engine.dispose()

    app = FastAPI(title="Kitzur Hub API", version=APP_VERSION, lifespan=lifespan)
    register_error_handlers(app)

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        """Report that the process is up and serving requests.

        Returns:
            A fixed status payload used by Docker and Compose health checks.
        """
        return {"status": "ok"}

    @app.get("/health/ai", tags=["health"])
    def health_ai(require_ai: RequireAI) -> dict[str, str]:
        """Report whether the AI service answers, without touching the database.

        Args:
            require_ai: Raises ``AIServiceUnavailable`` (503) when the AI service is down.

        Returns:
            ``{"status": "ok"}`` when the AI service is up.

        Raises:
            AIServiceUnavailable: The AI service is down or slow (503).
        """
        require_ai()
        return {"status": "ok"}

    @app.get("/health/jobs", tags=["health"], response_model=JobsHealth)
    def health_jobs(engine: EngineDep, clock: ClockDep, workers: WorkersDep) -> JobsHealth:
        """Report worker pool liveness and queue depth metrics.

        Args:
            engine: The app's database engine.
            clock: The app's clock.
            workers: The app's worker pool.

        Returns:
            Live worker count, queued/running job counts, and oldest queued job age.
        """
        queued, running, oldest = queue_stats(engine, clock)
        return JobsHealth(
            workers_alive=workers.alive(),
            queued=queued,
            running=running,
            oldest_queued_seconds=oldest,
        )

    app.include_router(courses.router)
    app.include_router(lectures.router)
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
    return app


app = create_app()
