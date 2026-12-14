"""Stop hook: Claude may not end a turn that leaves the working tree failing the fast checks.

Runs ``scripts/check_all.sh fast`` (lint, types and repo checks of every service, no test suites)
when the tree has uncommitted changes. On failure it exits 2, so Claude keeps working with the
failure list instead of reporting "done". Loop guard: when Claude was already sent back once
(``stop_hook_active``) and the failures are exactly the same, it may stop, and the message tells
it to report the failing checks to the owner instead of claiming success.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BLOCK = 2
TAIL_LINES = 60
LAST_FAILURE = ROOT / ".git" / "claude-stop-last-failure"
FAILED_MARKER = "FAILED ("


def tree_changed() -> bool:
    """Return True when git shows uncommitted or untracked changes.

    Returns:
        Whether there is anything this turn could have broken.
    """
    status = subprocess.run(
        ["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True, check=False
    )
    return bool(status.stdout.strip())


def main() -> int:
    """Run the fast checks and decide whether Claude may stop.

    Returns:
        0 to allow stopping, 2 to send Claude back with the failures.
    """
    payload = json.load(sys.stdin)
    if not tree_changed():
        return 0
    result = subprocess.run(
        ["scripts/check_all.sh", "fast"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    if result.returncode == 0:
        LAST_FAILURE.unlink(missing_ok=True)
        return 0
    output = result.stdout
    summary = output[output.rfind(FAILED_MARKER) :] if FAILED_MARKER in output else output
    digest = hashlib.sha256(summary.encode()).hexdigest()
    repeated = LAST_FAILURE.is_file() and LAST_FAILURE.read_text() == digest
    LAST_FAILURE.write_text(digest)
    tail = "\n".join(output.splitlines()[-TAIL_LINES:])
    if payload.get("stop_hook_active") and repeated:
        print(
            "Checks still fail and nothing changed. Do not call the work done: tell the owner "
            f"which checks fail and why.\n{summary}",
            file=sys.stderr,
        )
        return 0
    print(f"scripts/check_all.sh fast fails. Fix these before finishing:\n{tail}", file=sys.stderr)
    return BLOCK


if __name__ == "__main__":
    sys.exit(main())
