"""App state is read in one place, through typed dependencies."""

import re
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1] / "app"
# The module that defines the dependencies, and the factory whose lifespan sets the state.
ALLOWED = {APP_DIR / "state.py", APP_DIR / "main.py"}
# Attribute access on app.state; ``from app.state import ...`` is the module, not a read.
STATE_ACCESS = re.compile(r"\bapp\.state\.\w")


def test_only_state_module_reads_app_state() -> None:
    """Routes and helpers never reach into ``request.app.state`` themselves."""
    offenders = [
        f"{path.relative_to(APP_DIR)}:{number}"
        for path in sorted(APP_DIR.rglob("*.py"))
        if path not in ALLOWED
        for number, text in enumerate(path.read_text().splitlines(), start=1)
        if STATE_ACCESS.search(text)
    ]
    assert offenders == []


def test_main_sets_state_only_in_lifespan() -> None:
    """The factory stores one ``AppState`` and reads nothing back from ``app.state``."""
    source = (APP_DIR / "main.py").read_text().splitlines()
    lines = [line for line in source if STATE_ACCESS.search(line)]
    assert [line.strip() for line in lines] == ["app.state.services = AppState("]
