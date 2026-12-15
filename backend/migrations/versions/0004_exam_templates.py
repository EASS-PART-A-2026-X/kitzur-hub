"""Exam templates: past exam year, term and image count on materials, and the template table.

Also widens ``job.kind`` for the longer ``EXTRACT_TEMPLATE`` name.

Developer note: a database made by ``create_all`` may already have the new columns or table,
so each is added only when missing (the same rule as 0003). Widening ``job.kind`` copies the
``job`` table; dropping the old copy would cascade into ``jobevent``, so its rows are kept
aside and put back (as 0003 does for ``attempt``).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-15
"""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
EXAM_TERMS = (
    "SEM_A_MOED_A",
    "SEM_A_MOED_B",
    "SEM_A_MOED_C",
    "SEM_B_MOED_A",
    "SEM_B_MOED_B",
    "SEM_B_MOED_C",
    "SUMMER_MOED_A",
    "SUMMER_MOED_B",
)
OLD_JOB_KINDS = ("GENERAL_ANSWER", "ASK_LECTURE")
EXTRACT_TEMPLATE = "EXTRACT_TEMPLATE"
NEW_JOB_KINDS = (*OLD_JOB_KINDS, EXTRACT_TEMPLATE)
TEMPLATE_TABLE = "examtemplate"
COURSE_INDEX = "ix_examtemplate_course_id"


def _material_columns() -> list[sa.Column[int] | sa.Column[str]]:
    """Return the new material columns (fresh objects, since a column joins one table only)."""
    return [
        sa.Column("exam_year", sa.Integer(), nullable=True),
        sa.Column("exam_term", sa.Enum(*EXAM_TERMS, name="examterm"), nullable=True),
        sa.Column("image_count", sa.Integer(), nullable=True),
    ]


@contextmanager
def _job_events_kept() -> Iterator[None]:
    """Keep ``jobevent`` rows aside while ``job`` is copied, then put them back."""
    op.execute("CREATE TEMP TABLE jobevent_backup AS SELECT * FROM jobevent")
    try:
        yield
        op.execute("DELETE FROM jobevent")
        op.execute("INSERT INTO jobevent SELECT * FROM jobevent_backup")
    finally:
        op.execute("DROP TABLE jobevent_backup")


def _job_kinds(old: tuple[str, ...], new: tuple[str, ...]) -> None:
    """Change the values ``job.kind`` is sized for."""
    with _job_events_kept(), op.batch_alter_table("job", recreate="always") as batch:
        batch.alter_column(
            "kind",
            existing_type=sa.Enum(*old, name="jobkind"),
            type_=sa.Enum(*new, name="jobkind"),
            existing_nullable=False,
        )


def upgrade() -> None:
    """Add the material columns, create the exam template table and widen ``job.kind``."""
    inspector = sa.inspect(op.get_bind())
    present = {column["name"] for column in inspector.get_columns("material")}
    missing = [column for column in _material_columns() if column.name not in present]
    if missing:
        with op.batch_alter_table("material") as batch:
            for column in missing:
                batch.add_column(column)
    if TEMPLATE_TABLE not in inspector.get_table_names():
        op.create_table(
            TEMPLATE_TABLE,
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("course_id", sa.Integer(), nullable=False),
            sa.Column("spec", sa.JSON(), nullable=False),
            sa.Column("source_material_ids", sa.JSON(), nullable=False),
            sa.Column("confirmed", sa.Boolean(), nullable=False),
            sa.Column("confirmed_at", sa.DateTime(), nullable=True),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(COURSE_INDEX, TEMPLATE_TABLE, ["course_id"], unique=True)
    _job_kinds(OLD_JOB_KINDS, NEW_JOB_KINDS)


def downgrade() -> None:
    """Drop extraction jobs, the exam template table and the material columns."""
    op.get_bind().execute(sa.text("DELETE FROM job WHERE kind = :kind"), {"kind": EXTRACT_TEMPLATE})
    _job_kinds(NEW_JOB_KINDS, OLD_JOB_KINDS)
    op.drop_index(COURSE_INDEX, table_name=TEMPLATE_TABLE)
    op.drop_table(TEMPLATE_TABLE)
    with op.batch_alter_table("material") as batch:
        for column in reversed(_material_columns()):
            batch.drop_column(column.name)
