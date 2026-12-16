"""Lecture analysis: ``lecture_summary`` and ``radar_hit`` tables, and ``question.source``.

Existing questions were all written by hand or seeded, so ``source`` backfills as ``manual``
through its server default. A lecture re-run then replaces only its own ``lecture_pipeline``
cards.

Developer note: a database made by ``create_all`` may already have the tables or the column, so
each is added only when missing (the same rule as 0003 to 0006). ``source`` is a plain column,
so SQLite's own ``ALTER TABLE`` adds and drops it without copying ``question`` (which would
cascade into ``attempt``, see 0003).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
SUMMARY_TABLE = "lecture_summary"
SUMMARY_LECTURE_INDEX = "ix_lecture_summary_lecture_id"
RADAR_TABLE = "radar_hit"
RADAR_COURSE_INDEX = "ix_radar_hit_course_id"
RADAR_LECTURE_INDEX = "ix_radar_hit_lecture_id"
QUESTION_TABLE = "question"
SOURCE_COLUMN = "source"
SOURCE_DDL = "VARCHAR(40) NOT NULL DEFAULT 'manual'"
QUOTE_MAX = 300
TOPIC_MAX = 80
REASON_MAX = 300
SIGNAL_KIND_LENGTH = 40


def _create_summary() -> None:
    """Create the one-summary-per-lecture table."""
    op.create_table(
        SUMMARY_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("lecture_id", sa.Integer(), nullable=False),
        sa.Column("overview", sa.Text(), nullable=False),
        sa.Column("sections", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(SUMMARY_LECTURE_INDEX, SUMMARY_TABLE, ["lecture_id"], unique=True)


def _create_radar() -> None:
    """Create the radar hit table with its course and lecture indexes."""

    def text(length: int) -> sqlmodel.sql.sqltypes.AutoString:
        """Return a bounded string column type."""
        return sqlmodel.sql.sqltypes.AutoString(length=length)

    op.create_table(
        RADAR_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("lecture_id", sa.Integer(), nullable=False),
        sa.Column("segment_index", sa.Integer(), nullable=False),
        sa.Column("start_sec", sa.Float(), nullable=False),
        sa.Column("quote", text(QUOTE_MAX), nullable=False),
        sa.Column("topic", text(TOPIC_MAX), nullable=False),
        sa.Column("reason", text(REASON_MAX), nullable=False),
        sa.Column("signal_kind", text(SIGNAL_KIND_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(RADAR_COURSE_INDEX, RADAR_TABLE, ["course_id"], unique=False)
    op.create_index(RADAR_LECTURE_INDEX, RADAR_TABLE, ["lecture_id"], unique=False)


def _question_columns() -> set[str]:
    """Return the column names ``question`` has now."""
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(QUESTION_TABLE)}


def upgrade() -> None:
    """Create the analysis tables and add ``question.source``, backfilled as ``manual``."""
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if SUMMARY_TABLE not in tables:
        _create_summary()
    if RADAR_TABLE not in tables:
        _create_radar()
    if SOURCE_COLUMN not in _question_columns():
        op.execute(f"ALTER TABLE {QUESTION_TABLE} ADD COLUMN {SOURCE_COLUMN} {SOURCE_DDL}")


def downgrade() -> None:
    """Drop ``question.source`` and the analysis tables."""
    if SOURCE_COLUMN in _question_columns():
        op.execute(f"ALTER TABLE {QUESTION_TABLE} DROP COLUMN {SOURCE_COLUMN}")
    op.drop_index(RADAR_LECTURE_INDEX, table_name=RADAR_TABLE)
    op.drop_index(RADAR_COURSE_INDEX, table_name=RADAR_TABLE)
    op.drop_table(RADAR_TABLE)
    op.drop_index(SUMMARY_LECTURE_INDEX, table_name=SUMMARY_TABLE)
    op.drop_table(SUMMARY_TABLE)
