"""Mock exams: the exam, question and attempt tables, and ``job.kind`` stored as plain text.

Developer note: a database made by ``create_all`` may already have the new tables, so each is
created only when missing (the same rule as 0003 and 0004). ``job.kind`` becomes a text column
holding the enum value, like ``jobevent.type``, so a new job kind never needs another copy of
the ``job`` table. That change copies the table once more; dropping the old copy would cascade
into ``jobevent``, so its rows are kept aside and put back (as 0004 does).

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-15
"""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
# Before 0005 ``job.kind`` stored the enum name; from 0005 it stores the value (the lowercase name).
OLD_JOB_KINDS = ("GENERAL_ANSWER", "ASK_LECTURE", "EXTRACT_TEMPLATE")
JOB_KIND_LENGTH = 40
ATTEMPT_STATUSES = ("IN_PROGRESS", "SUBMITTED")
TITLE_MAX = 120
SHORT_ID_MAX = 20
PROMPT_MAX = 500
TOPIC_MAX = 80
EXAM_TABLE = "mockexam"
QUESTION_TABLE = "mockexamquestion"
ATTEMPT_TABLE = "mockexamattempt"
EXAM_COURSE_INDEX = "ix_mockexam_course_id"
QUESTION_EXAM_INDEX = "ix_mockexamquestion_mock_exam_id"
ATTEMPT_EXAM_INDEX = "ix_mockexamattempt_mock_exam_id"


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


def _job_kind_type(old: sa.types.TypeEngine[str], new: sa.types.TypeEngine[str]) -> None:
    """Change the column type of ``job.kind``, keeping every job and job event."""
    with _job_events_kept(), op.batch_alter_table("job", recreate="always") as batch:
        batch.alter_column("kind", existing_type=old, type_=new, existing_nullable=False)


def _enum_kind() -> sa.Enum:
    """The pre-0005 ``job.kind`` type: an enum of names."""
    return sa.Enum(*OLD_JOB_KINDS, name="jobkind")


def _text_kind() -> sqlmodel.sql.sqltypes.AutoString:
    """The ``job.kind`` type from 0005: text holding the enum value."""
    return sqlmodel.sql.sqltypes.AutoString(length=JOB_KIND_LENGTH)


def _create_exam() -> None:
    """Create the mock exam table."""
    op.create_table(
        EXAM_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("template_id", sa.Integer(), nullable=True),
        sa.Column("title", sqlmodel.sql.sqltypes.AutoString(length=TITLE_MAX), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("total_points", sa.Float(), nullable=False),
        sa.Column("cap_points", sa.Float(), nullable=False),
        sa.Column("rules", sa.JSON(), nullable=False),
        sa.Column("warnings", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["course_id"], ["course.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["template_id"], ["examtemplate.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(EXAM_COURSE_INDEX, EXAM_TABLE, ["course_id"], unique=False)


def _create_question() -> None:
    """Create the mock exam question table."""
    op.create_table(
        QUESTION_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("mock_exam_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column(
            "template_question_id",
            sqlmodel.sql.sqltypes.AutoString(length=SHORT_ID_MAX),
            nullable=False,
        ),
        sa.Column("prompt", sqlmodel.sql.sqltypes.AutoString(length=PROMPT_MAX), nullable=False),
        sa.Column("topic", sqlmodel.sql.sqltypes.AutoString(length=TOPIC_MAX), nullable=False),
        sa.Column("choose_k", sa.Integer(), nullable=True),
        sa.Column("shared_stimulus_from_id", sa.Integer(), nullable=True),
        sa.Column("points", sa.Float(), nullable=False),
        sa.Column("stimuli", sa.JSON(), nullable=False),
        sa.Column("parts", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["mock_exam_id"], ["mockexam.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["shared_stimulus_from_id"], ["mockexamquestion.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("mock_exam_id", "position"),
    )
    op.create_index(QUESTION_EXAM_INDEX, QUESTION_TABLE, ["mock_exam_id"], unique=False)


def _create_attempt() -> None:
    """Create the mock exam attempt table."""
    op.create_table(
        ATTEMPT_TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("mock_exam_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.Enum(*ATTEMPT_STATUSES, name="examattemptstatus"), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(), nullable=True),
        sa.Column("answers", sa.JSON(), nullable=False),
        sa.Column("question_results", sa.JSON(), nullable=False),
        sa.Column("earned_points", sa.Float(), nullable=True),
        sa.Column("capped_points", sa.Float(), nullable=True),
        sa.Column("max_points", sa.Float(), nullable=False),
        sa.Column("topic_scores", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["mock_exam_id"], ["mockexam.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(ATTEMPT_EXAM_INDEX, ATTEMPT_TABLE, ["mock_exam_id"], unique=False)


def upgrade() -> None:
    """Create the mock exam tables and store ``job.kind`` as its enum value."""
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if EXAM_TABLE not in tables:
        _create_exam()
    if QUESTION_TABLE not in tables:
        _create_question()
    if ATTEMPT_TABLE not in tables:
        _create_attempt()
    _job_kind_type(_enum_kind(), _text_kind())
    op.execute("UPDATE job SET kind = lower(kind)")


def downgrade() -> None:
    """Drop jobs of kinds 0004 does not know and the exam tables; store ``job.kind`` as names."""
    op.execute("UPDATE job SET kind = upper(kind)")
    op.get_bind().execute(
        sa.text("DELETE FROM job WHERE kind NOT IN :kinds").bindparams(
            sa.bindparam("kinds", OLD_JOB_KINDS, expanding=True)
        )
    )
    _job_kind_type(_text_kind(), _enum_kind())
    op.drop_index(ATTEMPT_EXAM_INDEX, table_name=ATTEMPT_TABLE)
    op.drop_table(ATTEMPT_TABLE)
    op.drop_index(QUESTION_EXAM_INDEX, table_name=QUESTION_TABLE)
    op.drop_table(QUESTION_TABLE)
    op.drop_index(EXAM_COURSE_INDEX, table_name=EXAM_TABLE)
    op.drop_table(EXAM_TABLE)
