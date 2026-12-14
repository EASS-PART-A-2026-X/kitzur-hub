"""Read and update the stage tracker in docs/progress.json.

Usage:
    python scripts/progress.py                 # all stages, one line each
    python scripts/progress.py next            # the first stage that is not done
    python scripts/progress.py sync            # rewrite the views after a hand edit
    python scripts/progress.py 3.2 in_progress --agent claude
    python scripts/progress.py 3.2 done --note "Summary agent, 14 tests"

Every save also refreshes the views of the tracker: the data block in docs/progress.html
(and in the local docs/guide.html when present) and the progress line in README.md.
"""

import argparse
import datetime as dt
import json
import re
import sys
from enum import StrEnum
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
TRACKER = DOCS / "progress.json"
README = ROOT / "README.md"
PAGES = (DOCS / "progress.html", DOCS / "guide.html")
DATA_BLOCK = re.compile(
    r'(<script type="application/json" id="progress">\n)(.*?)(\n</script>)', re.DOTALL
)
README_BLOCK = re.compile(r"(<!-- progress:start -->\n)(.*?)(\n<!-- progress:end -->)", re.DOTALL)


class Status(StrEnum):
    """A stage's state in the tracker."""

    TODO = "todo"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    BLOCKED = "blocked"


STATUSES = tuple(Status)
# Commands accepted in place of a stage id.
NEXT_COMMAND = "next"
SYNC_COMMAND = "sync"


def replace_block(path: Path, block: re.Pattern, body: str) -> None:
    """Replace the marked block in a file, if the file exists.

    Args:
        path: File to update.
        block: Pattern with three groups: opening marker, content, closing marker.
        body: New content.
    """
    if path.exists():
        text = path.read_text(encoding="utf-8")
        path.write_text(
            block.sub(lambda m: m.group(1) + body + m.group(3), text, count=1), encoding="utf-8"
        )


def summary(stages: list[dict]) -> str:
    """Build the README progress line: a percent badge, stages done per phase, the next stage.

    Args:
        stages: Stage entries.

    Returns:
        One Markdown line.
    """
    done = sum(s["status"] == Status.DONE for s in stages)
    pct = round(100 * done / len(stages)) if stages else 0
    badge = f"![progress](https://img.shields.io/badge/progress-{pct}%25%20%28{done}%2F{len(stages)}%29-2f9e44)"
    phases = dict.fromkeys(s["phase"] for s in stages)
    per_phase = " · ".join(
        f"{p} {sum(s['status'] == Status.DONE for s in stages if s['phase'] == p)}"
        f"/{sum(s['phase'] == p for s in stages)}"
        for p in phases
    )
    current = next((s for s in stages if s["status"] == Status.IN_PROGRESS), None) or next(
        (s for s in stages if s["status"] != Status.DONE), None
    )
    now = f" · {'now' if current and current['status'] == Status.IN_PROGRESS else 'next'}: "
    now += f"{current['id']} {current['title']}" if current else "all done"
    return f"[{badge}](docs/progress.html) {per_phase}{now}"


def save(data: dict) -> None:
    """Write the tracker and refresh every view of it.

    Args:
        data: Tracker object.
    """
    body = json.dumps(data, indent=1, ensure_ascii=False)
    TRACKER.write_text(body + "\n", encoding="utf-8")
    for page in PAGES:
        replace_block(page, DATA_BLOCK, body)
    replace_block(README, README_BLOCK, summary(data["stages"]))


def line(stage: dict) -> str:
    """Format one stage for the terminal.

    Args:
        stage: Stage entry.

    Returns:
        A single line: id, status, agent, title.
    """
    return f"{stage['id']:<5} {stage['status']:<12} {stage['agent']:<7} {stage['title']}"


def main() -> None:
    """Print the tracker, print the next stage, or update one stage."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", nargs="?", help="stage id, 'next' or 'sync'")
    parser.add_argument("status", nargs="?", choices=STATUSES)
    parser.add_argument("--agent")
    parser.add_argument("--note")
    args = parser.parse_args()

    data = json.loads(TRACKER.read_text(encoding="utf-8"))
    stages = data["stages"]
    if args.stage is None:
        print("\n".join(line(s) for s in stages))
        return
    if args.stage == NEXT_COMMAND:
        pending = next((s for s in stages if s["status"] != Status.DONE), None)
        print(line(pending) if pending else "all stages done")
        return
    if args.stage == SYNC_COMMAND:
        save(data)
        return

    stage = next((s for s in stages if s["id"] == args.stage), None)
    if stage is None:
        sys.exit(f"unknown stage {args.stage}")
    if args.status:
        stage["status"] = args.status
    if args.agent is not None:
        stage["agent"] = args.agent
    if args.note is not None:
        stage["note"] = args.note
    data["updated"] = dt.date.today().isoformat()
    save(data)
    print(line(stage))


if __name__ == "__main__":
    main()
