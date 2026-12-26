"""The files the repository checks read: one Git listing shared by every check script."""

import subprocess
from pathlib import Path


def repo_files(root: Path) -> list[str]:
    """List tracked and untracked (not ignored) files that exist on disk.

    Args:
        root: Repository root.

    Returns:
        Paths relative to the root. A deleted file Git still lists is left out, and ``-z`` keeps
        a Hebrew file name readable instead of quoted.
    """
    command = ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    out = subprocess.run(command, capture_output=True, text=True, check=True, cwd=root).stdout
    return [path for path in out.split("\0") if path and (root / path).is_file()]
