"""An app whose AI service accepts every call and never answers, for the shutdown test."""

import threading

import httpx

from app.ai_client import get_ai_factory
from app.main import create_app
from tests.fake_ai import fake


def hang(_request: httpx.Request) -> httpx.Response:
    """Block the calling worker thread for good."""
    threading.Event().wait()
    return httpx.Response(200)


app = create_app(seed_demo=False)
app.dependency_overrides[get_ai_factory] = lambda: lambda: fake(hang)
