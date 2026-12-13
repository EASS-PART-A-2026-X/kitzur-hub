"""Errors the queue raises."""


class QueueFull(Exception):
    """Raised when ``enqueue`` exceeds ``QueueSettings.queue_max``."""


class JobActive(Exception):
    """Raised when ``enqueue`` is asked for one active job per course and one already exists."""


class LeaseLost(Exception):
    """Raised when a worker's lease was expired, reclaimed, or otherwise replaced."""
