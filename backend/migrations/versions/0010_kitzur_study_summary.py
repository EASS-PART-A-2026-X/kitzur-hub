"""Kitzur study summaries: admin, class Q&A, lecturer notes and self-check columns.

Summaries saved before this revision have none of the study parts, and filling them needs a new
AI run, so they are deleted; the lecture's radar hits, cards and tasks stay, and Analyze
rebuilds the summary.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
SUMMARY_TABLE = "lecture_summary"
STUDY_COLUMNS = ("admin", "class_qa", "lecturer_notes", "self_check")
EMPTY_LIST = "[]"


def _summary_columns() -> set[str]:
    """Return the column names ``lecture_summary`` has now."""
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(SUMMARY_TABLE)}


def upgrade() -> None:
    """Delete pre-study summaries and add the four study columns.

    A table that already has every column holds study summaries, so it is left as it is.
    """
    missing = [name for name in STUDY_COLUMNS if name not in _summary_columns()]
    if not missing:
        return
    op.execute(sa.text(f"DELETE FROM {SUMMARY_TABLE}"))
    with op.batch_alter_table(SUMMARY_TABLE) as batch_op:
        for name in missing:
            batch_op.add_column(
                sa.Column(
                    name, sa.JSON(), nullable=False, server_default=sa.text(f"'{EMPTY_LIST}'")
                )
            )


def downgrade() -> None:
    """Drop the study columns; study summaries cannot go back, so they are deleted."""
    op.execute(sa.text(f"DELETE FROM {SUMMARY_TABLE}"))
    present = [name for name in STUDY_COLUMNS if name in _summary_columns()]
    if not present:
        return
    with op.batch_alter_table(SUMMARY_TABLE) as batch_op:
        for name in present:
            batch_op.drop_column(name)
