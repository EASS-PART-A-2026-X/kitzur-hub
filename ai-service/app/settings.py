"""Service settings, model choice and per-agent model settings."""

import logging
import re
import tomllib
from functools import cache
from pathlib import Path

from kitzur_contracts.limits import PRACTICE_GENERATE_MAX
from pydantic import Field, SecretStr, field_validator
from pydantic_ai.models.openrouter import OpenRouterModelSettings
from pydantic_ai.settings import ModelSettings
from pydantic_settings import BaseSettings, SettingsConfigDict

from app import messages

# "test" = the keyless offline model: no network, no key, no cost.
OFFLINE_MODEL = "test"
# Pydantic AI needs a provider prefix; OpenRouter slugs are written without one.
OPENROUTER_PREFIX = "openrouter:"
# "provider:model" names a provider; a bare "vendor/model" is an OpenRouter model id.
PROVIDER_SEPARATOR = ":"
VENDOR_SEPARATOR = "/"
# Reasoning models bill reasoning tokens inside max_tokens; "low" leaves room for the answer
# while keeping long multi-part exam generation fast and within token and job timeouts.
REASONING_EFFORT = "low"

GENERAL_MAX_TOKENS = 1000


LECTURE_MAX_TOKENS = 2000
# A 4-question template with sub-parts and Hebrew patterns runs to about 2,500 tokens of JSON, so
# the 12 questions the contract allows need about 7,500; the rest is headroom for reasoning.
TEMPLATE_MAX_TOKENS = 12000
# A 4-part question with rubrics, model solutions and solver bundles runs to about 4,000 tokens of
# JSON; the rest is headroom for low-effort reasoning on multi-step problems in any course.
EXAM_GENERATE_MAX_TOKENS = 16000
# Answers to a few choice and final parts are short; the rest is room for working them out.
EXAM_SOLVE_MAX_TOKENS = 6000
# Radar hits are short JSON (up to 30 hits of a few lines); the rest is room for reasoning over
# up to 40 candidate windows on a reasoning model.
LECTURE_RADAR_MAX_TOKENS = 6000
# One chunk's Kitzur sections (what, why, how, example, flow) run to about 4,000 tokens of JSON;
# the rest is headroom for low-effort reasoning.
LECTURE_SUMMARY_MAX_TOKENS = 10000
# An overview paragraph and up to 40 glossary terms run to about 2,500 tokens of JSON; the merged
# admin lines, grouped notes and 12 self-check pairs can add as much again. The rest is reasoning.
LECTURE_OVERVIEW_MAX_TOKENS = 10000
# One choice card with its explanation runs to about 500 tokens of JSON; the rest is headroom.
LECTURE_CARD_TOKENS = 750
# Room for low-effort reasoning over the transcript, whatever the number of cards.
LECTURE_CARDS_REASONING_TOKENS = 4000
# Up to 10 extracted lecture tasks with quotes run to about 1,500 tokens of JSON.
LECTURE_TASKS_MAX_TOKENS = 4000

# The characters an HTTP header value can carry; the key is sent in one.
API_KEY_PATTERN = re.compile(r"[\x21-\x7e]+")

logger = logging.getLogger(__name__)


def cards_max_tokens(count: int) -> int:
    """Return the output token budget for a request of ``count`` practice cards."""
    return LECTURE_CARDS_REASONING_TOKENS + count * LECTURE_CARD_TOKENS


# The budget of the largest request; each run narrows it to the count it asks for.
LECTURE_CARDS_MAX_TOKENS = cards_max_tokens(PRACTICE_GENERATE_MAX)


def resolve_model_name(raw: str | None) -> str:
    """Normalize ``AI_MODEL`` into a Pydantic AI model identifier.

    Developer note: OpenRouter model slugs are written ``vendor/model`` (for example
    ``meta/muse-ember-1.1``), whereas Pydantic AI requires a ``provider:`` prefix. Accepting
    a bare ``vendor/model`` slug avoids silent ``UserError`` failures when ``.env`` omits it.

    Args:
        raw: Value of ``AI_MODEL`` from the environment.

    Returns:
        ``"test"`` or a provider-prefixed model identifier.
    """
    name = (raw or "").strip()
    if not name or name == OFFLINE_MODEL:
        return OFFLINE_MODEL
    if PROVIDER_SEPARATOR not in name and VENDOR_SEPARATOR in name:
        return f"{OPENROUTER_PREFIX}{name}"
    return name


def build_model_settings(model: str, max_tokens: int) -> ModelSettings:
    """Build per-agent model settings, capping reasoning effort on OpenRouter.

    Developer note: reasoning models such as ``meta/muse-ember-1.1``, ``z-ai/glm-5.3-flash`` and
    ``deepseek/deepseek-v4.1-flash-1214`` require reasoning and bill reasoning tokens inside
    ``max_tokens``. Capping effort to ``low`` with an ample token budget prevents
    ``OutputTokenLimitExceeded`` and mid-word Hebrew truncation.

    Args:
        model: Normalized model name.
        max_tokens: Maximum combined output tokens of one model request.

    Returns:
        Model settings suitable for the configured provider.
    """
    if model.startswith(OPENROUTER_PREFIX):
        return OpenRouterModelSettings(
            max_tokens=max_tokens,
            openrouter_reasoning={"effort": REASONING_EFFORT},
        )
    return ModelSettings(max_tokens=max_tokens)


# Search v2 (stage 3.8c) and optional mock exam override (stage 3.9): blank EXAM_AI_MODEL reuses
# AI_MODEL (meta/muse-ember-1.1 passes all three eval suites on its own).
DEFAULT_EXAM_MODEL = ""
DEFAULT_EMBEDDING_MODEL = "baai/bge-m3"
DEFAULT_RERANK_MODEL = "typesafe/jev-1.14"
# Per-chunk offline stream pacing (ms): 0 keeps tests and CI instant; 5 s caps accidental hangs.
OFFLINE_STREAM_DELAY_MAX_MS = 5000
# Milliseconds per second, used to convert millisecond settings for asyncio.sleep.
MS_PER_SECOND = 1000


# The service version lives once, in pyproject.toml; the package is not installed, so it is read
# from the file (the Docker image copies it next to app/).
PYPROJECT = Path(__file__).resolve().parents[1] / "pyproject.toml"
APP_VERSION: str = tomllib.loads(PYPROJECT.read_text())["project"]["version"]


class Settings(BaseSettings):
    """Service settings read from environment variables of the same name.

    Attributes:
        ai_model: Normalized model identifier (``AI_MODEL``). "test" = the keyless offline
            models: no network, no key, no cost. A real run uses an OpenRouter slug, bare or
            "openrouter:" prefixed, with ``OPENROUTER_API_KEY`` set.
        exam_ai_model: Optional model for mock exam generation and independent solving
            (``EXAM_AI_MODEL``). Empty falls back to ``ai_model``; ignored when ``ai_model`` is
            ``"test"`` so offline mode never calls the network.
        openrouter_api_key: OpenRouter key (``OPENROUTER_API_KEY``), without surrounding
            whitespace. Blank when unset or when it could not be sent as a header.
        embedding_model: OpenRouter embedding model (``EMBEDDING_MODEL``).
        rerank_enabled: Score search candidates with the reranker (``RERANK_ENABLED``).
        rerank_model: OpenRouter reranker model (``RERANK_MODEL``).
        offline_stream_delay_ms: Optional per-chunk delay in milliseconds for offline
            ``AI_MODEL=test`` streams (``OFFLINE_STREAM_DELAY_MS``). Default ``0`` keeps tests
            and CI instant; a small positive value simulates live streaming cadence locally.
    """

    model_config = SettingsConfigDict(frozen=True)

    ai_model: str = OFFLINE_MODEL
    exam_ai_model: str = DEFAULT_EXAM_MODEL
    openrouter_api_key: SecretStr = SecretStr("")
    embedding_model: str = DEFAULT_EMBEDDING_MODEL
    rerank_enabled: bool = True
    rerank_model: str = DEFAULT_RERANK_MODEL
    offline_stream_delay_ms: int = Field(default=0, ge=0, le=OFFLINE_STREAM_DELAY_MAX_MS)

    @field_validator("ai_model", mode="before")
    @classmethod
    def _normalize_model(cls, raw: str | None) -> str:
        """Normalize the raw ``AI_MODEL`` value with ``resolve_model_name``."""
        return resolve_model_name(raw)

    @field_validator("exam_ai_model", mode="before")
    @classmethod
    def _normalize_exam_model(cls, raw: str | None) -> str:
        """Normalize ``EXAM_AI_MODEL``, keeping blank strings empty so they fall back."""
        cleaned = (raw or "").strip()
        return resolve_model_name(cleaned) if cleaned else ""

    @field_validator("openrouter_api_key")
    @classmethod
    def _usable_key(cls, key: SecretStr) -> SecretStr:
        """Strip the key, and drop one that cannot be sent as an HTTP header.

        Developer note: the HTTP client quotes an illegal header value, key included, in the
        error it raises, and failed runs are logged. The warning here never shows the key.
        """
        cleaned = key.get_secret_value().strip()
        if cleaned and API_KEY_PATTERN.fullmatch(cleaned) is None:
            logger.warning(messages.API_KEY_IGNORED)
            cleaned = ""
        return SecretStr(cleaned)


@cache
def get_settings() -> Settings:
    """Return the settings, read from the environment once per process.

    Returns:
        The cached settings.
    """
    return Settings()
