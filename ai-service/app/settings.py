"""Model choice and per-agent model settings. The model comes from ``AI_MODEL``."""

import os

from pydantic_ai.models.openrouter import OpenRouterModelSettings
from pydantic_ai.settings import ModelSettings

GENERAL_MAX_TOKENS = 1000


LECTURE_MAX_TOKENS = 2000


def resolve_model_name(raw: str | None) -> str:
    """Normalize ``AI_MODEL`` into a Pydantic AI model identifier.

    Developer note: OpenRouter model slugs are written ``vendor/model`` (for example
    ``z-ai/glm-5.3-flash``), whereas Pydantic AI requires a ``provider:`` prefix. Accepting
    a bare ``vendor/model`` slug avoids silent ``UserError`` failures when ``.env`` omits it.

    Args:
        raw: Value of ``AI_MODEL`` from the environment.

    Returns:
        ``"test"`` or a provider-prefixed model identifier.
    """
    name = (raw or "").strip()
    if not name or name == "test":
        return "test"
    if ":" not in name and "/" in name:
        return f"openrouter:{name}"
    return name


def build_model_settings(model: str, max_tokens: int) -> ModelSettings:
    """Build per-agent model settings, capping reasoning effort on OpenRouter.

    Developer note: reasoning models such as ``z-ai/glm-5.3-flash`` require reasoning and
    bill reasoning tokens inside ``max_tokens``. Capping effort to ``low`` with an ample
    token budget prevents ``OutputTokenLimitExceeded`` and mid-word Hebrew truncation.

    Args:
        model: Normalized model name.
        max_tokens: Maximum combined output tokens for the agent.

    Returns:
        Model settings suitable for the configured provider.
    """
    if model.startswith("openrouter:"):
        return OpenRouterModelSettings(
            max_tokens=max_tokens,
            openrouter_reasoning={"effort": "low"},
        )
    return ModelSettings(max_tokens=max_tokens)


# "test" = the built-in TestModel: no network, no key, no cost. A real run uses an
# OpenRouter slug (bare or "openrouter:" prefixed) with OPENROUTER_API_KEY set.
AI_MODEL = resolve_model_name(os.getenv("AI_MODEL"))
