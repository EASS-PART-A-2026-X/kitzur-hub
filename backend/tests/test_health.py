"""Tests for the health endpoints the status page and the failure drills observe."""

from datetime import datetime

from fastapi.testclient import TestClient

from app.db import make_engine
from app.job_payloads import GeneralAnswerInput
from app.main import create_app
from app.migrate import upgrade_database
from app.models.health import HealthStatus
from app.models.job import JobKind
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings, utcnow


def test_health_reports_boot(client: TestClient) -> None:
    """GET /health answers 200 with the status, this boot's identifier and its start time."""
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == HealthStatus.OK
    assert body["boot_id"] == client.app.state.services.workers.boot_id
    assert datetime.fromisoformat(body["started_at"]).tzinfo is not None


def test_boot_id_changes_on_restart(db_url: str) -> None:
    """Two app boots on the same database report different boot identifiers."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as first:
        first_boot = first.get("/health").json()["boot_id"]
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as second:
        second_boot = second.get("/health").json()["boot_id"]
    assert first_boot != second_boot


def test_health_jobs_reports_recovery(db_url: str) -> None:
    """A job left running by an earlier boot is counted as recovered on the next boot."""
    settings = QueueSettings()
    engine = make_engine(db_url)
    upgrade_database(engine)
    request = JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="left running"))
    enqueue(engine, request, settings, utcnow)
    assert claim(engine, "oldboot-w0", settings, utcnow) is not None
    engine.dispose()

    app = create_app(db_url, seed_demo=False, start_workers=False, queue_settings=settings)
    with TestClient(app) as client:
        body = client.get("/health/jobs").json()
    assert body["recovered_on_startup"] == 1
    assert body["queue_max"] == settings.queue_max
