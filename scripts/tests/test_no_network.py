"""The network ban of hard rule 6 covers the tests of ``scripts/``, however they are run."""

import socket

import pytest
from pytest_socket import SocketBlockedError


# pytest-socket also warns, which the "warnings are errors" setting would raise first.
@pytest.mark.filterwarnings("ignore:A test tried to use socket")
def test_socket_is_refused() -> None:
    """A test that opens a network socket fails before any packet leaves."""
    with pytest.raises(SocketBlockedError):
        socket.socket(socket.AF_INET)
