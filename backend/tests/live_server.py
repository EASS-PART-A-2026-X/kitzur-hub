"""Run the app the way the Docker image does: a real Uvicorn process, on a Unix socket.

Developer note: the in-process ``TestClient`` has no connections, thread pool pressure or signals,
which is what the load and shutdown tests are about. A Unix socket keeps the network guard on.
"""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from collections.abc import AsyncGenerator, Iterator
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import httpx

from app.settings import SQLITE_FILE_PREFIX

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile"
START_SECONDS = 30.0
REAL_APP = "app.main:app"


def server_flags() -> list[str]:
    """Return the Uvicorn flags of the image's ``CMD``, without its address."""
    line = next(x for x in DOCKERFILE.read_text().splitlines() if x.startswith("CMD "))
    server, app, *flags = json.loads(line.removeprefix("CMD "))
    assert (server, app) == ("uvicorn", REAL_APP)
    pairs = zip(flags[::2], flags[1::2], strict=True)
    return [
        part for flag, value in pairs if flag not in ("--host", "--port") for part in (flag, value)
    ]


def upload_signal(db_url: str) -> Path:
    """Return the file ``tests.upload_signal_app`` creates once an upload starts writing."""
    return Path(db_url.removeprefix(SQLITE_FILE_PREFIX) + ".upload-writing")


def connect(path: Path) -> httpx.AsyncClient:
    """Open a client with no connection limit of its own."""
    limits = httpx.Limits(max_connections=None)
    transport = httpx.AsyncHTTPTransport(uds=str(path), limits=limits)
    return httpx.AsyncClient(transport=transport, base_url="http://app", timeout=15.0)


@asynccontextmanager
async def open_stream(
    client: httpx.AsyncClient, job_id: int, last_event_id: int = 0
) -> AsyncGenerator[AsyncGenerator[str]]:
    """Follow a job's events, keeping the connection open until the block ends.

    Developer note: httpx closes the connection as soon as its line iterator is dropped, so
    the iterator is held here and closed here.

    Args:
        client: Client from ``connect``.
        job_id: Job to follow.
        last_event_id: Sent as ``Last-Event-ID``.

    Yields:
        The stream's messages, one block of lines each.
    """

    async def messages(response: httpx.Response) -> AsyncGenerator[str]:
        """Group the lines up to each blank one."""
        block: list[str] = []
        lines = response.aiter_lines()
        async for line in lines:
            if line:
                block.append(line)
            else:
                yield "\n".join(block)
                block = []

    headers = {"Last-Event-ID": str(last_event_id)}
    async with client.stream("GET", f"/jobs/{job_id}/events", headers=headers) as response:
        stream = messages(response)
        try:
            yield stream
        finally:
            await stream.aclose()


@contextmanager
def live_server(
    db_url: str, app: str = REAL_APP, flags: list[str] | None = None
) -> Iterator[tuple[subprocess.Popen[bytes], Path]]:
    """Start a server process, wait until it answers, and kill it at the end.

    Args:
        db_url: Database the server opens.
        app: Import path of the app to serve.
        flags: Uvicorn flags; the image's own when omitted.

    Yields:
        The process and its socket path.
    """
    # A pytest tmp_path is longer than the 104 bytes macOS allows for a socket path.
    with tempfile.TemporaryDirectory(dir="/tmp", prefix="kitzur-") as folder:
        path = Path(folder) / "app.sock"
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", app, "--uds", str(path), "--no-access-log"]
            + (server_flags() if flags is None else flags),
            cwd=DOCKERFILE.parent,
            env={**os.environ, "DATABASE_URL": db_url},
        )
        try:
            _wait_until_listening(process, path)
            yield process, path
        finally:
            process.kill()
            process.wait()


def _wait_until_listening(process: subprocess.Popen[bytes], path: Path) -> None:
    """Wait for the socket, which Uvicorn opens once the app's startup is complete."""
    deadline = time.monotonic() + START_SECONDS
    while time.monotonic() < deadline:
        assert process.poll() is None, "the server exited while starting"
        with socket.socket(socket.AF_UNIX) as probe:
            if probe.connect_ex(str(path)) == 0:
                return
        time.sleep(0.05)
    raise AssertionError("the server did not start")
