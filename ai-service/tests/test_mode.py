"""GET and PUT /mode: switching between offline and live models at runtime, without network."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable, Iterator

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_mode import AIMode, AIModeStatus
from kitzur_contracts.ai_stream import LectureAnswerRequest
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.openrouter import OpenRouterModel

from app import messages, mode
from app.agents.lecture import LECTURE_PLAN
from app.agents.lecture_cards import cards_agent
from app.main import app
from app.mode import DEFAULT_LIVE_MODEL
from app.settings import (
    OFFLINE_MODEL,
    OPENROUTER_PREFIX,
    Settings,
    cards_max_tokens,
    get_settings,
)
from app.streams import general_answer_events, lecture_answer_events
from tests.lecture_data import COURSE, SEGMENTS, TITLE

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
    resolved = LECTURE_PLAN.resolve()
    assert isinstance(resolved.model, OpenRouterModel)
    assert f"{OPENROUTER_PREFIX}{resolved.model.model_name}" == resolved.name == DEFAULT_LIVE_MODEL
    assert "openrouter_reasoning" in resolved.settings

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


def test_real_ai_model_without_a_key_starts_offline(
    client: TestClient, use: Callable[..., None]
) -> None:
    """Without a key a real ``AI_MODEL`` cannot run, so the service says so and stays offline."""
    use(ai_model=REAL_MODEL)
    assert status_of(client) == AIModeStatus(
        mode=AIMode.OFFLINE, can_go_live=False, active_model=OFFLINE_MODEL, live_model=None
    )


def test_live_model_gets_the_checked_key(
    use: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The provider uses the cleaned key, not the raw environment value with its line ending."""
    monkeypatch.setenv("OPENROUTER_API_KEY", f"{FAKE_KEY}\r")
    use(ai_model=REAL_MODEL, openrouter_api_key=f"{FAKE_KEY}\r")
    model = LECTURE_PLAN.model()

    assert isinstance(model, OpenRouterModel)
    assert model.client.api_key == FAKE_KEY


async def _switch_after_started(events: AsyncIterator[str], settings: Settings) -> list[dict]:
    """Go live right after the ``started`` line, then collect every event."""
    lines = [await anext(events)]
    mode.set_mode(AIMode.LIVE, settings)
    lines += [raw async for raw in events]
    return [json.loads(raw) for raw in lines]


@pytest.mark.parametrize("grounded", [False, True], ids=["general", "lecture"])
def test_a_switch_after_started_does_not_change_the_run(
    use: Callable[..., None], grounded: bool
) -> None:
    """A run finishes on the model it reported, even when the mode switches meanwhile."""
    use(openrouter_api_key=FAKE_KEY)
    segment = {"ref": "S1", "time": "0:10", "speaker": "lecturer", "text": "BFS סורק לפי שכבות"}
    request = LectureAnswerRequest.model_validate({"question": "BFS?", "segments": [segment]})
    run = lecture_answer_events(request) if grounded else general_answer_events("BFS?")
    events = asyncio.run(_switch_after_started(run, Settings(openrouter_api_key=FAKE_KEY)))

    assert events[0]["model"] == OFFLINE_MODEL
    assert events[-1]["type"] == "result"


def test_cards_run_gets_the_budget_of_its_count(client: TestClient) -> None:
    """The model request carries the token budget of the requested number of cards."""
    budgets = []

    async def stream(_messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str]:
        """Record the budget, then fail the run."""
        budgets.append((info.model_settings or {}).get("max_tokens"))
        raise RuntimeError
        yield ""

    count = 3
    request = {"course_name": COURSE, "lecture_title": TITLE, "segments": SEGMENTS, "count": count}
    with cards_agent.override(model=FunctionModel(stream_function=stream)):
        client.post("/lecture/cards", json=request)

    assert budgets == [cards_max_tokens(count)]
