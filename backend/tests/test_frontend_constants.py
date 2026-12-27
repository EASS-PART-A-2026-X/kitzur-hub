"""The upload and graph limits copied into the frontend's config fail here when they drift."""

import math
import re
from pathlib import Path

import pytest
from kitzur_contracts.limits import COORDINATE_MAX

from app.importers import PARSERS
from app.materials import EXTRACTORS
from app.uploads import MAX_UPLOAD_BYTES

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "frontend/src/config"
SOURCE = "".join(
    (CONFIG / name).read_text(encoding="utf-8") for name in ("constants.ts", "graph.ts")
)


def _value(pattern: str) -> str:
    """Return the first group of the only match in the config files, so a renamed copy fails too."""
    (value,) = re.findall(pattern, SOURCE, re.MULTILINE)
    return str(value)


def test_upload_size_matches() -> None:
    """The browser refuses exactly the files the API would refuse."""
    product = _value(r"^export const MAX_UPLOAD_BYTES = ([\d *]+);")
    assert math.prod(int(factor) for factor in product.split("*")) == MAX_UPLOAD_BYTES


@pytest.mark.parametrize(
    ("name", "accepted"),
    [("TRANSCRIPT_EXTENSIONS", set(PARSERS)), ("MATERIAL_EXTENSIONS", set(EXTRACTORS))],
)
def test_file_types_match(name: str, accepted: set[str]) -> None:
    """The drop zones offer exactly the file types the API can read."""
    offered = _value(rf"^export const {name} = \[([^\]]*)\]")
    assert set(re.findall(r'"([^"]+)"', offered)) == accepted


def test_graph_coordinate_limit_matches() -> None:
    """A node at the contract's largest coordinate is drawn at the edge of the box."""
    assert int(_value(r"^  COORDINATE_MAX: (\d+),")) == COORDINATE_MAX
