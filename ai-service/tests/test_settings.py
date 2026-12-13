"""Settings read every variable Docker Compose passes to the AI service, under the same names."""

import re
from pathlib import Path

import pytest

from app.settings import LIBRARY_ENV, Settings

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
    """Every AI service variable in compose.yaml maps to a field or a library variable."""
    fields = {name.upper() for name in Settings.model_fields}
    assert compose_env("ai-service") == fields | set(LIBRARY_ENV)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("", "test"), ("z-ai/glm-5.3-flash", "openrouter:z-ai/glm-5.3-flash"), ("test", "test")],
)
def test_ai_model_is_normalized(monkeypatch: pytest.MonkeyPatch, raw: str, expected: str) -> None:
    """``AI_MODEL`` goes through ``resolve_model_name`` when settings load."""
    monkeypatch.setenv("AI_MODEL", raw)
    assert Settings().ai_model == expected
