"""Job usage: one row per accepted AI job, so the hourly limits survive a course deletion.

Job rows are deleted with their course, which freed quota that was already spent. The new table
has no link to a course and starts with the jobs that still exist.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
USAGE_TABLE = "job_usage"
JOB_KIND_LENGTH = 40


def upgrade() -> None:
    """Create the usage table and copy the kind and creation time of every stored job.

    A database made by ``create_all`` may already have the table, so it is left as it is.
    """
    if USAGE_TABLE in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        USAGE_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("kind", sqlmodel.sql.sqltypes.AutoString(length=JOB_KIND_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute(
        sa.text(f"INSERT INTO {USAGE_TABLE} (kind, created_at) SELECT kind, created_at FROM job")
    )


def downgrade() -> None:
    """Drop the usage table; the limits count job rows again."""
    op.drop_table(USAGE_TABLE)
