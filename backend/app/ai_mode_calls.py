"""The AI client's runtime mode calls: read and switch the AI service between offline and live.

Developer note: a mixin of ``AIClient`` (kept in its own module so ``app/ai_client.py`` stays under
the length limit); it only names the endpoint and leaves transport and error mapping to
``AIClient._call``.
"""

from kitzur_contracts.ai_mode import AIMode, AIModeStatus, AIModeUpdate
from pydantic import BaseModel

AI_MODE_PATH = "/mode"
HTTP_GET = "GET"
HTTP_PUT = "PUT"


class AIModeCalls:
    """The AI service's ``GET`` and ``PUT /mode`` endpoints."""

    def _call[R: BaseModel](
        self, path: str, body: BaseModel | None, reply: type[R], method: str
    ) -> R:
        """Send one JSON request and validate the reply; ``AIClient`` implements it.

        Raises:
            NotImplementedError: Used outside ``AIClient``.
        """
        raise NotImplementedError

    def get_mode(self) -> AIModeStatus:
        """Return the AI service's current mode.

        Raises:
            AIServiceUnavailable: Unreachable, timed out or 5xx.
            AIServiceBadOutput: 4xx or a reply outside the contract.
        """
        return self._call(AI_MODE_PATH, None, AIModeStatus, HTTP_GET)

    def set_mode(self, mode: AIMode) -> AIModeStatus:
        """Switch the AI service to ``mode`` and return its status after the switch.

        Raises:
            AIServiceRejected: Live mode was asked for without an OpenRouter key (400).
            AIServiceUnavailable: Unreachable, timed out or 5xx.
            AIServiceBadOutput: Another 4xx or a reply outside the contract.
        """
        return self._call(AI_MODE_PATH, AIModeUpdate(mode=mode), AIModeStatus, HTTP_PUT)
