"""Wait for the threads a pipeline leaves running when its job ends early."""

import threading
import time

# ``ThreadPoolExecutor`` gives its threads this name when a pipeline does not choose one.
POOL_THREAD_PREFIX = "ThreadPoolExecutor"
# Leftover calls end within a second; the rest is room for a busy machine.
POOL_THREADS_WAIT_SECONDS = 10.0


def wait_for_pool_threads() -> None:
    """Wait until every pipeline pool thread has ended.

    Developer note: a call that outlives its test keeps a database connection past the engine's
    disposal, and the garbage collector then reports it as an unclosed database in whichever
    test runs at that moment. The threads are found by name, not by comparing thread counts:
    a thread of an earlier test that ends meanwhile would make the count look settled too soon.

    Raises:
        TimeoutError: A pool thread is still running after the wait.
    """
    deadline = time.monotonic() + POOL_THREADS_WAIT_SECONDS
    for thread in threading.enumerate():
        if not thread.name.startswith(POOL_THREAD_PREFIX):
            continue
        thread.join(max(0.0, deadline - time.monotonic()))
        if thread.is_alive():
            raise TimeoutError(thread.name)
