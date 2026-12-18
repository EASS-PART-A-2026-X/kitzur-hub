"""Kitzur-style lecture summaries: a ``glossary`` column, and old-shape summaries dropped.

Summaries saved before 3.10d hold bullets and quotes, which the new section shape cannot read.
They are deleted; the lecture's radar hits, cards and tasks stay, and Analyze rebuilds the
summary.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
SUMMARY_TABLE = "lecture_summary"
GLOSSARY_COLUMN = "glossary"
EMPTY_LIST = "[]"


def _summary_columns() -> set[str]:
    """Return the column names ``lecture_summary`` has now."""
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(SUMMARY_TABLE)}


def upgrade() -> None:
    """Delete old-shape summaries and add the glossary column.

    A table that already has the column holds new-shape summaries, so it is left as it is.
    """
    if GLOSSARY_COLUMN in _summary_columns():
        return
    op.execute(sa.text(f"DELETE FROM {SUMMARY_TABLE}"))
    with op.batch_alter_table(SUMMARY_TABLE) as batch_op:
        batch_op.add_column(
            sa.Column(
                GLOSSARY_COLUMN,
                sa.JSON(),
                nullable=False,
                server_default=sa.text(f"'{EMPTY_LIST}'"),
            )
        )


def downgrade() -> None:
    """Drop the glossary column; new-shape summaries cannot go back, so they are deleted."""
    op.execute(sa.text(f"DELETE FROM {SUMMARY_TABLE}"))
    if GLOSSARY_COLUMN not in _summary_columns():
        return
    with op.batch_alter_table(SUMMARY_TABLE) as batch_op:
        batch_op.drop_column(GLOSSARY_COLUMN)
