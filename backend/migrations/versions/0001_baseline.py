"""Baseline: the schema as it was before Alembic (stage 3.4), including the search index.

Revision ID: 0001
Revises:
Create Date: 2026-12-13 22:49:52.506807
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

# Frozen copy of the stage 3.4 search index DDL. Migrations never import app code, so later
# edits to the app cannot change what this revision creates.
FTS_DDL = """
CREATE VIRTUAL TABLE IF NOT EXISTS segment_fts USING fts5(
    text,
    course_id UNINDEXED,
    lecture_id UNINDEXED,
    seg_index UNINDEXED,
    tokenize='trigram'
)
"""

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    # A database made before Alembic may hold only the tables of its stage (an EX1 file has
    # course, lecture and task), so this revision creates whichever baseline tables are missing.
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "course" not in existing:
        op.create_table(
            "course",
            sa.Column("name", sqlmodel.sql.sqltypes.AutoString(length=80), nullable=False),
            sa.Column("code", sqlmodel.sql.sqltypes.AutoString(length=20), nullable=False),
            sa.Column("semester", sqlmodel.sql.sqltypes.AutoString(length=20), nullable=False),
            sa.Column("exam_date", sa.Date(), nullable=True),
            sa.Column("id", sa.Integer(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
    if "job" not in existing:
        op.create_table(
            "job",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column(
                "kind", sa.Enum("GENERAL_ANSWER", "ASK_LECTURE", name="jobkind"), nullable=False
            ),
            sa.Column(
                "status",
                sa.Enum("QUEUED", "RUNNING", "DONE", "FAILED", name="jobstatus"),
                nullable=False,
            ),
            sa.Column("course_id", sa.Integer(), nullable=True),
            sa.Column("attempt", sa.Integer(), nullable=False),
            sa.Column("worker", sqlmodel.sql.sqltypes.AutoString(), nullable=True),
            sa.Column("lease_until", sa.DateTime(), nullable=True),
            sa.Column("available_at", sa.DateTime(), nullable=False),
            sa.Column("started_at", sa.DateTime(), nullable=True),
            sa.Column("input", sa.JSON(), nullable=False),
            sa.Column("result", sa.JSON(), nullable=True),
            sa.Column("error", sqlmodel.sql.sqltypes.AutoString(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("finished_at", sa.DateTime(), nullable=True),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        with op.batch_alter_table("job", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_job_course_id"), ["course_id"], unique=False)
            batch_op.create_index(
                "ix_job_status_available", ["status", "available_at", "id"], unique=False
            )

    if "lecture" not in existing:
        op.create_table(
            "lecture",
            sa.Column("title", sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
            sa.Column("held_on", sa.Date(), nullable=True),
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("course_id", sa.Integer(), nullable=False),
            sa.Column(
                "source_format",
                sa.Enum("KITZUR_MD", "ZOOM_JSON", "VTT", "TEXT", name="sourceformat"),
                nullable=False,
            ),
            sa.Column("segments", sa.JSON(), nullable=False),
            sa.Column("duration_sec", sa.Float(), nullable=False),
            sa.Column("sha256", sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("course_id", "sha256"),
        )
        with op.batch_alter_table("lecture", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_lecture_course_id"), ["course_id"], unique=False)

    if "material" not in existing:
        op.create_table(
            "material",
            sa.Column(
                "kind", sa.Enum("SYLLABUS", "PAST_EXAM", name="materialkind"), nullable=False
            ),
            sa.Column("filename", sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("course_id", sa.Integer(), nullable=False),
            sa.Column("text", sqlmodel.sql.sqltypes.AutoString(), nullable=False),
            sa.Column("page_count", sa.Integer(), nullable=True),
            sa.Column("sha256", sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("course_id", "sha256"),
        )
        with op.batch_alter_table("material", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_material_course_id"), ["course_id"], unique=False)

    if "task" not in existing:
        op.create_table(
            "task",
            sa.Column("title", sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
            sa.Column(
                "kind",
                sa.Enum("HOMEWORK", "EXAM", "PROJECT", "QUIZ", "OTHER", name="taskkind"),
                nullable=False,
            ),
            sa.Column("due_at", sa.DateTime(), nullable=True),
            sa.Column("weight_pct", sa.Integer(), nullable=True),
            sa.Column(
                "status", sa.Enum("TODO", "DOING", "DONE", name="taskstatus"), nullable=False
            ),
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("course_id", sa.Integer(), nullable=False),
            sa.Column(
                "origin",
                sa.Enum("MANUAL", "SYLLABUS", "LECTURE", name="taskorigin"),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        with op.batch_alter_table("task", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_task_course_id"), ["course_id"], unique=False)

    if "jobevent" not in existing:
        op.create_table(
            "jobevent",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("job_id", sa.Integer(), nullable=False),
            sa.Column("seq", sa.Integer(), nullable=False),
            sa.Column("type", sqlmodel.sql.sqltypes.AutoString(length=40), nullable=False),
            sa.Column("data", sa.JSON(), nullable=False),
            sa.Column("at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["job_id"], ["job.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("job_id", "seq"),
        )
        with op.batch_alter_table("jobevent", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_jobevent_job_id"), ["job_id"], unique=False)

    if "question" not in existing:
        op.create_table(
            "question",
            sa.Column("type", sa.Enum("MCQ", "FLASHCARD", name="questiontype"), nullable=False),
            sa.Column("prompt", sqlmodel.sql.sqltypes.AutoString(length=500), nullable=False),
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("course_id", sa.Integer(), nullable=False),
            sa.Column("lecture_id", sa.Integer(), nullable=True),
            sa.Column("options", sa.JSON(), nullable=False),
            sa.Column("correct_index", sa.Integer(), nullable=True),
            sa.Column("answer", sqlmodel.sql.sqltypes.AutoString(length=1500), nullable=True),
            sa.Column("explanation", sqlmodel.sql.sqltypes.AutoString(length=1500), nullable=True),
            sa.Column("source_quote", sqlmodel.sql.sqltypes.AutoString(length=300), nullable=True),
            sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["lecture_id"], ["lecture.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        with op.batch_alter_table("question", schema=None) as batch_op:
            batch_op.create_index(batch_op.f("ix_question_course_id"), ["course_id"], unique=False)
            batch_op.create_index(
                batch_op.f("ix_question_lecture_id"), ["lecture_id"], unique=False
            )

    if "attempt" not in existing:
        op.create_table(
            "attempt",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("question_id", sa.Integer(), nullable=False),
            sa.Column("correct", sa.Boolean(), nullable=False),
            sa.Column("chosen_index", sa.Integer(), nullable=True),
            sa.Column("answered_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["question_id"], ["question.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        with op.batch_alter_table("attempt", schema=None) as batch_op:
            batch_op.create_index(
                batch_op.f("ix_attempt_question_id"), ["question_id"], unique=False
            )

    op.execute(FTS_DDL)


def downgrade() -> None:
    """Revert this revision."""
    op.execute("DROP TABLE IF EXISTS segment_fts")
    with op.batch_alter_table("attempt", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_attempt_question_id"))

    op.drop_table("attempt")
    with op.batch_alter_table("question", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_question_lecture_id"))
        batch_op.drop_index(batch_op.f("ix_question_course_id"))

    op.drop_table("question")
    with op.batch_alter_table("jobevent", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_jobevent_job_id"))

    op.drop_table("jobevent")
    with op.batch_alter_table("task", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_task_course_id"))

    op.drop_table("task")
    with op.batch_alter_table("material", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_material_course_id"))

    op.drop_table("material")
    with op.batch_alter_table("lecture", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_lecture_course_id"))

    op.drop_table("lecture")
    with op.batch_alter_table("job", schema=None) as batch_op:
        batch_op.drop_index("ix_job_status_available")
        batch_op.drop_index(batch_op.f("ix_job_course_id"))

    op.drop_table("job")
    op.drop_table("course")
