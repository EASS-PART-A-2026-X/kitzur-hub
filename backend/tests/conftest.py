"""Shared fixtures: every test gets its own empty SQLite file."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlmodel import SQLModel

import app.ai_client as ai_client_module
from app.db import make_engine
from app.main import create_app
from tests.fake_ai import refused
from tests.pipeline_threads import wait_for_pool_threads

COURSE = {"name": "EASS", "code": "EASS-X", "semester": "2027A"}


class FakeClock:
    """Mutable aware-UTC clock for deterministic queue, worker, and route tests."""

    def __init__(self, start: datetime | None = None) -> None:
        """Initialize the clock at ``start`` or a fixed UTC instant."""
        self.now = start or datetime(2026, 12, 7, 12, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        """Return the current fake UTC instant."""
        return self.now

    def advance(self, seconds: float) -> datetime:
        """Advance the clock by ``seconds`` and return the new instant."""
        self.now = self.now + timedelta(seconds=seconds)
        return self.now


@pytest.fixture(autouse=True)
def block_real_ai_network(monkeypatch: pytest.MonkeyPatch) -> None:
    """Block any unpatched AI factory call from touching localhost or the network (hard rule 6)."""
    offline = partial(ai_client_module.AIClient, transport=httpx.MockTransport(refused))
    monkeypatch.setattr(ai_client_module, "AIClient", offline)


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    """Return a URL to a database file unique to this test."""
    return f"sqlite:///{tmp_path / 'test.db'}"


@pytest.fixture
def client(db_url: str) -> Iterator[TestClient]:
    """Yield a client for an app with an empty, unseeded database.

    The ``with`` block runs the app's lifespan, which creates the tables.
    """
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as test_client:
        yield test_client
        wait_for_pool_threads()


@pytest.fixture
def course_id(client: TestClient) -> int:
    """Create one course and return its id."""
    return client.post("/courses", json=COURSE).json()["id"]


@pytest.fixture
def engine(db_url: str) -> Iterator[Engine]:
    """Create a fresh SQLite file engine with tables and dispose it afterwards."""
    eng = make_engine(db_url)
    SQLModel.metadata.create_all(eng)
    try:
        yield eng
        wait_for_pool_threads()
    finally:
        eng.dispose()
