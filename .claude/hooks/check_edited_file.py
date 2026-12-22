"""PostToolUse hook: lint the file Claude just edited, and make Claude fix it before going on.

Exit code 2 sends stderr back to Claude as a tool error, so a breach is fixed while the file is
still in context instead of being found in review. Runs only the fast, per-file checks:
Ruff and the Python standards script for ``.py``, Biome (rules and GritQL plugins) for frontend
files, the docs reference check for docs, the agent config check for agent instruction files, and
the em dash rule for every text file.
"""

import json
import subprocess
import sys
from pathlib import Path

from checkout import checkout_of

EM_DASH = chr(0x2014)
BLOCK = 2
PY_PROJECTS = {"backend": "backend", "ai-service": "ai-service", "contracts": "contracts"}
# Root scripts are linted with the backend's environment (scripts/ruff.toml extends its config).
SCRIPTS = "scripts"
APP_DIRS = ("backend/app/", "ai-service/app/", "contracts/kitzur_contracts/")
FRONTEND = "frontend"
BIOME_SUFFIXES = (".ts", ".tsx", ".js", ".mjs", ".css", ".json")
DOCS = (
    "README.md",
    "AGENTS.md",
    "backend/AGENTS.md",
    "frontend/AGENTS.md",
    "ai-service/AGENTS.md",
    "backend/README.md",
    "frontend/README.md",
    "ai-service/README.md",
    "docs/plan.md",
)
PY = ".py"
AGENT_FILES = ("AGENTS.md", "CLAUDE.md")
AGENT_DIRS = (".claude/commands/", ".claude/skills/", ".claude/agents/")


def run(cwd: Path, *command: str) -> str:
    """Run a command and return its output when it fails.

    Args:
        cwd: Folder to run in.
        command: Program and arguments.

    Returns:
        Empty on success, else the combined output.
    """
    result = subprocess.run(command, cwd=cwd, capture_output=True, text=True, check=False)
    return "" if result.returncode == 0 else (result.stdout + result.stderr).strip()


def checks_for(root: Path, rel: str) -> list[str]:
    """Run every fast check that applies to one repository file.

    Args:
        root: The checkout that holds the file.
        rel: Path relative to that checkout.

    Returns:
        Failure outputs (empty when clean).
    """
    path = root / rel
    failures: list[str] = []
    top = rel.split("/", 1)[0]
    if rel.endswith(PY) and (top in PY_PROJECTS or top == SCRIPTS):
        project = root / PY_PROJECTS.get(top, "backend")
        failures.append(run(project, "uv", "run", "--quiet", "ruff", "check", str(path)))
        failures.append(
            run(project, "uv", "run", "--quiet", "ruff", "format", "--check", str(path))
        )
        if rel.startswith(APP_DIRS):
            failures.append(run(root, "python3", "scripts/check_python_standards.py", str(path)))
    if top == FRONTEND and rel.endswith(BIOME_SUFFIXES):
        biome = root / FRONTEND / "node_modules" / ".bin" / "biome"
        failures.append(run(root / FRONTEND, str(biome), "check", str(path)))
    if rel in DOCS:
        failures.append(run(root, "python3", "scripts/check_doc_refs.py", rel))
    if rel.rsplit("/", 1)[-1] in AGENT_FILES or rel.startswith(AGENT_DIRS):
        failures.append(run(root, "python3", "scripts/check_agent_config.py"))
    text = path.read_text(encoding="utf-8", errors="ignore") if path.is_file() else ""
    lines = text.splitlines()
    dashes = [f"{rel}:{n}: em dash" for n, line in enumerate(lines, 1) if EM_DASH in line]
    failures.append("\n".join(dashes))
    return [failure for failure in failures if failure]


def main() -> int:
    """Read the hook payload, check the edited file, and block on failure.

    Returns:
        0 when clean or not a repository file, 2 to send the failures back to Claude.
    """
    payload = json.load(sys.stdin)
    file_path = payload.get("tool_input", {}).get("file_path")
    if not file_path:
        return 0
    try:
        path = Path(file_path).resolve()
        root = checkout_of(path.parent)
        rel = path.relative_to(root).as_posix()
    except ValueError:
        return 0
    failures = checks_for(root, rel)
    if not failures:
        return 0
    print(f"{rel} breaks a project check. Fix it now (AGENTS.md Code standards):", file=sys.stderr)
    print("\n\n".join(failures), file=sys.stderr)
    return BLOCK


if __name__ == "__main__":
    sys.exit(main())
