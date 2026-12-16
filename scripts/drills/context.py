"""What every drill gets: the stack, HTTP probes, and injectable time."""

from collections.abc import Callable
from dataclasses import dataclass
from http import HTTPStatus
from typing import NamedTuple, Protocol

from drills.config import BACKEND, FRONTEND, POLL_SECONDS, ApiPath, Service
from drills.probe import Http, Probe


class Stack(Protocol):
    """The Compose operations drills use; tests pass a fake."""

    def up(self, extra: dict[str, str] | None = None) -> None:
        """Start or update the stack."""
        ...

    def stop(self, service: Service) -> None:
        """Stop one service."""
        ...

    def start(self, service: Service) -> None:
        """Start one service."""
        ...

    def crash(self, service: Service) -> None:
        """Crash one service so Docker restarts it."""
        ...

    def restart_count(self, service: Service) -> int:
        """Docker's restart count for one service."""
        ...

    def down(self, *, volumes: bool = False) -> None:
        """Remove the stack."""
        ...

    def backup(self) -> str:
        """Back up the database; return the file path."""
        ...

    def restore(self, path: str) -> str:
        """Restore a backup; return the safety copy of the replaced database."""
        ...


class Outcome(NamedTuple):
    """What a drill saw: whether it matched the prediction, and what was observed."""

    passed: bool
    observed: str


@dataclass
class Ctx:
    """The drill's handles on the world.

    Attributes:
        stack: The Compose project.
        http: HTTP probes.
        sleep: Pause function (a no-op in tests).
        clock: Monotonic seconds.
        hold_seconds: Demo mode: keep each fault in place this long before restoring.
    """

    stack: Stack
    http: Http
    sleep: Callable[[float], None]
    clock: Callable[[], float]
    hold_seconds: float = 0.0

    def api(self, path: str, **ids: int) -> Probe:
        """GET a backend path.

        Args:
            path: An ``ApiPath`` value.
            **ids: Values for ``{id}``.

        Returns:
            The probe result.
        """
        return self.http.get(BACKEND + path.format(**ids))

    def post(self, path: str, payload: dict[str, str] | None = None, **ids: int) -> Probe:
        """POST to a backend path."""
        return self.http.post(BACKEND + path.format(**ids), payload)

    def front(self, path: str) -> Probe:
        """GET a path through the frontend's nginx."""
        return self.http.get(FRONTEND + path)

    def hold(self) -> None:
        """Keep the fault in place for ``hold_seconds`` (demo mode for the video)."""
        if self.hold_seconds > 0:
            self.sleep(self.hold_seconds)

    def wait_for(self, check: Callable[[], bool], timeout: float) -> bool:
        """Poll ``check`` until it is true or ``timeout`` seconds pass.

        Returns:
            Whether the check became true in time.
        """
        deadline = self.clock() + timeout
        while self.clock() < deadline:
            if check():
                return True
            self.sleep(POLL_SECONDS)
        return check()

    def healthy(self) -> bool:
        """Return whether the backend answers its health check."""
        return self.api(ApiPath.HEALTH).status == HTTPStatus.OK


@dataclass(frozen=True)
class Drill:
    """One failure drill.

    Attributes:
        name: Its command-line name.
        prediction: What should happen, stated before it runs.
        run: Break, observe and judge; leaves the fault for ``restore``.
        restore: Put the stack back as it was; runs even when ``run`` fails.
    """

    name: str
    prediction: str
    run: Callable[[Ctx], Outcome]
    restore: Callable[[Ctx], None]
