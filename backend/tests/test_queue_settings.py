"""Queue settings, the UTC datetime column and SQLite engine setup."""

import json
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.exc import StatementError
from sqlmodel import Session

from app.ai_client import TIMEOUT
from app.job_payloads import job_public
from app.models.job import Job, JobEvent, JobKind
from app.queue.settings import QueueSettings

ROOT = Path(__file__).resolve().parents[2]
LEASE_DEFAULT = QueueSettings.model_fields["lease_seconds"].default


def test_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    """QueueSettings uses the documented defaults when unset."""
    for key in (
        "JOB_WORKERS",
        "JOB_QUEUE_MAX",
        "JOB_LEASE_SECONDS",
        "JOB_MAX_ATTEMPTS",
        "JOB_POLL_SECONDS",
        "JOB_RECOVER_ON_STARTUP",
    ):
        monkeypatch.delenv(key, raising=False)

    settings = QueueSettings()
    assert settings == QueueSettings(
        workers=2,
        queue_max=20,
        lease_seconds=90,
        max_attempts=3,
        poll_seconds=1.0,
        recover_on_startup=True,
    )


def test_the_lease_outlasts_a_silent_ai_call() -> None:
    """A call that hangs until its timeout must not cost the job its lease."""
    assert TIMEOUT.connect is not None and TIMEOUT.read is not None
    assert TIMEOUT.connect + TIMEOUT.read < LEASE_DEFAULT


@pytest.mark.parametrize(
    ("file", "line"),
    [
        ("compose.yaml", "JOB_LEASE_SECONDS: ${JOB_LEASE_SECONDS:-%d}"),
        (".env.example", "JOB_LEASE_SECONDS=%d"),
    ],
)
def test_deployment_files_use_the_default_lease(file: str, line: str) -> None:
    """Both files override the code's default, so a stale copy would undo it."""
    lines = (ROOT / file).read_text(encoding="utf-8").splitlines()
    assert line % LEASE_DEFAULT in [text.strip() for text in lines]


def test_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """QueueSettings reads overrides from JOB_* environment variables."""
    monkeypatch.setenv("JOB_WORKERS", "4")
    monkeypatch.setenv("JOB_QUEUE_MAX", "50")
    monkeypatch.setenv("JOB_LEASE_SECONDS", "120")
    monkeypatch.setenv("JOB_MAX_ATTEMPTS", "5")
    monkeypatch.setenv("JOB_POLL_SECONDS", "0.25")
    monkeypatch.setenv("JOB_RECOVER_ON_STARTUP", "false")

    settings = QueueSettings()
    assert settings == QueueSettings(
        workers=4,
        queue_max=50,
        lease_seconds=120,
        max_attempts=5,
        poll_seconds=0.25,
        recover_on_startup=False,
    )


def test_utc_datetime_round_trips_aware_utc_and_rejects_naive(engine: Engine) -> None:
    """UTCDateTime stores naive UTC in SQLite, returns aware UTC, and rejects naive."""
    plus_two = timezone(timedelta(hours=2))
    local_time = datetime(2026, 12, 7, 14, 30, tzinfo=plus_two)
    expected_utc = datetime(2026, 12, 7, 12, 30, tzinfo=UTC)

    with Session(engine) as session:
        job = Job(
            kind=JobKind.GENERAL_ANSWER,
            input={"question": "q"},
            created_at=local_time,
            available_at=local_time,
            started_at=local_time,
            lease_until=local_time,
            finished_at=local_time,
        )
        session.add(job)
        session.flush()
        assert job.id is not None
        session.add(
            JobEvent(job_id=job.id, seq=1, type="queued", data={"position": 1}, at=local_time)
        )
        session.commit()
        job_id = job.id

    with Session(engine) as session:
        raw_created = (
            session.connection()
            .execute(text("SELECT created_at FROM job WHERE id = :id"), {"id": job_id})
            .one()
        )
        assert raw_created[0] == "2026-12-07 12:30:00.000000"

        loaded = session.get(Job, job_id)
        assert loaded is not None
        for stamp in (
            loaded.created_at,
            loaded.available_at,
            loaded.started_at,
            loaded.lease_until,
            loaded.finished_at,
        ):
            assert stamp is not None
            assert stamp == expected_utc
            assert stamp.tzinfo is UTC

        payload = json.loads(job_public(loaded).model_dump_json())
        assert payload["created_at"].endswith("Z")
        assert payload["finished_at"].endswith("Z")

        loaded_event = session.get(JobEvent, 1)
        assert loaded_event is not None
        assert loaded_event.at == expected_utc
        assert loaded_event.at.tzinfo is UTC

    with Session(engine) as session:
        session.add(
            Job(
                kind=JobKind.GENERAL_ANSWER,
                input={"question": "naive"},
                created_at=datetime(2026, 12, 7, 12, 0),
                available_at=expected_utc,
            )
        )
        with pytest.raises(StatementError, match="timezone-aware"):
            session.commit()


def test_make_engine_configures_sqlite_wal_and_pragmas(engine: Engine) -> None:
    """File SQLite engines enable WAL mode, busy_timeout, foreign_keys, and NORMAL sync."""
    with engine.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA journal_mode").scalar() == "wal"
        assert conn.exec_driver_sql("PRAGMA busy_timeout").scalar() == 5000
        assert conn.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert conn.exec_driver_sql("PRAGMA synchronous").scalar() == 1
