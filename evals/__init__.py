"""Kitzur Hub evals: replay or record AI outputs through the real backend pipelines and score them.

Importing the package puts ``backend/`` on ``sys.path``, so ``app.*`` resolves the same way when
run as ``uv run --project backend python -m evals`` from the repository root and under pytest.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"


def _use_backend() -> None:
    """Make the backend's ``app`` package importable without installing it."""
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))


_use_backend()
