"""The parallel runner of ``scripts/check_all.sh``, taken out of the script and run alone."""

import re
import subprocess
from pathlib import Path

CHECK_ALL = Path(__file__).resolve().parents[1] / "check_all.sh"
RUNNER = re.compile(r"^run_parallel\(\) \{.*?^\}", re.MULTILINE | re.DOTALL)
SECTIONS = """
set -uo pipefail
FAILED=()
passes() { echo fine; }
reports() { FAILED+=("reports: a step"); }
crashes() { echo "$NEVER_SET"; }
"""


def test_a_crashed_section_fails_the_run() -> None:
    """A section that dies before listing a failure is a failure; one that listed its own is not."""
    runner = RUNNER.search(CHECK_ALL.read_text())
    assert runner is not None
    script = f"{SECTIONS}{runner[0]}\nrun_parallel passes reports crashes\n"
    script += "printf 'FAILED %s\\n' \"${FAILED[@]}\"\n"

    result = subprocess.run(["bash", "-c", script], capture_output=True, text=True, check=False)

    failed = [line for line in result.stdout.splitlines() if line.startswith("FAILED")]
    assert failed[0] == "FAILED reports: a step"
    assert failed[1].startswith("FAILED crashes: stopped before its last step")
    assert len(failed) == 2
