"""Run the failure drills.

Usage: ``python3 scripts/run_drills.py [--only NAME] [--hold SECONDS] [--keep]``.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from drills.runner import main

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
