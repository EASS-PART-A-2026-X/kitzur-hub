"""The drill stack's Docker Compose project, driven from outside the app."""

import os
import subprocess
from collections.abc import Mapping
from pathlib import Path

from drills.config import BACKUP_SCRIPT, PROJECT, Service

ROOT = Path(__file__).resolve().parent.parent.parent
RESTART_COUNT_FORMAT = "{{.RestartCount}}"
PID_ONE = "1"
SAFETY_NOTE = "Saved the current database to"
"""The backup script's line naming the safety copy it makes before a restore."""
COMMAND_TIMEOUT_SECONDS = 1200
"""A first ``up --build`` builds three images; anything slower than this is stuck."""


class ComposeError(RuntimeError):
    """A Docker command failed."""


class Compose:
    """Run ``docker compose -p kitzur-drills`` commands against the repo's ``compose.yaml``."""

    def __init__(self, env: Mapping[str, str]) -> None:
        """Bind the project to its base settings.

        Args:
            env: Settings every command passes to Compose (ports, AI model, delays).
        """
        self.env = dict(env)

    def _run(self, *args: str, extra: Mapping[str, str] | None = None) -> str:
        """Run one command from the repo root and return its output.

        Args:
            *args: Command and arguments.
            extra: Settings added on top of the base ones for this command.

        Returns:
            Standard output.

        Raises:
            ComposeError: The command failed; the message ends with its last error line.
        """
        env = {**os.environ, **self.env, **(extra or {})}
        try:
            done = subprocess.run(
                args,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                check=False,
                timeout=COMMAND_TIMEOUT_SECONDS,
            )
        except subprocess.TimeoutExpired as error:
            raise ComposeError(f"{' '.join(args[:4])}... timed out") from error
        if done.returncode != 0:
            last = (done.stderr.strip().splitlines() or ["no output"])[-1]
            raise ComposeError(f"{' '.join(args[:4])}... exited {done.returncode}: {last}")
        return done.stdout

    def _compose(self, *args: str, extra: Mapping[str, str] | None = None) -> str:
        """Run a ``docker compose`` subcommand on the drill project."""
        return self._run("docker", "compose", "-p", PROJECT, *args, extra=extra)

    def up(self, extra: Mapping[str, str] | None = None) -> None:
        """Build and start the stack, recreating services whose settings changed, and wait.

        Args:
            extra: Settings added for this start (for example a tiny queue).
        """
        self._compose("up", "--build", "--detach", "--wait", extra=extra)

    def stop(self, service: Service) -> None:
        """Stop one service (a manual stop: Docker does not restart it)."""
        self._compose("stop", service)

    def start(self, service: Service) -> None:
        """Start one stopped service."""
        self._compose("start", service)

    def crash(self, service: Service) -> None:
        """Make the service's main process exit from inside, so Docker's restart policy applies.

        Developer note: ``docker kill`` and ``docker stop`` count as manual stops and are never
        restarted, and PID 1 ignores ``SIGKILL`` sent from inside its own namespace. ``SIGTERM``
        makes the server exit, and Docker brings the container back by itself. The image has no
        ``kill`` program, so the shell's built-in sends the signal.

        Args:
            service: The service to crash.
        """
        self._compose("exec", "-T", service, "sh", "-c", f"kill -TERM {PID_ONE}")

    def restart_count(self, service: Service) -> int:
        """Return how many times Docker restarted the service's container."""
        container = self._compose("ps", "-q", service).strip()
        return int(self._run("docker", "inspect", "-f", RESTART_COUNT_FORMAT, container).strip())

    def down(self, *, volumes: bool = False) -> None:
        """Remove the drill stack, and its volume when asked."""
        self._compose("down", *(["-v"] if volumes else []))

    def backup(self) -> str:
        """Back up the drill stack's database with the real backup script.

        Returns:
            The backup file path the script printed.
        """
        out = self._run("bash", BACKUP_SCRIPT, "backup", extra={"COMPOSE_PROJECT_NAME": PROJECT})
        return out.strip().splitlines()[-1]

    def restore(self, path: str) -> str:
        """Restore a backup into the drill stack with the real backup script, without asking.

        Returns:
            The safety copy of the replaced database that the script saved first.
        """
        out = self._run(
            "bash",
            BACKUP_SCRIPT,
            "restore",
            path,
            extra={"COMPOSE_PROJECT_NAME": PROJECT, "ASSUME_YES": "1"},
        )
        saved = [line for line in out.splitlines() if line.startswith(SAFETY_NOTE)]
        return saved[-1].removeprefix(SAFETY_NOTE).strip() if saved else ""
