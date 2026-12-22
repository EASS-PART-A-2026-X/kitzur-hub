"""How many times one job attempt may repeat an AI call that hit an outage."""

import threading

# Enough to ride out a short outage on the last call, few enough that an attempt whose AI service
# stays down pays for at most two more calls.
OUTAGE_RETRIES_MAX = 2
# Retry n waits n times this: 2 then 4 seconds, short next to the 60 second lease.
OUTAGE_BACKOFF_SECONDS = 2


class OutageRetries:
    """The outage retries of one job attempt, shared by its parallel calls.

    Developer note: a retry inside the attempt exists to protect finished calls. Before any call
    has finished there is nothing to protect, so the attempt fails and the queue's own retry
    handles it; a total outage therefore costs no more calls than without this budget. The budget
    is shared, not per call, so parallel calls failing together cannot multiply it.
    """

    def __init__(self) -> None:
        """Start with the full budget and nothing finished."""
        self._lock = threading.Lock()
        self._used = 0
        self._protects_work = False

    def call_finished(self) -> None:
        """Record that a call of this attempt returned its result."""
        with self._lock:
            self._protects_work = True

    def next_delay(self) -> int | None:
        """Take one retry from the budget.

        Returns:
            Seconds to wait before the retry, or None when the attempt should fail instead.
        """
        with self._lock:
            if not self._protects_work or self._used >= OUTAGE_RETRIES_MAX:
                return None
            self._used += 1
            return self._used * OUTAGE_BACKOFF_SECONDS
