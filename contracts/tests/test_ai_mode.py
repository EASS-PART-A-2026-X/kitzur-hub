"""AI mode contracts: stable enum values, the status shape and the strict update body."""

import pytest
from pydantic import ValidationError

from kitzur_contracts.ai_mode import AIMode, AIModeStatus, AIModeUpdate


def test_mode_values_are_stable() -> None:
    """The wire values the backend and frontend compare against never change."""
    assert [mode.value for mode in AIMode] == ["offline", "live"]


def test_status_live_model_defaults_to_none() -> None:
    """An offline service without a key reports no live model."""
    status = AIModeStatus(mode=AIMode.OFFLINE, can_go_live=False, active_model="test")
    assert status.live_model is None


def test_update_parses_a_mode() -> None:
    """A valid update carries one of the two modes."""
    assert AIModeUpdate.model_validate({"mode": "live"}).mode is AIMode.LIVE


@pytest.mark.parametrize("body", [{"mode": "turbo"}, {}, {"mode": "live", "extra": 1}])
def test_update_rejects_bad_bodies(body: dict[str, object]) -> None:
    """Unknown modes, a missing mode and extra fields are rejected."""
    with pytest.raises(ValidationError):
        AIModeUpdate.model_validate(body)
