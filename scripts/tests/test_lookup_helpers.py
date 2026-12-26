"""Tests for the token-lean lookup helpers: scripts/where.sh and scripts/api_shape.py."""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import api_shape

ROOT = Path(__file__).resolve().parents[2]
WHERE = ROOT / "scripts" / "where.sh"
# Defined once in the backend queue and raised in a few places: stable across features.
KNOWN_CLASS = "QueueFull"
DEFINITION = "backend/app/queue/errors.py:"
# A name that appears in an eval recording line of many kilobytes.
RECORDED_NAME = "lecture_id"
NOISE_PATH = "evals/recordings/"
# Built at run time, so this file does not contain the name it searches for.
MISSING_NAME = "_".join(("kh", "where", "missing", "name"))
LINE_CHARS = 160
USAGE_EXIT = 2


def where(*args: str) -> subprocess.CompletedProcess[str]:
    """Run where.sh with the given arguments.

    Args:
        args: Names to look up.

    Returns:
        Completed process result.
    """
    return subprocess.run([str(WHERE), *args], capture_output=True, text=True, check=False)


def test_where_puts_the_definition_first() -> None:
    """The line that defines a class comes right after the summary line."""
    lines = where(KNOWN_CLASS).stdout.splitlines()
    assert lines[0].startswith(f"== {KNOWN_CLASS}:")
    assert lines[1].startswith(DEFINITION)


def test_where_skips_recordings_and_cuts_long_lines() -> None:
    """Recorded model replies never show, and no hit line is longer than the cut."""
    output = where(RECORDED_NAME).stdout
    assert NOISE_PATH not in output
    assert max(len(line) for line in output.splitlines()) <= LINE_CHARS


def test_where_goes_on_after_a_name_with_too_many_hits() -> None:
    """Cutting a long hit list is not an error, so the next name is still searched."""
    result = where(RECORDED_NAME, KNOWN_CLASS)
    assert result.returncode == 0
    assert "more (WHERE_MAX=" in result.stdout
    assert f"== {KNOWN_CLASS}:" in result.stdout


def test_where_reports_no_hits_and_usage() -> None:
    """An unknown name prints a zero count; no argument prints usage and exits 2."""
    result = where(MISSING_NAME)
    assert f"== {MISSING_NAME}: 0 hits" in result.stdout
    assert result.returncode == 0
    assert where(KNOWN_CLASS).returncode == 0
    assert where().returncode == USAGE_EXIT


SPEC = {
    "components": {
        "schemas": {
            "Item": {
                "properties": {
                    "id": {"type": "integer"},
                    "name": {"type": "string", "maxLength": 80},
                    "tags": {"type": "array", "items": {"$ref": "#/components/schemas/Tag"}},
                },
                "required": ["id", "name"],
            },
            "Tag": {"enum": ["a", "b"]},
        }
    },
    "paths": {
        "/items/{item_id}": {
            "get": {
                "parameters": [{"name": "item_id", "in": "path", "schema": {"type": "integer"}}],
                "responses": {
                    "200": {
                        "content": {
                            "application/json": {"schema": {"$ref": "#/components/schemas/Item"}}
                        }
                    }
                },
            }
        }
    },
}


def test_api_shape_prints_one_line_per_field() -> None:
    """Required fields have no mark, optional ones a ``?``, limits and refs are shown."""
    assert api_shape.describe(SPEC, "Item") == [
        "Item:",
        "  id: integer",
        "  name: string [maxLength=80]",
        "  tags?: list[Tag]",
    ]


def test_api_shape_prints_a_route_and_lists_near_matches() -> None:
    """A path prints its method line; partial text lists matching names; misses are empty."""
    assert api_shape.describe(SPEC, "/items/{item_id}") == [
        "GET /items/{item_id} (item_id(path): integer) body=- -> 200 Item"
    ]
    assert api_shape.describe(SPEC, "ite") == ["Item", "/items/{item_id}"]
    assert api_shape.describe(SPEC, MISSING_NAME) == []


def test_api_shape_reads_the_real_schema() -> None:
    """The committed OpenAPI file has the course model the frontend lists."""
    assert api_shape.main(["CoursePublic"]) == 0
