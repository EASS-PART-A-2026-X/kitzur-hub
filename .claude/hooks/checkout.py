"""Which checkout a hook must check: shared by the Stop and edit hooks.

Claude Code may start a hook from the main checkout while the session works in a linked worktree,
so the hook file's own location does not say which tree changed.
"""

import subprocess
from pathlib import Path

OWN_CHECKOUT = Path(__file__).resolve().parents[2]


def git_path(folder: Path, *args: str) -> str:
    """Ask ``git rev-parse`` for one absolute path.

    Args:
        folder: Where to ask from.
        args: The ``rev-parse`` options that name the path.

    Returns:
        The path, or empty when the folder is missing or in no repository.
    """
    command = ["git", "-C", str(folder), "rev-parse", "--path-format=absolute", *args]
    return subprocess.run(command, capture_output=True, text=True, check=False).stdout.strip()


def checkout_of(folder: Path) -> Path:
    """Find the checkout of this repository that holds a folder.

    Args:
        folder: The session's folder, or an edited file's.

    Returns:
        Its worktree root, or the hook's own checkout when the folder is not in this repository.
    """
    shared = "--git-common-dir"
    if git_path(folder, shared) != git_path(OWN_CHECKOUT, shared):
        return OWN_CHECKOUT
    return Path(git_path(folder, "--show-toplevel") or OWN_CHECKOUT)
