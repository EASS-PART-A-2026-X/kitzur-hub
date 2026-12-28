"""The runtime AI mode: read and switch the AI service between offline and live models."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager

from fastapi import APIRouter, HTTPException
from fastapi import status as http_status
from kitzur_contracts.ai_mode import AIModeStatus, AIModeUpdate

from app import messages
from app.ai_client import AIClient, AIFactoryDep
from app.ai_errors import AIServiceBadOutput, AIServiceRejected
from app.settings import get_settings

router = APIRouter(tags=["ai"])

AI_MODE_RESPONSES: dict[int | str, dict[str, object]] = {
    http_status.HTTP_502_BAD_GATEWAY: {},
    http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
}


@contextmanager
def _ai_client(make_ai: Callable[[], AIClient]) -> Iterator[AIClient]:
    """Open an AI client and map its rejected and broken replies to 400 and 502.

    Developer note: ``AIServiceUnavailable`` is left to the app's handler (503); the 400 is
    caught before its base class, so a missing key is not reported as a broken reply.
    """
    ai = make_ai()
    try:
        yield ai
    except AIServiceRejected as exc:
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST, messages.AI_LIVE_MODE_UNAVAILABLE
        ) from exc
    except AIServiceBadOutput as exc:
        raise HTTPException(http_status.HTTP_502_BAD_GATEWAY, messages.AI_INVALID_OUTPUT) from exc
    finally:
        ai.close()


@router.get("/ai/mode", response_model=AIModeStatus, responses=AI_MODE_RESPONSES)
def read_mode(make_ai: AIFactoryDep) -> AIModeStatus:
    """Return the AI service's mode and whether live mode can be switched on.

    Args:
        make_ai: Opens an AI service client.

    Returns:
        The AI service's mode status.

    Raises:
        HTTPException: 502 when the AI service answers outside the contract.
        AIServiceUnavailable: The AI service is down (503).
    """
    with _ai_client(make_ai) as ai:
        return ai.get_mode()


@router.put(
    "/ai/mode",
    response_model=AIModeStatus,
    responses={
        http_status.HTTP_400_BAD_REQUEST: {},
        http_status.HTTP_403_FORBIDDEN: {},
        **AI_MODE_RESPONSES,
    },
)
def update_mode(body: AIModeUpdate, make_ai: AIFactoryDep) -> AIModeStatus:
    """Switch every new AI run to offline or live models.

    Args:
        body: The mode to switch to.
        make_ai: Opens an AI service client.

    Returns:
        The AI service's mode status after the switch.

    Raises:
        HTTPException: 400 live mode without an OpenRouter key, 403 switching disabled on this
            server, 502 a reply outside the contract.
        AIServiceUnavailable: The AI service is down (503).
    """
    if not get_settings().allow_ai_mode_switch:
        raise HTTPException(http_status.HTTP_403_FORBIDDEN, messages.AI_MODE_SWITCH_DISABLED)
    with _ai_client(make_ai) as ai:
        return ai.set_mode(body.mode)
