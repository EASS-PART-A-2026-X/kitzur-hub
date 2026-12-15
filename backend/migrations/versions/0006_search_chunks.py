"""Search v2: the ``lecturechunk`` table of segment groups with optional embeddings.

Developer note: a database made by ``create_all`` may already have the table, so it is created
only when missing (the same rule as 0003 to 0005). Chunks are derived data: the app rebuilds
missing ones at startup, so the downgrade simply drops the table.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
CHUNK_TABLE = "lecturechunk"
MODEL_NAME_MAX = 100
COURSE_INDEX = "ix_lecturechunk_course_id"
LECTURE_INDEX = "ix_lecturechunk_lecture_id"
SCOPE_INDEX = "ix_lecturechunk_scope"


def upgrade() -> None:
    """Create the chunk table and its indexes."""
    if CHUNK_TABLE in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        CHUNK_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("lecture_id", sa.Integer(), nullable=False),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("start_seg_index", sa.Integer(), nullable=False),
        sa.Column("end_seg_index", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("embedding", sa.LargeBinary(), nullable=True),
        sa.Column(
            "embedding_model",
            sqlmodel.sql.sqltypes.AutoString(length=MODEL_NAME_MAX),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(COURSE_INDEX, CHUNK_TABLE, ["course_id"], unique=False)
    op.create_index(LECTURE_INDEX, CHUNK_TABLE, ["lecture_id"], unique=False)
    op.create_index(
        SCOPE_INDEX, CHUNK_TABLE, ["course_id", "lecture_id", "chunk_index"], unique=False
    )


def downgrade() -> None:
    """Drop the chunk table and its indexes."""
    op.drop_index(SCOPE_INDEX, table_name=CHUNK_TABLE)
    op.drop_index(LECTURE_INDEX, table_name=CHUNK_TABLE)
    op.drop_index(COURSE_INDEX, table_name=CHUNK_TABLE)
    op.drop_table(CHUNK_TABLE)
