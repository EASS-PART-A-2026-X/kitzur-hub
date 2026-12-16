"""Settings read every variable Docker Compose passes to the AI service, under the same names."""

import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.settings import OFFLINE_STREAM_DELAY_MAX_MS, Settings, build_model_settings

COMPOSE = Path(__file__).resolve().parents[2] / "compose.yaml"


def compose_env(service: str) -> set[str]:
    """Return the environment variable names Compose sets for ``service``.

    Args:
        service: Service name as written in ``compose.yaml``.

    Returns:
        Variable names under the service's ``environment:`` block.
    """
    block = re.search(rf"^  {service}:\n(.*?)(?=^  \S|^\S)", COMPOSE.read_text(), re.M | re.S)
    if block is None:
        raise LookupError(service)
    env = re.search(r"^    environment:\n((?:      .*\n)+)", block.group(1), re.M)
    return set(re.findall(r"^      ([A-Z_]+):", env.group(1), re.M)) if env else set()


def test_env_names_unchanged() -> None:
    """Every AI service variable in compose.yaml maps to a settings field, and back."""
    fields = {name.upper() for name in Settings.model_fields}
    assert compose_env("ai-service") == fields


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("", "test"), ("z-ai/glm-5.3-flash", "openrouter:z-ai/glm-5.3-flash"), ("test", "test")],
)
def test_ai_model_is_normalized(monkeypatch: pytest.MonkeyPatch, raw: str, expected: str) -> None:
    """``AI_MODEL`` goes through ``resolve_model_name`` when settings load."""
    monkeypatch.setenv("AI_MODEL", raw)
    assert Settings().ai_model == expected


def test_build_model_settings_sets_openrouter_reasoning_effort() -> None:
    """OpenRouter model settings cap reasoning effort to low; offline leaves it unset."""
    openrouter = build_model_settings("openrouter:z-ai/glm-5.3-flash", 16000)
    assert openrouter["max_tokens"] == 16000
    assert openrouter["openrouter_reasoning"] == {"effort": "low"}
    offline = build_model_settings("test", 16000)
    assert offline == {"max_tokens": 16000}


def test_resolved_exam_model_respects_offline_and_override(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Offline AI_MODEL keeps exams offline; live reuses AI_MODEL by default or uses override."""
    monkeypatch.delenv("EXAM_AI_MODEL", raising=False)
    monkeypatch.setenv("AI_MODEL", "meta/muse-ember-1.1")
    assert Settings().resolved_exam_model() == "openrouter:meta/muse-ember-1.1"

    monkeypatch.setenv("AI_MODEL", "test")
    monkeypatch.setenv("EXAM_AI_MODEL", "deepseek/deepseek-v4.1-flash-1017")
    assert Settings().resolved_exam_model() == "test"

    monkeypatch.setenv("AI_MODEL", "meta/muse-ember-1.1")
    assert Settings().resolved_exam_model() == "openrouter:deepseek/deepseek-v4.1-flash-1017"

    monkeypatch.setenv("EXAM_AI_MODEL", "")
    assert Settings().resolved_exam_model() == "openrouter:meta/muse-ember-1.1"


def test_offline_stream_delay_default_and_bounds(monkeypatch: pytest.MonkeyPatch) -> None:
    """``OFFLINE_STREAM_DELAY_MS`` defaults to 0 and rejects negative or oversized values."""
    monkeypatch.delenv("OFFLINE_STREAM_DELAY_MS", raising=False)
    assert Settings().offline_stream_delay_ms == 0

    monkeypatch.setenv("OFFLINE_STREAM_DELAY_MS", "90")
    assert Settings().offline_stream_delay_ms == 90

    monkeypatch.setenv("OFFLINE_STREAM_DELAY_MS", str(OFFLINE_STREAM_DELAY_MAX_MS))
    assert Settings().offline_stream_delay_ms == OFFLINE_STREAM_DELAY_MAX_MS

    monkeypatch.setenv("OFFLINE_STREAM_DELAY_MS", "-1")
    with pytest.raises(ValidationError):
        Settings()

    monkeypatch.setenv("OFFLINE_STREAM_DELAY_MS", str(OFFLINE_STREAM_DELAY_MAX_MS + 1))
    with pytest.raises(ValidationError):
        Settings()
