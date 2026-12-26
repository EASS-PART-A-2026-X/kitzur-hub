"""The runtime AI mode: offline (keyless demo models) or live (OpenRouter), switched at runtime.

The AI service owns the mode; the backend proxies it to the frontend unchanged.
"""

from enum import StrEnum

from pydantic import BaseModel

from kitzur_contracts.stimuli import FORBID


class AIMode(StrEnum):
    """Which models the AI service runs: the keyless offline ones or the live OpenRouter ones."""

    OFFLINE = "offline"
    LIVE = "live"


class AIModeStatus(BaseModel):
    """The current mode and whether live mode can be switched on.

    Attributes:
        mode: The mode every new run uses.
        can_go_live: True when an OpenRouter key is configured.
        active_model: The model name new runs use (``"test"`` offline).
        live_model: The model live mode would use, or None without a key or live model.
    """

    mode: AIMode
    can_go_live: bool
    active_model: str
    live_model: str | None = None


class AIModeUpdate(BaseModel):
    """A request to switch the mode.

    Attributes:
        mode: The mode to switch to.
    """

    model_config = FORBID

    mode: AIMode
