"""R1 contract: English speaker roles, and the general answer's request event records its mode.

Rewrites stored JSON only; the schema is unchanged. Every rewritten value is checked against a
frozen copy of its new shape, and a row that does not fit stops the upgrade with its table and
id, so a bad row is fixed by hand instead of reaching the API.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-13
"""

import json
from collections.abc import Callable, Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
ROLE_OF_LABEL = {"מרצה": "lecturer", "סטודנט/ית": "student", "לא ידוע": "unknown"}
LABEL_OF_ROLE = {role: label for label, role in ROLE_OF_LABEL.items()}
SEGMENT_KEYS = {"start_sec", "end_sec", "speaker", "text"}
CITATION_KEYS = {
    "lecture_id",
    "lecture_title",
    "seg_index",
    "start_sec",
    "end_sec",
    "speaker",
    "quote",
}
ASK_LECTURE = "ASK_LECTURE"
GENERAL_ANSWER = "GENERAL_ANSWER"
AI_REQUEST_SENT = "ai_request_sent"
GENERAL_MODE = "general"


def _speakers(
    items: list[dict[str, Any]], keys: set[str], mapping: dict[str, str], where: str
) -> list[dict[str, Any]]:
    """Map the speaker of every item, checking each item has exactly the expected keys.

    Args:
        items: Segments or citations as stored.
        keys: The keys each item must have.
        mapping: Old speaker value to new value.
        where: Table and row id, for the error message.

    Returns:
        The items with their speaker mapped.

    Raises:
        RuntimeError: An item has other keys or a speaker the mapping does not know.
    """
    mapped = []
    for item in items:
        if set(item) != keys or item["speaker"] not in mapping:
            raise RuntimeError(f"{where}: cannot convert {item!r}")
        mapped.append({**item, "speaker": mapping[item["speaker"]]})
    return mapped


def _rewrite(table: str, column: str, where: str, convert: Callable[[Any, int], Any]) -> None:
    """Rewrite one JSON column row by row.

    Args:
        table: Table name.
        column: JSON column name.
        where: SQL condition selecting the rows to rewrite.
        convert: Builds the new value from the stored value and row id.
    """
    bind = op.get_bind()
    rows = bind.execute(sa.text(f"SELECT id, {column} FROM {table} WHERE {where}")).all()
    for row_id, raw in rows:
        stored = json.loads(raw)
        # SQLAlchemy's JSON type writes a Python None as the JSON text 'null', not SQL NULL,
        # so a queued or failed job passes "result IS NOT NULL" with nothing to convert.
        if stored is None:
            continue
        value = convert(stored, row_id)
        bind.execute(
            sa.text(f"UPDATE {table} SET {column} = :value WHERE id = :id"),
            {"value": json.dumps(value, ensure_ascii=False), "id": row_id},
        )


def _convert(mapping: dict[str, str]) -> None:
    """Map every stored speaker with ``mapping``.

    Args:
        mapping: Old speaker value to new value.
    """
    _rewrite(
        "lecture",
        "segments",
        "1 = 1",
        lambda segments, row_id: _speakers(segments, SEGMENT_KEYS, mapping, f"lecture {row_id}"),
    )

    def citations(result: dict[str, Any], row_id: int) -> dict[str, Any]:
        """Map the speakers of one ask job's citations."""
        return {
            **result,
            "citations": _speakers(result["citations"], CITATION_KEYS, mapping, f"job {row_id}"),
        }

    _rewrite("job", "result", f"kind = '{ASK_LECTURE}' AND result IS NOT NULL", citations)


def _general_request_events() -> str:
    """SQL condition selecting general-answer request events."""
    return (
        f"type = '{AI_REQUEST_SENT}' AND job_id IN "
        f"(SELECT id FROM job WHERE kind = '{GENERAL_ANSWER}')"
    )


def upgrade() -> None:
    """Store English speaker roles and record the general answer's mode."""
    _convert(ROLE_OF_LABEL)
    _rewrite(
        "jobevent",
        "data",
        _general_request_events(),
        lambda data, _row_id: {**data, "mode": GENERAL_MODE},
    )


def downgrade() -> None:
    """Store the Hebrew speaker labels again and drop the general answer's mode."""
    _convert(LABEL_OF_ROLE)
    _rewrite(
        "jobevent",
        "data",
        _general_request_events(),
        lambda data, _row_id: {k: v for k, v in data.items() if k != "mode"},
    )
