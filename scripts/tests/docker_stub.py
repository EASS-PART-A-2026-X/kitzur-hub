"""A stand-in for ``docker compose``: the volume is a folder and containers are processes.

``STUB_DATA`` is the folder mounted at ``/app/data``, ``STUB_BACKEND`` the code at
``/app/backend``, and ``STUB_STATE`` a file holding ``up`` or ``down``. ``STUB_LOG`` records every
command, and ``STUB_FAIL`` names the one that fails: ``run 2`` is the second ``run``.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

VOLUME = "/app/data"
UP, DOWN = "up", "down"


def main(args: list[str]) -> int:
    """Run one ``docker compose`` command.

    Args:
        args: The arguments after ``docker``.

    Returns:
        The exit code Docker would give.
    """
    data, state = os.environ["STUB_DATA"], Path(os.environ["STUB_STATE"])
    command, rest = args[1], [item.replace(VOLUME, data) for item in args[2:]]
    log = Path(os.environ["STUB_LOG"])
    with log.open("a") as file:
        file.write(f"{command}\n")
    if f"{command} {log.read_text().split().count(command)}" == os.environ["STUB_FAIL"]:
        print(f"stub: {command} failed", file=sys.stderr)
        return 1
    running = state.read_text() == UP
    if command == "stop":
        state.write_text(DOWN)
        return 0
    if command in {"start", "up"}:
        state.write_text(UP)
        return 0
    if command == "cp":
        shutil.copyfile(rest[0].removeprefix("backend:"), rest[1])
        return 0
    if command == "exec":
        if not running:
            print('service "backend" is not running', file=sys.stderr)
            return 1
        program = rest[rest.index("backend") + 1 :]
        if "urllib.request" in " ".join(program):
            return 0
    else:
        program = [rest[rest.index("--entrypoint") + 1], *rest[rest.index("backend") + 1 :]]
    program[0] = sys.executable if program[0] == "python" else program[0]
    return subprocess.run(program, cwd=os.environ["STUB_BACKEND"], check=False).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
