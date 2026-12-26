"""Run a pipeline's independent AI calls at the same time, each on its own AI client."""

import logging
from collections.abc import Callable, Sequence
from concurrent.futures import FIRST_EXCEPTION, Future, ThreadPoolExecutor, wait

from app.ai_client import AIClient
from app.pipelines.registry import Context
from app.queue.errors import LeaseLost

logger = logging.getLogger(__name__)


def start[T](pool: ThreadPoolExecutor, call: Callable[[], T]) -> Future[T]:
    """Start a call on a pool, giving the job up when threads can no longer start.

    Developer note: a pool refuses calls once the interpreter is shutting down. That is not the
    job's failure, so it ends like a lost lease: the job stays running and is recovered later.

    Args:
        pool: The pool to run on.
        call: The call, taking no arguments.

    Returns:
        The call's future.

    Raises:
        LeaseLost: The pool cannot start another call.
    """
    try:
        return pool.submit(call)
    except RuntimeError as error:
        logger.warning("pool refused a call, giving the job up: %s", error)
        raise LeaseLost from error


def run_all[T](calls: Sequence[Callable[[], T]], workers: int) -> list[T]:
    """Run calls on a thread pool and return their results in the calls' order.

    Developer note: the first failure is re-raised as soon as it happens and calls that have
    not started are cancelled, so a job that will fail anyway stops paying for more AI calls.
    Calls already running finish in the background; their results are dropped.

    Args:
        calls: The calls, each taking no arguments.
        workers: The most calls that run at once.

    Returns:
        Each call's result, in the order of ``calls``.

    Raises:
        Exception: The first exception any call raised.
        LeaseLost: The process is shutting down.
    """
    pool = ThreadPoolExecutor(max_workers=workers)
    try:
        futures = [start(pool, call) for call in calls]
        done, _ = wait(futures, return_when=FIRST_EXCEPTION)
        for future in futures:
            error = future.exception() if future in done else None
            if error is not None:
                raise error
        return [future.result() for future in futures]
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def with_client[T](ctx: Context, call: Callable[[AIClient], T]) -> Callable[[], T]:
    """Wrap an AI call so it opens and closes its own client, safe to run on another thread.

    Args:
        ctx: Pipeline execution context; supplies the client factory.
        call: The work to do with an open client.

    Returns:
        A no-argument call for ``run_all``.
    """

    def run() -> T:
        """Open a client, run the call, and always close the client."""
        ai = ctx.make_ai()
        try:
            return call(ai)
        finally:
            ai.close()

    return run
