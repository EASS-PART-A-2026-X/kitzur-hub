"""The one way an output validator rejects an answer: report the reason, then ask again."""

from collections.abc import Callable

from pydantic_ai import ModelRetry

from app.prompts import RETRY_REASON_SEPARATOR


def rejected(on_retry: Callable[[str], None], *issues: str) -> ModelRetry:
    """Report a rejected output and build the exception that asks the model to try again.

    Args:
        on_retry: Called with the joined reason before the retry.
        *issues: Every reason the output was rejected; also sent to the model.

    Returns:
        The ``ModelRetry`` for the caller to raise.
    """
    reason = RETRY_REASON_SEPARATOR.join(issues)
    on_retry(reason)
    return ModelRetry(reason)
