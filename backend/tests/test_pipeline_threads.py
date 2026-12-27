"""The shared fixtures close a database only after a job's leftover calls have ended."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

from tests.pipeline_threads import wait_for_pool_threads

STRAY_SECONDS = 0.02
CALL_SECONDS = 0.3


def test_wait_ignores_other_threads_that_end_meanwhile() -> None:
    """A stray thread of an earlier test ending does not hide a call that is still running."""
    stray = threading.Thread(target=time.sleep, args=(STRAY_SECONDS,))
    stray.start()
    pool = ThreadPoolExecutor(max_workers=1)
    call = pool.submit(time.sleep, CALL_SECONDS)
    pool.shutdown(wait=False)

    wait_for_pool_threads()

    assert call.done()
