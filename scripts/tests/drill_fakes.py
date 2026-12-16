"""A fake Compose stack and fake HTTP for drill tests: no Docker, no network."""

import sys
from http import HTTPStatus
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from drills.config import BACKEND, FRONTEND, ApiPath, Service
from drills.context import Ctx
from drills.probe import JsonValue, Probe

QUICK = 0.1


class FakeStack:
    """Records every call in a shared log and tracks which services are stopped."""

    def __init__(self, log: list[tuple[str, object]]) -> None:
        """Start with every service running."""
        self.log = log
        self.stopped: set[Service] = set()

    def up(self, extra: dict[str, str] | None = None) -> None:
        """Record a start."""
        self.log.append(("up", extra))
        self.stopped.clear()

    def stop(self, service: Service) -> None:
        """Record a stop and mark the service down."""
        self.log.append(("stop", service))
        self.stopped.add(service)

    def start(self, service: Service) -> None:
        """Record a start and mark the service up."""
        self.log.append(("start", service))
        self.stopped.discard(service)

    def crash(self, service: Service) -> None:
        """Record a crash."""
        self.log.append(("crash", service))

    def restart_count(self, service: Service) -> int:
        """Never restarted."""
        return 0

    def down(self, *, volumes: bool = False) -> None:
        """Record a teardown."""
        self.log.append(("down", volumes))

    def backup(self) -> str:
        """Record a backup."""
        self.log.append(("backup", None))
        return "backups/fake.db"

    def restore(self, path: str) -> str:
        """Record a restore."""
        self.log.append(("restore", path))
        return "backups/fake-safety.db"


class FakeHttp:
    """Answers like the real stack: 503 from the AI check and 502 from nginx while stopped."""

    def __init__(self, stack: FakeStack) -> None:
        """Bind to the fake stack's service states."""
        self.stack = stack

    def get(self, url: str) -> Probe:
        """Answer a GET from the fake services' states."""
        backend_up = Service.BACKEND not in self.stack.stopped
        if url == BACKEND + ApiPath.HEALTH_AI:
            status = HTTPStatus.OK if Service.AI not in self.stack.stopped else 503
            return Probe(status, QUICK, None)
        if url == FRONTEND + ApiPath.API_HEALTH:
            return Probe(HTTPStatus.OK if backend_up else HTTPStatus.BAD_GATEWAY, QUICK, None)
        if url.startswith(FRONTEND):
            return Probe(HTTPStatus.OK, QUICK, None)
        return Probe(HTTPStatus.OK if backend_up else None, QUICK, [])

    def post(self, url: str, payload: JsonValue = None) -> Probe:
        """AI-backed POSTs fail with 503 while the AI service is stopped."""
        if Service.AI in self.stack.stopped:
            return Probe(HTTPStatus.SERVICE_UNAVAILABLE, QUICK, {"detail": "down"})
        return Probe(HTTPStatus.ACCEPTED, QUICK, {"id": 1})

    def count_events(self, url: str, seconds: float) -> int:
        """No events."""
        return 0


def make_ctx(log: list[tuple[str, object]], hold: float = 0.0) -> Ctx:
    """Build a drill context on fakes whose clock advances with every sleep.

    Args:
        log: Shared call log; sleeps are recorded as ``("sleep", seconds)``.
        hold: Demo-mode hold in seconds.

    Returns:
        The context.
    """
    stack = FakeStack(log)
    now = [0.0]

    def sleep(seconds: float) -> None:
        log.append(("sleep", seconds))
        now[0] += seconds

    return Ctx(
        stack=stack, http=FakeHttp(stack), sleep=sleep, clock=lambda: now[0], hold_seconds=hold
    )
