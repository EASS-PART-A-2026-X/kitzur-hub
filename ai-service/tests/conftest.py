"""Shared fixtures. Tests never reach a real model."""

import os
from collections.abc import Iterator

# The agents read AI_MODEL at import time; a real model in the shell must not change the tests.
os.environ["AI_MODEL"] = "test"

import pytest
from fastapi.testclient import TestClient
from pydantic_ai import models

from app.main import app
from app.mode import reset_mode

# Safety net: a real model request anywhere in the tests raises instead of costing money.
models.ALLOW_MODEL_REQUESTS = False


@pytest.fixture
def client() -> Iterator[TestClient]:
    """Yield a client for the AI service app."""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def offline_mode() -> Iterator[None]:
    """Start and end every test following ``AI_MODEL=test``, so a mode switch never leaks."""
    reset_mode()
    yield
    reset_mode()
