"""The runtime AI mode and the model and settings each agent run uses under it.

Developer note: the agents are built once at import, so the mode is applied per run through
Pydantic AI's ``model`` and ``model_settings`` overrides instead of rebuilding them. The mode is
an override held in process memory: None follows ``AI_MODEL``, so a restart returns to it, and
settings swapped in by a test keep deciding the mode until something switches it.
"""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.ai_mode import AIMode, AIModeStatus
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models import Model, infer_model
from pydantic_ai.providers.openrouter import OpenRouterProvider
from pydantic_ai.settings import ModelSettings

from app.offline import offline_model
from app.recorded import recorded_or
from app.settings import (
    OFFLINE_MODEL,
    OPENROUTER_PREFIX,
    Settings,
    build_model_settings,
    get_settings,
)

# The live model when AI_MODEL stays "test" but a key is set: it passes all three eval suites.
DEFAULT_LIVE_MODEL = "openrouter:meta/muse-ember-1.1"


class LiveModeUnavailableError(Exception):
    """Live mode was requested but no OpenRouter key is configured."""


class _ModeState:
    """The mode switched on at runtime, or None to follow ``AI_MODEL``."""

    def __init__(self) -> None:
        """Start by following ``AI_MODEL``."""
        self.override: AIMode | None = None


_state = _ModeState()


def can_go_live(settings: Settings) -> bool:
    """Return whether an OpenRouter key is configured, so live runs can authenticate."""
    return bool(settings.openrouter_api_key.get_secret_value())


def live_model(settings: Settings) -> str | None:
    """Return the model live mode uses: ``AI_MODEL`` when real, else the default; None keyless."""
    if not can_go_live(settings):
        return None
    return DEFAULT_LIVE_MODEL if settings.ai_model == OFFLINE_MODEL else settings.ai_model


def current_mode(settings: Settings) -> AIMode:
    """Return the runtime override, or the mode ``AI_MODEL`` starts in.

    Developer note: a real ``AI_MODEL`` without a key starts offline. Live, every run would fail
    as an outage worth retrying, which hides the missing key.
    """
    if _state.override is not None:
        return _state.override
    if settings.ai_model == OFFLINE_MODEL or not can_go_live(settings):
        return AIMode.OFFLINE
    return AIMode.LIVE


def is_offline(settings: Settings) -> bool:
    """Return whether new runs use the keyless offline models."""
    return current_mode(settings) is AIMode.OFFLINE


def active_model(settings: Settings) -> str:
    """Return the model name new runs use (``"test"`` offline)."""
    if is_offline(settings):
        return OFFLINE_MODEL
    return live_model(settings) or OFFLINE_MODEL


def active_exam_model(settings: Settings) -> str:
    """Return the mock exam model: ``EXAM_AI_MODEL`` when live and set, else the active model."""
    if is_offline(settings):
        return OFFLINE_MODEL
    return settings.exam_ai_model or active_model(settings)


def mode_status(settings: Settings) -> AIModeStatus:
    """Describe the current mode for ``GET /mode``."""
    return AIModeStatus(
        mode=current_mode(settings),
        can_go_live=can_go_live(settings),
        active_model=active_model(settings),
        live_model=live_model(settings),
    )


def set_mode(mode: AIMode, settings: Settings) -> AIModeStatus:
    """Switch every new run to ``mode``.

    Args:
        mode: The mode to switch to.
        settings: Service settings.

    Returns:
        The status after the switch.

    Raises:
        LiveModeUnavailableError: ``mode`` is live and no OpenRouter key is configured.
    """
    if mode is AIMode.LIVE and not can_go_live(settings):
        raise LiveModeUnavailableError
    _state.override = mode
    return mode_status(settings)


def reset_mode() -> None:
    """Drop the runtime override, so the mode follows ``AI_MODEL`` again (used by tests)."""
    _state.override = None


@dataclass(frozen=True)
class ResolvedModel:
    """What one run uses, read from the mode once so its parts always agree.

    Attributes:
        name: The model name to report.
        model: The model to run: a model object, or the name of another provider's model.
        settings: The model settings.
    """

    name: str
    model: Model | str
    settings: ModelSettings


@dataclass(frozen=True)
class ModelPlan:
    """How one agent runs: its token budget, its offline output and whether it is an exam agent.

    Attributes:
        max_tokens: Maximum combined output tokens per model request.
        build_args: Builds the offline output from the messages.
        exam: Use the mock exam model (``EXAM_AI_MODEL``) when live.
    """

    max_tokens: int
    build_args: Callable[[list[ModelMessage]], str]
    exam: bool = False

    def resolve(self) -> ResolvedModel:
        """Return the name, model and settings of one run under the current mode."""
        settings = get_settings()
        name = active_exam_model(settings) if self.exam else active_model(settings)
        model: Model | str = name
        if name == OFFLINE_MODEL:
            model = offline_model(recorded_or(self.build_args))
        elif name.startswith(OPENROUTER_PREFIX):
            # The provider would otherwise read the raw, unchecked key from the environment.
            provider = OpenRouterProvider(api_key=settings.openrouter_api_key)
            model = infer_model(name, lambda _provider: provider)
        return ResolvedModel(name, model, build_model_settings(name, self.max_tokens))

    def model(self) -> Model | str:
        """Return the model an agent is built with: the keyless function model when offline."""
        return self.resolve().model

    def model_settings(self) -> ModelSettings:
        """Return the settings an agent is built with, capping reasoning effort on OpenRouter."""
        return self.resolve().settings


@dataclass(frozen=True)
class PlannedAgent[D, O]:
    """An agent with the model plan its runs resolve under the current mode.

    Attributes:
        agent: The agent to run.
        plan: Its model and settings for each run.
    """

    agent: Agent[D, O]
    plan: ModelPlan
