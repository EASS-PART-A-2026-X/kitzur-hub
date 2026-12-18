"""GET and PUT /mode: switching between offline and live models at runtime, without network."""

import json
from collections.abc import Callable, Iterator

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_mode import AIMode, AIModeStatus
from pydantic_ai.models.function import FunctionModel

from app import messages, mode
from app.agents.lecture import LECTURE_PLAN
from app.main import app
from app.mode import DEFAULT_LIVE_MODEL
from app.settings import OFFLINE_MODEL, Settings, get_settings

FAKE_KEY = "sk-or-test-not-a-real-key"
REAL_MODEL = "openrouter:z-ai/glm-5.3-flash"
EXAM_MODEL = "openrouter:deepseek/deepseek-v4.1-flash-1017"


@pytest.fixture
def use(monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[..., None]]:
    """Yield a setter that makes the endpoints and the agent plans read these settings."""

    def setter(**values: object) -> None:
        """Use ``Settings(**values)`` everywhere the mode is read."""
        settings = Settings.model_validate(values)
        app.dependency_overrides[get_settings] = lambda: settings
        monkeypatch.setattr(mode, "get_settings", lambda: settings)

    yield setter
    app.dependency_overrides.clear()


def status_of(client: TestClient) -> AIModeStatus:
    """Return the parsed ``GET /mode`` reply."""
    response = client.get("/mode")
    assert response.status_code == 200
    return AIModeStatus.model_validate(response.json())


def test_offline_without_key_reports_no_live_model(client: TestClient) -> None:
    """With ``AI_MODEL=test`` and no key the service is offline and cannot go live."""
    assert status_of(client) == AIModeStatus(
        mode=AIMode.OFFLINE, can_go_live=False, active_model=OFFLINE_MODEL, live_model=None
    )


def test_live_without_key_is_rejected(client: TestClient) -> None:
    """Switching live without a key answers 400 and leaves the mode offline."""
    response = client.put("/mode", json={"mode": "live"})
    assert response.status_code == 400
    assert response.json()["detail"] == messages.LIVE_MODE_UNAVAILABLE
    assert status_of(client).mode is AIMode.OFFLINE


def test_bad_mode_is_rejected(client: TestClient) -> None:
    """An unknown mode is a validation error."""
    assert client.put("/mode", json={"mode": "turbo"}).status_code == 422


def test_switch_live_and_back_with_a_key(client: TestClient, use: Callable[..., None]) -> None:
    """A key allows live mode on the default live model, and offline switches back."""
    use(openrouter_api_key=FAKE_KEY)
    assert status_of(client).can_go_live
    assert status_of(client).live_model == DEFAULT_LIVE_MODEL

    live = client.put("/mode", json={"mode": "live"})
    assert live.status_code == 200
    assert AIModeStatus.model_validate(live.json()).active_model == DEFAULT_LIVE_MODEL
    assert LECTURE_PLAN.model() == DEFAULT_LIVE_MODEL
    assert "openrouter_reasoning" in LECTURE_PLAN.model_settings()

    offline = client.put("/mode", json={"mode": "offline"})
    assert AIModeStatus.model_validate(offline.json()).active_model == OFFLINE_MODEL
    assert isinstance(LECTURE_PLAN.model(), FunctionModel)


def test_real_ai_model_starts_live_and_can_go_offline(
    client: TestClient, use: Callable[..., None]
) -> None:
    """A real ``AI_MODEL`` starts live on it; offline then runs the keyless models."""
    use(ai_model=REAL_MODEL, openrouter_api_key=FAKE_KEY)
    assert status_of(client).mode is AIMode.LIVE
    assert status_of(client).active_model == REAL_MODEL

    client.put("/mode", json={"mode": "offline"})
    assert status_of(client).live_model == REAL_MODEL
    assert mode.active_exam_model(Settings(ai_model=REAL_MODEL)) == OFFLINE_MODEL


def test_exam_model_applies_only_when_live() -> None:
    """``EXAM_AI_MODEL`` is used by exam agents in live mode and ignored offline."""
    settings = Settings(openrouter_api_key=FAKE_KEY, exam_ai_model=EXAM_MODEL)
    assert mode.active_exam_model(settings) == OFFLINE_MODEL
    mode.set_mode(AIMode.LIVE, settings)
    assert mode.active_exam_model(settings) == EXAM_MODEL


def test_offline_mode_stops_retrieval_calls(client: TestClient, use: Callable[..., None]) -> None:
    """Switched offline, embeddings answer ``enabled=False`` even with a real ``AI_MODEL``."""
    use(ai_model=REAL_MODEL, openrouter_api_key=FAKE_KEY)
    client.put("/mode", json={"mode": "offline"})
    reply = client.post("/embeddings", json={"texts": ["graph"]})
    assert reply.json()["enabled"] is False


def test_live_run_uses_the_live_model_and_never_reaches_it(
    client: TestClient, use: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A run started after the switch reports the live model; the request guard stops it."""
    monkeypatch.setenv("OPENROUTER_API_KEY", FAKE_KEY)
    use(openrouter_api_key=FAKE_KEY)
    client.put("/mode", json={"mode": "live"})
    lines = client.post("/answer/general", json={"question": "What is BFS?"}).text.splitlines()
    events = [json.loads(raw) for raw in lines]
    assert events[0]["model"] == DEFAULT_LIVE_MODEL
    assert events[-1]["type"] == "error"
