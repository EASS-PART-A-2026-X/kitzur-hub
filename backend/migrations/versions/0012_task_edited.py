"""Track student content edits on tasks so lecture re-analysis preserves edited todo tasks.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TASK_TABLE = "task"
EDITED_COLUMN = "edited"


def upgrade() -> None:
    """Add ``task.edited`` (default false) unless the table already has it."""
    existing = {col["name"] for col in sa.inspect(op.get_bind()).get_columns(TASK_TABLE)}
    if EDITED_COLUMN in existing:
        return
    op.add_column(
        TASK_TABLE,
        sa.Column(EDITED_COLUMN, sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    """Remove ``task.edited``."""
    with op.batch_alter_table(TASK_TABLE) as batch:
        batch.drop_column(EDITED_COLUMN)
