"""The network ban of hard rule 6 covers the tests of ``scripts/`` and Playwright ``request``."""

import re
import socket
from pathlib import Path

import pytest
from pytest_socket import SocketBlockedError

ROOT = Path(__file__).resolve().parents[2]
EXTERNAL_REQUEST = re.compile(r"\brequest\.(?:get|post|put|patch|delete|fetch)\(\s*['\"`]https?://")


# pytest-socket also warns, which the "warnings are errors" setting would raise first.
@pytest.mark.filterwarnings("ignore:A test tried to use socket")
def test_socket_is_refused() -> None:
    """A test that opens a network socket fails before any packet leaves."""
    with pytest.raises(SocketBlockedError):
        socket.socket(socket.AF_INET)


def test_playwright_request_uses_relative_urls_only() -> None:
    """Playwright ``request`` calls must stay on local relative paths, never external URLs."""
    e2e_dir = ROOT / "frontend" / "e2e"
    offenders = [
        path.name
        for path in sorted(e2e_dir.glob("*.ts"))
        if EXTERNAL_REQUEST.search(path.read_text(encoding="utf-8"))
    ]
    assert offenders == []
