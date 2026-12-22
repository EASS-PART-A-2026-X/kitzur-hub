"""Stop hook: Claude may not end a turn that leaves the working tree failing the fast checks.

Runs ``scripts/check_all.sh fast`` (lint, types and repo checks of every service, no test suites)
when the tree has uncommitted changes. On failure it exits 2, so Claude keeps working with the
failure list instead of reporting "done". Loop guard: when Claude was already sent back once
(``stop_hook_active``) and the failures are exactly the same, it may stop, and the message tells
it to report the failing checks to the owner instead of claiming success.

The tree is the one the session works in (the payload's ``cwd``), which may be a linked worktree.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

from checkout import checkout_of, git_path

BLOCK = 2
TAIL_LINES = 60
LAST_FAILURE = "claude-stop-last-failure"
FAILED_MARKER = "FAILED ("


def tree_changed(root: Path) -> bool:
    """Return True when git shows uncommitted or untracked changes.

    Args:
        root: The checkout to look at.

    Returns:
        Whether there is anything this turn could have broken.
    """
    status = subprocess.run(
        ["git", "status", "--porcelain"], cwd=root, capture_output=True, text=True, check=False
    )
    return bool(status.stdout.strip())


def main() -> int:
    """Run the fast checks and decide whether Claude may stop.

    Returns:
        0 to allow stopping, 2 to send Claude back with the failures.
    """
    payload = json.load(sys.stdin)
    root = checkout_of(Path(payload.get("cwd", "")))
    if not tree_changed(root):
        return 0
    # Asked from git: in a linked worktree `.git` is a file, not a folder.
    last_failure = Path(git_path(root, "--git-path", LAST_FAILURE))
    result = subprocess.run(
        ["scripts/check_all.sh", "fast"],
        cwd=root,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    if result.returncode == 0:
        last_failure.unlink(missing_ok=True)
        return 0
    output = result.stdout
    summary = output[output.rfind(FAILED_MARKER) :] if FAILED_MARKER in output else output
    digest = hashlib.sha256(summary.encode()).hexdigest()
    repeated = last_failure.is_file() and last_failure.read_text() == digest
    last_failure.write_text(digest)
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
