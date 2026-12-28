"""Drift tests for tool configuration that lives in more than one place (Code standard 3)."""

import json
import re
import sys
import tomllib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_file_length

ROOT = Path(__file__).resolve().parents[2]
SERVICES = ("backend", "ai-service", "contracts")
CI = ROOT / ".github" / "workflows" / "ci.yml"
WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.yml"))
CHECK_ALL = "scripts/check_all.sh"
# Setup commands CI may run besides check_all.sh; anything else would be a second check list.
CI_SETUP = frozenset({"uv sync --locked", "npm ci && npx playwright install --with-deps chromium"})
BIOME = ROOT / "frontend" / "biome.json"
EXCLUDE = "!"


def ruff_lint(service: str) -> dict[str, object]:
    """Read one project's ``[tool.ruff]`` table.

    Args:
        service: Project folder.

    Returns:
        The table.
    """
    data = tomllib.loads((ROOT / service / "pyproject.toml").read_text())
    return data["tool"]["ruff"]


def locked_version(service: str, package: str) -> str:
    """Read a package's locked version from a project's ``uv.lock``.

    Args:
        service: Project folder.
        package: Package name.

    Returns:
        The version string.
    """
    lock = tomllib.loads((ROOT / service / "uv.lock").read_text())
    return next(p["version"] for p in lock["package"] if p["name"] == package)


def test_ruff_rules_match_across_services() -> None:
    """All three Python projects lint with the same rules, so a rule cannot be on in only one."""
    first, *rest = (ruff_lint(service) for service in SERVICES)
    for other in rest:
        assert other == first


def test_ruff_version_matches_across_services() -> None:
    """The same rules mean the same thing only on the same Ruff version."""
    versions = {service: locked_version(service, "ruff") for service in SERVICES}
    assert len(set(versions.values())) == 1, versions


def test_ci_runs_only_check_all() -> None:
    """Every CI step is either setup or ``scripts/check_all.sh <section>``: one list of checks."""
    for workflow in WORKFLOWS:
        runs = re.findall(
            r"^[ \t]*(?:-[ \t]*)?run:[ \t]*(\S.*)$", workflow.read_text(), flags=re.MULTILINE
        )
        assert runs, workflow.name
        for command in runs:
            assert command.startswith(CHECK_ALL) or command in CI_SETUP, command


def test_required_frontend_check_waits_for_every_part() -> None:
    """Main requires the ``frontend`` job, so it must run even after a failure and see each part."""
    job = CI.read_text().split("\n  frontend:\n")[1].split("\n\n")[0]
    assert "needs: [frontend-static, frontend-tests]" in job
    assert "if: always()" in job
    assert f"run: {CHECK_ALL} jobs-passed ${{{{ join(needs.*.result, ' ') }}}}" in job


def test_ci_on_main_is_never_cancelled() -> None:
    """Each commit on main has its own concurrency group; a PR has one, so a new push cancels."""
    group = "ci-${{ github.ref == 'refs/heads/main' && github.sha || github.ref }}"
    assert f"group: {group}\n  cancel-in-progress: true\n" in CI.read_text()


def test_ci_has_no_unpinned_tools() -> None:
    """``uvx``/``pipx run``/``npx pkg@latest`` fetch whatever is newest; tools come from locks."""
    for workflow in WORKFLOWS:
        assert not re.search(r"\buvx\b|pipx run|pip install|@latest", workflow.read_text())


def test_ci_actions_are_pinned_to_a_commit() -> None:
    """A tag can be moved to other code; a full commit SHA cannot. The tag stays as a comment."""
    for workflow in WORKFLOWS:
        for used in re.findall(r"uses:[ \t]*(\S.*)$", workflow.read_text(), flags=re.MULTILINE):
            assert re.fullmatch(r"[\w./-]+@[0-9a-f]{40} # v[\d.]+", used), used


def test_node_version_is_one_number() -> None:
    """CI reads ``frontend/.nvmrc``, and the Docker build uses the same Node major."""
    want = (ROOT / "frontend" / ".nvmrc").read_text().strip()
    assert "node-version-file: frontend/.nvmrc" in CI.read_text()
    assert "node-version:" not in CI.read_text()
    dockerfile = (ROOT / "frontend" / "Dockerfile").read_text()
    assert re.findall(r"^FROM node:(\d+)", dockerfile, flags=re.MULTILINE) == [want]


def test_generated_files_are_skipped_by_every_tool() -> None:
    """A generated file skipped by the length check is also unlinted by Biome, and vice versa."""
    config = json.loads(BIOME.read_text())
    excluded = {
        Path(entry.removeprefix(EXCLUDE)).parts
        for entry in config["files"]["includes"]
        if entry.startswith(EXCLUDE) and entry.endswith((".ts", ".tsx"))
    }
    unlinted = {
        Path(path).parts
        for override in config.get("overrides", [])
        if override.get("linter", {}).get("enabled") is False
        for path in override["includes"]
    }
    assert excluded | unlinted == set(check_file_length.GENERATED)
