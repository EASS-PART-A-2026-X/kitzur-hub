"""Fail if any tracked text file contains an em dash.

(I hate em dashes, this is a project hard rule.)
"""

import sys
from pathlib import Path

from repo_files import repo_files

ROOT = Path(__file__).resolve().parent.parent
EM_DASH = chr(0x2014)  # written as a code point so this file passes its own check


def main() -> None:
    """Print every offending line and exit non-zero if any is found."""
    hits = 0
    for path in (ROOT / rel for rel in repo_files(ROOT)):
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # binary file
        for number, line in enumerate(text.splitlines(), start=1):
            if EM_DASH in line:
                print(f"{path.relative_to(ROOT)}:{number}: {line.strip()}")
                hits += 1
    sys.exit(1 if hits else 0)


if __name__ == "__main__":
    main()
