"""Bounded worker thread pool executing queued jobs through registered pipelines."""

import contextlib
import logging
import secrets
import threading
import time
from collections.abc import Callable

from sqlalchemy import Engine

from app import messages
from app.ai_client import AIClient
from app.events import FailureReason
from app.models.job import JobKind
from app.pipelines.catalog import PIPELINES
from app.pipelines.registry import Context, JobError
from app.queue.enqueue import claim
from app.queue.errors import LeaseLost, is_database_busy
from app.queue.lease import Lease
from app.queue.recovery import recover_previous_boots, sweep_expired
from app.queue.settings import Clock, QueueSettings, utcnow
from app.queue.transitions import Completion, Failure, complete, retry_or_fail

# 8 hex characters tell boots apart in worker names without making them long.
BOOT_ID_BYTES = 4
# Long enough for an idle worker to wake and exit, short enough not to stall shutdown.
STOP_TIMEOUT_SECONDS = 5.0
# Each try already waits ``BUSY_TIMEOUT_MS``; three stay well inside the lease.
COMPLETE_TRIES = 3

logger = logging.getLogger(__name__)


def _retry_safe(kind: JobKind) -> bool:
    """Return whether ``kind`` is registered as safe to retry after an interruption."""
    pipeline = PIPELINES.get(kind)
    return pipeline.retry_safe if pipeline is not None else False


class WorkerPool:
    """Fixed-size daemon thread pool claiming and running jobs from SQLite."""

    def __init__(
        self,
        engine: Engine,
        make_ai: Callable[[], AIClient],
        settings: QueueSettings,
        clock: Clock = utcnow,
        boot_id: str | None = None,
    ) -> None:
        """Configure a worker pool bound to a database engine and AI client factory.

        Args:
            engine: Shared database engine (each thread opens its own session).
            make_ai: Factory returning a fresh ``AIClient`` per job run.
            settings: Queue and polling configuration.
            clock: Aware-UTC clock (injectable for deterministic tests).
            boot_id: Unique prefix identifying this process boot; generated randomly when omitted.
        """
        self.engine = engine
        self.make_ai = make_ai
        self.settings = settings
        self.clock = clock
        self.boot_id = boot_id or secrets.token_hex(BOOT_ID_BYTES)
        self._cond = threading.Condition()
        self._stopped = False
        self._wake_seq = 0
        self._threads: list[threading.Thread] = []
        self.recovered_on_startup = 0

    def recover_on_startup(self) -> int:
        """Recover unfinished jobs from previous boots or expired leases on startup.

        The count is kept on the pool so ``GET /health/jobs`` can report it.

        Returns:
            Number of jobs swept back to ``queued`` or ``failed``.
        """
        if self.settings.recover_on_startup:
            recovered = recover_previous_boots(
                self.engine,
                f"{self.boot_id}-",
                self.settings,
                self.clock,
                _retry_safe,
            )
        else:
            recovered = sweep_expired(self.engine, self.settings, self.clock, _retry_safe)
        self.recovered_on_startup = recovered
        return recovered

    def start(self) -> None:
        """Start ``settings.workers`` daemon worker threads if not already running."""
        if any(thread.is_alive() for thread in self._threads):
            return
        with self._cond:
            self._stopped = False
        self._threads = [
            threading.Thread(
                target=self._loop,
                args=(f"{self.boot_id}-w{idx}",),
                name=f"{self.boot_id}-w{idx}",
                daemon=True,
            )
            for idx in range(1, self.settings.workers + 1)
        ]
        for thread in self._threads:
            thread.start()

    def stop(self, timeout: float = STOP_TIMEOUT_SECONDS) -> None:
        """Signal workers to stop, wake idle sleepers, and join within a shared deadline.

        Args:
            timeout: Maximum total seconds to wait across all worker threads.
        """
        with self._cond:
            self._stopped = True
            self._cond.notify_all()
        deadline = time.monotonic() + timeout
        for thread in self._threads:
            remaining = max(0.0, deadline - time.monotonic())
            thread.join(timeout=remaining)

    def wake(self) -> None:
        """Wake idle workers immediately after new work is queued."""
        with self._cond:
            self._wake_seq += 1
            self._cond.notify_all()

    def alive(self) -> int:
        """Return the number of worker threads currently alive."""
        return sum(1 for thread in self._threads if thread.is_alive())

    def _finish_error(
        self, lease: Lease, reason: FailureReason, error: str, retryable: bool
    ) -> None:
        """Record a retry or terminal failure, ignoring a lease already taken elsewhere."""
        with contextlib.suppress(LeaseLost):
            retry_or_fail(
                self.engine, lease, Failure(reason, error, retryable), self.settings, self.clock
            )

    def _complete(self, lease: Lease, done: Completion) -> None:
        """Save a finished attempt, trying again while the database is locked.

        Developer note: the answer is already paid for, so a lock should cost another write
        and not another AI run. Trying again is safe because ``complete`` takes the write lock
        with its first statement, before ``on_commit`` runs: a locked try has done nothing.

        Args:
            lease: Active worker lease.
            done: The result, final event and optional domain row writer.
        """
        for _ in range(COMPLETE_TRIES - 1):
            try:
                return complete(self.engine, lease, done, self.clock)
            except Exception as exc:
                if not is_database_busy(exc):
                    raise
                logger.warning("Database busy while saving job %s, trying again", lease.job_id)
        return complete(self.engine, lease, done, self.clock)

    def run_once(self, worker: str) -> bool:
        """Sweep expired leases, claim at most one available job, and run its pipeline.

        Args:
            worker: Worker identifier stamped on the claimed lease.

        Returns:
            ``True`` if a job was claimed and handled, ``False`` if the queue was empty.
        """
        sweep_expired(self.engine, self.settings, self.clock, _retry_safe)
        lease = claim(self.engine, worker, self.settings, self.clock)
        if lease is None:
            return False

        pipeline = PIPELINES.get(lease.kind)
        if pipeline is None:
            logger.error("No pipeline registered for %s (job %s)", lease.kind, lease.job_id)
            error = messages.JOB_KIND_UNKNOWN.format(kind=lease.kind)
            self._finish_error(lease, FailureReason.CRASH, error, False)
            return True

        ctx = Context(
            engine=self.engine,
            lease=lease,
            make_ai=self.make_ai,
            settings=self.settings,
            clock=self.clock,
            timeout_seconds=pipeline.timeout_seconds,
        )
        try:
            self._complete(lease, pipeline.run(ctx))
        except JobError as exc:
            # The stored error is generic; the chained cause says what the AI service did.
            logger.warning("Job %s (%s) failed", lease.job_id, lease.kind, exc_info=exc)
            self._finish_error(lease, exc.reason, exc.error, exc.retryable and pipeline.retry_safe)
        except LeaseLost:
            pass
        except Exception as exc:
            logger.exception("Unhandled error running job %s (%s)", lease.job_id, lease.kind)
            retryable = is_database_busy(exc) and pipeline.retry_safe
            self._finish_error(lease, FailureReason.CRASH, messages.JOB_CRASHED, retryable)
        return True

    def _loop(self, worker: str) -> None:
        """Poll for jobs until stopped, coordinating wakeups and shutdown under one condition.

        Developer note: reading ``_wake_seq`` before ``run_once`` and waiting on
        ``_stopped or _wake_seq != seen_seq`` prevents both lost wakeups (new work
        arriving during an empty poll) and multi-worker clear/stop races.
        """
        while True:
            with self._cond:
                if self._stopped:
                    return
                seen_seq = self._wake_seq
            try:
                ran = self.run_once(worker)
            except Exception:
                logger.exception("Worker %s hit a transient error while polling", worker)
                with self._cond:
                    self._cond.wait_for(
                        lambda: self._stopped,
                        timeout=self.settings.poll_seconds,
                    )
                continue
            if not ran:
                with self._cond:
                    self._cond.wait_for(
                        lambda seq=seen_seq: self._stopped or self._wake_seq != seq,
                        timeout=self.settings.poll_seconds,
                    )
