"""The drills' hand copies of backend values must match the backend (code standard 3)."""

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from app.models.job import JobStatus

from drills import compose, job_drills, service_drills
from drills.config import ApiPath, JobState, Service

ROOT = Path(__file__).resolve().parent.parent.parent


def test_job_states_match_the_backend() -> None:
    """Every job status the drills wait for is a backend ``JobStatus`` with the same value."""
    assert {state.value for state in JobState} == {status.value for status in JobStatus}


def test_services_match_compose() -> None:
    """Every drill service name is a service in ``compose.yaml``."""
    compose = (ROOT / "compose.yaml").read_text()
    for service in Service:
        assert f"\n  {service.value}:\n" in compose


def test_backend_does_not_run_as_pid_one() -> None:
    """As PID 1 the server ignores its own final SIGTERM and outlives Docker's grace period."""
    compose = (ROOT / "compose.yaml").read_text()
    backend = compose.split("\n  backend:\n")[1].split("\n  frontend:\n")[0]
    assert "\n    init: true\n" in backend


OPENAPI = json.loads((ROOT / "frontend" / "openapi.json").read_text())
SCHEMAS = OPENAPI["components"]["schemas"]
FRONTEND_ONLY = {ApiPath.API_HEALTH, ApiPath.HOME}
"""Paths served by nginx in the frontend container, not by the backend."""


def _shape(path: str) -> str:
    """Blank out path parameter names, so ``{id}`` matches ``{job_id}``."""
    return re.sub(r"\{[^}]*\}", "{}", path)


def _fields(*schemas: str) -> set[str]:
    """Return the property names of OpenAPI schemas."""
    return {name for schema in schemas for name in SCHEMAS[schema]["properties"]}


def test_drill_paths_exist_in_the_api() -> None:
    """Every backend path a drill calls is in the backend's OpenAPI schema."""
    api = {_shape(path) for path in OPENAPI["paths"]}
    for path in set(ApiPath) - FRONTEND_ONLY:
        assert _shape(path) in api, path


def test_drill_json_fields_exist_in_the_api() -> None:
    """Every JSON field the drills read or send is a field of the matching backend model."""
    assert job_drills.BOOT_ID in _fields("ServiceHealth")
    assert {
        job_drills.RECOVERED,
        job_drills.QUEUED,
        job_drills.RUNNING,
        job_drills.QUEUE_MAX,
    } <= _fields("JobsHealth")
    assert {job_drills.ID, job_drills.STATUS} <= _fields("AnalyzeLectureJobPublic")
    assert {service_drills.NAME, service_drills.CODE, service_drills.SEMESTER} <= _fields(
        "CourseCreate"
    )


def test_safety_note_matches_the_backup_script() -> None:
    """The drills find the safety copy by the exact line the backup script prints."""
    script = (ROOT / "scripts" / "backup_db.sh").read_text()
    assert f'SAFETY_NOTE="{compose.SAFETY_NOTE}"' in script
