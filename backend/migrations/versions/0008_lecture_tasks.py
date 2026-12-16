"""Lecture-extracted tasks: nullable grounding columns on ``task``.

Existing manual and syllabus tasks keep ``NULL`` in all four columns. Tasks extracted during
lecture analysis link back to their source lecture, segment index, timestamp and verbatim quote.

Developer note: a database made by ``create_all`` may already have the columns or the index, so
each is added only when missing. ``batch_alter_table`` is used on ``task`` (which has no child
tables referencing it) so SQLite writes the table-level ``FOREIGN KEY ... ON DELETE SET NULL``
constraint in the exact form SQLAlchemy reflects.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
TASK_TABLE = "task"
TASK_LECTURE_INDEX = "ix_task_lecture_id"
TASK_LECTURE_FK = "fk_task_lecture_id"
QUOTE_MAX = 300
NEW_COLUMNS = ("lecture_id", "segment_index", "start_sec", "quote")


def _task_columns() -> set[str]:
    """Return the column names ``task`` has now."""
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(TASK_TABLE)}


def _task_indexes() -> set[str]:
    """Return the index names ``task`` has now."""
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(TASK_TABLE)}


def upgrade() -> None:
    """Add nullable lecture grounding columns, FK and index to ``task``."""
    existing = _task_columns()
    indexes = _task_indexes()
    if set(NEW_COLUMNS) <= existing and TASK_LECTURE_INDEX in indexes:
        return
    with op.batch_alter_table(TASK_TABLE) as batch_op:
        if "lecture_id" not in existing:
            batch_op.add_column(sa.Column("lecture_id", sa.Integer(), nullable=True))
            batch_op.create_foreign_key(
                TASK_LECTURE_FK, "lecture", ["lecture_id"], ["id"], ondelete="SET NULL"
            )
        if "segment_index" not in existing:
            batch_op.add_column(sa.Column("segment_index", sa.Integer(), nullable=True))
        if "start_sec" not in existing:
            batch_op.add_column(sa.Column("start_sec", sa.Float(), nullable=True))
        if "quote" not in existing:
            batch_op.add_column(
                sa.Column(
                    "quote", sqlmodel.sql.sqltypes.AutoString(length=QUOTE_MAX), nullable=True
                )
            )
        if TASK_LECTURE_INDEX not in indexes:
            batch_op.create_index(TASK_LECTURE_INDEX, ["lecture_id"], unique=False)


def downgrade() -> None:
    """Drop the lecture grounding index, FK and columns from ``task``."""
    existing = _task_columns()
    indexes = _task_indexes()
    with op.batch_alter_table(TASK_TABLE) as batch_op:
        if TASK_LECTURE_INDEX in indexes:
            batch_op.drop_index(TASK_LECTURE_INDEX)
        for name in reversed(NEW_COLUMNS):
            if name in existing:
                batch_op.drop_column(name)
