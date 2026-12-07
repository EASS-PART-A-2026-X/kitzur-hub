"""Shared fixtures. Tests never reach a real model."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from pydantic_ai import models

from app.main import app

# Safety net: a real model request anywhere in the tests raises instead of costing money.
models.ALLOW_MODEL_REQUESTS = False


@pytest.fixture
def client() -> Iterator[TestClient]:
    """Yield a client for the AI service app."""
    with TestClient(app) as test_client:
        yield test_client
