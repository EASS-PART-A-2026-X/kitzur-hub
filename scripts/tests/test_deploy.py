"""deploy/azure/deploy.sh against stub ``gh``, ``ssh`` and ``curl``: what runs and what stops it."""

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "deploy" / "azure" / "deploy.sh"
SHA, NEWER_SHA = "a" * 40, "b" * 40
GREEN, RED, RUNNING = "completed success", "completed failure", "in_progress null"
VM, SYNC, SITE = "vm", "sync", "site"
GH_STUB = """#!/bin/sh
case "$*" in
  "repo sync"*) echo sync >> "$STUB_LOG" ;;
  "run list"*) echo "$STUB_CI" ;;
  *check-runs*) echo "$STUB_PAGES" ;;
  *kitzur-hub-fork/commits/main*) echo "$STUB_FORK_SHA" ;;
  *commits/main*) echo "$STUB_SHA" ;;
  *) echo "unexpected gh call: $*" >&2; exit 1 ;;
esac
"""
SSH_STUB = '#!/bin/sh\ncat > /dev/null\necho vm >> "$STUB_LOG"\nexit "$STUB_SSH_EXIT"\n'
CURL_STUB = '#!/bin/sh\necho site >> "$STUB_LOG"\nexit "$STUB_CURL_EXIT"\n'


def deploy(root: Path, **stubs: str) -> tuple[subprocess.CompletedProcess[str], list[str]]:
    """Run the script with stubs on its PATH.

    Args:
        root: Folder for the stubs and their log.
        stubs: ``STUB_*`` values that replace the ones of a good deploy.

    Returns:
        The finished process, and the steps that ran in order.
    """
    log = root / "log"
    log.touch()
    for name, body in (("gh", GH_STUB), ("ssh", SSH_STUB), ("curl", CURL_STUB)):
        stub = root / name
        stub.write_text(body)
        stub.chmod(0o755)
    good = {
        "STUB_SHA": SHA,
        "STUB_FORK_SHA": SHA,
        "STUB_CI": GREEN,
        "STUB_PAGES": GREEN,
        "STUB_SSH_EXIT": "0",
        "STUB_CURL_EXIT": "0",
    }
    env = {
        **os.environ,
        **good,
        **stubs,
        "PATH": f"{root}:{os.environ['PATH']}",
        "STUB_LOG": str(log),
        "PAGES_POLL_SECONDS": "0",
    }
    done = subprocess.run(
        ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=False
    )
    return done, log.read_text().split()


def test_deploy_updates_the_vm_before_the_frontend(tmp_path: Path) -> None:
    """A good deploy updates the backend, then the fork, then checks the site."""
    done, steps = deploy(tmp_path)

    assert done.returncode == 0, done.stderr
    assert steps == [VM, SYNC, SITE]
    assert f"Deployed {SHA[:7]}" in done.stdout


@pytest.mark.parametrize(
    ("stubs", "steps", "reason"),
    [
        ({"STUB_CI": RED}, [], "is not green"),
        ({"STUB_CI": RUNNING}, [], "is not green"),
        ({"STUB_CI": ""}, [], "no run"),
        ({"STUB_SSH_EXIT": "1"}, [VM], "the frontend was not changed"),
        ({"STUB_FORK_SHA": NEWER_SHA}, [VM, SYNC], "Run this again"),
        ({"STUB_PAGES": RED}, [VM, SYNC], "Pages build is not green"),
        ({"STUB_PAGES": ""}, [VM, SYNC], "no build"),
        ({"STUB_CURL_EXIT": "22"}, [VM, SYNC, SITE], "Check PROXY_SECRET"),
    ],
)
def test_deploy_stops_at_the_first_problem(
    tmp_path: Path, stubs: dict[str, str], steps: list[str], reason: str
) -> None:
    """Each failure exits non-zero, says why, and runs no later step."""
    done, ran = deploy(tmp_path, **stubs)

    assert done.returncode != 0
    assert ran == steps
    assert reason in done.stderr
    assert "Deployed" not in done.stdout
