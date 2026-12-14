"""Settings read every variable Docker Compose passes to the backend, under the same names."""

import re
from pathlib import Path

from pydantic_settings import BaseSettings

from app.queue.settings import QueueSettings
from app.settings import Settings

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


def env_names(model: type[BaseSettings]) -> set[str]:
    """Return the environment variable names a settings class reads.

    Args:
        model: A settings class.

    Returns:
        Upper-case names with the class's prefix applied.
    """
    prefix = model.model_config.get("env_prefix", "")
    return {f"{prefix}{name}".upper() for name in model.model_fields}


def test_env_names_unchanged() -> None:
    """Every backend variable in compose.yaml maps to a settings field, and back."""
    assert compose_env("backend") == env_names(Settings) | env_names(QueueSettings)
