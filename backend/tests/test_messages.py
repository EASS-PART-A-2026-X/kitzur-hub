"""HTTP statuses come from ``fastapi.status`` constants, never raw integers."""

import re
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
RAW_STATUS = re.compile(r"status_code=\d|HTTPException\(\s*\d")


def test_no_raw_status_codes() -> None:
    """No module under ``app/`` passes a bare integer as an HTTP status."""
    offenders = [
        f"{path.relative_to(APP)}:{number}"
        for path in sorted(APP.rglob("*.py"))
        for number, text in enumerate(path.read_text().splitlines(), start=1)
        if RAW_STATUS.search(text)
    ]
    assert offenders == []
